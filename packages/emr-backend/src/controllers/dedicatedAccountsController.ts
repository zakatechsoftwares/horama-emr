import { Router, Request, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// List dedicated accounts
router.get("/", async (req: Request, res: Response) => {
  try {
    const accounts = await (prisma as any).dedicatedAccount.findMany({
      orderBy: { createdAt: "desc" }
    });
    return res.json(accounts);
  } catch (err: any) {
    return res.status(500).json({ error: "Failed to fetch dedicated accounts" });
  }
});

// Create a new dedicated account (Admin/Proprietor only)
router.post(
  "/",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    try {
      const { bankName, accountName, accountNumber } = req.body;
      
      if (!bankName || !accountName || !accountNumber) {
        return res.status(400).json({ error: "Bank name, account name, and account number are required." });
      }

      const account = await (prisma as any).dedicatedAccount.create({
        data: {
          bankName,
          accountName,
          accountNumber,
          isActive: true
        }
      });
      return res.status(201).json(account);
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to create dedicated account" });
    }
  }
);

// Update a dedicated account
router.patch(
  "/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      const { bankName, accountName, accountNumber, isActive } = req.body;

      const account = await (prisma as any).dedicatedAccount.update({
        where: { id },
        data: {
          ...(bankName && { bankName }),
          ...(accountName && { accountName }),
          ...(accountNumber && { accountNumber }),
          ...(isActive !== undefined && { isActive }),
        }
      });

      return res.json(account);
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to update dedicated account" });
    }
  }
);

// Delete a dedicated account
router.delete(
  "/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      await (prisma as any).dedicatedAccount.delete({
        where: { id }
      });
      return res.json({ success: true });
    } catch (err: any) {
      // If there are related requisitions, deletion will fail due to foreign key constraint
      // Better to gracefully handle it or just rely on isActive = false
      return res.status(400).json({ error: "Cannot delete account, it may be in use. Try disabling it instead." });
    }
  }
);

export default router;
