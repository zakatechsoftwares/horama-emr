import { cloudMode } from "../lib/tenant";
import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/family
router.get("/", async (_req: AuthRequest, res: Response) => {
  const families = await prisma.familyProfile.findMany({ 
    orderBy: { familyName: "asc" },
    include: { patients: true } 
  });
  return res.json(families);
});

// POST /api/family
router.post(
  "/",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { familyName, contactPhone, contactEmail, creditLimit } = req.body;
    if (!familyName) return res.status(400).json({ error: "Family Name is required" });
    const family = await prisma.familyProfile.create({
      data: { 
        familyName, 
        contactPhone, 
        contactEmail,
        creditLimit: creditLimit ? parseFloat(creditLimit) : null 
      },
    });
    return res.status(201).json(family);
  }
);

// PATCH /api/family/:id
router.patch(
  "/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { familyName, contactPhone, contactEmail, creditLimit } = req.body;
    try {
      // null/"" clears the limit (the admin page sends null when switching a family to
      // DEPOSIT) — parseFloat(null) is NaN, which the update would reject.
      const parsedLimit = creditLimit === undefined ? undefined : creditLimit === null || creditLimit === "" ? null : parseFloat(creditLimit);
      const family = await prisma.familyProfile.update({
        where: { id: (req.params.id as string) },
        data: { 
          familyName, 
          contactPhone, 
          contactEmail,
          creditLimit: parsedLimit,
        },
      });
      // A credit limit is what makes a family DEFERRED rather than a DEPOSIT wallet
      // (see resolveFamilyPaymentType in patientsController) — switching it must move
      // every member over too, or they keep billing under the old type.
      if (parsedLimit !== undefined) {
        await prisma.patient.updateMany({
          where: { familyProfileId: family.id, paymentType: { in: ["FAMILY_ACCOUNT", "FAMILY_DEFERRED"] } },
          data: { paymentType: family.creditLimit !== null ? "FAMILY_DEFERRED" : "FAMILY_ACCOUNT" },
        });
      }
      return res.json(family);
    } catch (err: any) {
      return res.status(400).json({ error: "Failed to update Family Profile" });
    }
  }
);

// DELETE /api/family/:id
router.delete(
  "/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    try {
      await prisma.familyProfile.delete({ where: { id: (req.params.id as string) } });
      return res.json({ ok: true });
    } catch (error: any) {
      if (error.code === "P2003") {
        return res.status(400).json({ error: "Cannot delete this Family Profile because there are patients registered under it, or there are existing financial transactions tied to it." });
      }
      return res.status(500).json({ error: "Failed to delete Family Profile" });
    }
  }
);

// DELETE /api/family/:id/members/:patientId
router.delete(
  "/:id/members/:patientId",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    try {
      await prisma.patient.update({
        where: { id: req.params.patientId as string },
        data: {
          familyProfileId: null,
          paymentType: "OUT_OF_POCKET",
          familyApprovalStatus: null
        }
      });
      return res.json({ ok: true });
    } catch (error: any) {
      return res.status(500).json({ error: "Failed to remove member from Family Profile" });
    }
  }
);

// POST /api/family/:id/deposit — collecting money is the cashier's job alone, same as
// every other payment-recording endpoint (POST /payments, patient-wallet deposit).
router.post(
  "/:id/deposit",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { amount, method, reference, notes } = req.body;
    if (cloudMode && ["POS","BANK_TRANSFER"].includes(method) && (typeof reference !== "string" || !reference.trim() || reference.length>128)) return res.status(400).json({error:"Enter the verified external transaction reference"});
    if (!amount || amount <= 0) return res.status(400).json({ error: "Invalid deposit amount" });
    
    try {
      const familyId = req.params.id as string;
      const depositAmount = parseFloat(amount);
      const transaction = await prisma.$transaction(async (tx) => {
        const family = await tx.familyProfile.update({
          where: { id: familyId },
          data: { accountBalance: { increment: depositAmount } }
        });
        
        const txn = await tx.familyTransaction.create({
          data: {
            familyProfileId: familyId,
            amount: depositAmount,
            type: "DEPOSIT",
            reference,
            notes,
            processedById: req.user!.id
          }
        });
        return { txn, family };
      });
      return res.status(201).json(transaction);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: "Deposit failed" });
    }
  }
);

// GET /api/family/:id/transactions
router.get(
  "/:id/transactions",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR, UserRole.CASHIER, UserRole.ACCOUNTANT),
  async (req: AuthRequest, res: Response) => {
    const transactions = await prisma.familyTransaction.findMany({
      where: { familyProfileId: req.params.id as string },
      orderBy: { createdAt: "desc" },
      include: { processedBy: { select: { firstName: true, lastName: true } } }
    });
    return res.json(transactions);
  }
);

export default router;

