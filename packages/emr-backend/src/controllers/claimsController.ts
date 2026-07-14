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
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN, UserRole.RECEPTIONIST),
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
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN, UserRole.RECEPTIONIST),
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
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { amountReceived } = req.body;
    const claim = await prisma.insuranceClaim.update({
      where: { id: req.params.id as string },
      data: { 
        status: "PAID", 
        paidAt: new Date(),
        amountReceived: amountReceived ? Number(amountReceived) : undefined
      }
    });
    return res.json(claim);
  }
);

// GET /api/claims/monthly/approved-lines
// Fetches all approved invoice lines for a specific HMO to auto-fill the claims table
router.get("/monthly/approved-lines", async (req: AuthRequest, res: Response) => {
  try {
    const { hmoCompanyId } = req.query as Record<string, string>;
    if (!hmoCompanyId) return res.status(400).json({ error: "hmoCompanyId required" });

    // Find all existing claims for this HMO to extract already claimed line IDs
    const existingClaims = await prisma.insuranceClaim.findMany({
      where: { hmoCompanyId }
    });
    
    const claimedLineIds = new Set<string>();
    existingClaims.forEach(claim => {
      if (Array.isArray(claim.claimLines)) {
        claim.claimLines.forEach((line: any) => {
          if (line.invoiceLineId) claimedLineIds.add(line.invoiceLineId);
        });
      }
    });

    const lines = await prisma.invoiceLine.findMany({
      where: {
        approvalStatus: "APPROVED",
        id: { notIn: Array.from(claimedLineIds) },
        invoice: {
          paymentType: "INSURANCE",
          patient: { hmoCompanyId }
        }
      },
      include: {
        invoice: { select: { invoiceNo: true, patient: { select: { firstName: true, lastName: true } } } }
      }
    });

    const formattedLines = lines.map(l => {
      let desc = `${l.description} (${l.invoice.patient.firstName} ${l.invoice.patient.lastName})`;
      if ((l as any).authorizedDays) {
        desc += ` - ${(l as any).authorizedDays} Days`;
      }

      return {
        invoiceLineId: l.id,
        serviceDescription: desc,
        authCode: (l as any).authCode ? (l as any).authCode : `INV-${l.invoice.invoiceNo}`, 
        amount: Number(l.totalPrice)
      };
    });

    res.json(formattedLines);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
