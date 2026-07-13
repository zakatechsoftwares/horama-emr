import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/corporate
router.get("/", async (_req: AuthRequest, res: Response) => {
  const orgs = await prisma.corporateOrganization.findMany({ 
    orderBy: { name: "asc" },
    include: { patients: true } 
  });
  return res.json(orgs);
});

// POST /api/corporate
router.post(
  "/",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, contactPhone, contactEmail, creditLimit } = req.body;
    if (!name) return res.status(400).json({ error: "Organization Name is required" });
    const org = await prisma.corporateOrganization.create({
      data: { 
        name, 
        contactPhone, 
        contactEmail,
        creditLimit: creditLimit !== undefined && creditLimit !== null ? parseFloat(creditLimit) : null 
      }
    });
    return res.status(201).json(org);
  }
);

// PUT /api/corporate/:id
router.put(
  "/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, contactPhone, contactEmail, creditLimit, isActive } = req.body;
    const org = await prisma.corporateOrganization.update({
      where: { id: req.params.id as string },
      data: { 
        name, 
        contactPhone, 
        contactEmail,
        creditLimit: creditLimit !== undefined && creditLimit !== null ? parseFloat(creditLimit) : null,
        isActive: isActive !== undefined ? isActive : undefined
      }
    });
    return res.json(org);
  }
);

export default router;
