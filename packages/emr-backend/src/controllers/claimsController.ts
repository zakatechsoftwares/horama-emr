import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/claims/monthly
router.get("/monthly", async (req: AuthRequest, res: Response) => {
  const { hmoCompanyId, period, status } = req.query as Record<string, string>;
  const where: any = {};
  if (hmoCompanyId) where.hmoCompanyId = hmoCompanyId;
  if (period) where.monthlyClaimPeriod = period;
  if (status) where.status = status;

  const claims = await prisma.insuranceClaim.findMany({
    where,
    include: {
      invoice: {
        include: {
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true } }
        }
      }
    },
    orderBy: { createdAt: "desc" }
  });

  // Grouping manually isn't strictly necessary if the frontend handles it, 
  // but let's return raw claims and let frontend group by period/company.
  return res.json(claims);
});

// POST /api/claims/monthly
router.post(
  "/monthly",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { hmoCompanyId, period, claimLines, claimAmount, insurerName } = req.body;
    
    if (!hmoCompanyId || !period || !claimLines || !claimAmount) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const claim = await prisma.insuranceClaim.create({
      data: {
        hmoCompanyId,
        insurerName,
        monthlyClaimPeriod: period,
        claimLines,
        claimAmount: parseFloat(claimAmount),
        status: "DRAFT"
      }
    });

    return res.status(201).json(claim);
  }
);

// PATCH /api/claims/:id/submit
router.patch(
  "/:id/submit",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const claim = await prisma.insuranceClaim.update({
      where: { id: req.params.id as string },
      data: { status: "SUBMITTED", submittedAt: new Date() }
    });
    return res.json(claim);
  }
);

// PATCH /api/claims/:id/paid
router.patch(
  "/:id/paid",
  authorize(UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const claim = await prisma.insuranceClaim.update({
      where: { id: req.params.id as string },
      data: { status: "PAID", paidAt: new Date() }
    });
    return res.json(claim);
  }
);

export default router;
