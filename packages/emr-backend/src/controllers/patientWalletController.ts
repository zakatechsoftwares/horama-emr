import { cloudMode } from "../lib/tenant";
import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { searchWhere } from "../lib/search";

const router = Router();
router.use(authenticate);

// GET /api/patient-wallet/search?q=... — find OUT_OF_POCKET patients by name/hospital number
router.get("/search", async (req: AuthRequest, res: Response) => {
  const q = ((req.query.q as string) || "").trim();
  if (q.length < 2) return res.json([]);

  const patients = await prisma.patient.findMany({
    where: {
      paymentType: "OUT_OF_POCKET",
      ...searchWhere(q, (w) => [
        { firstName: { contains: w, mode: "insensitive" as const } },
        { lastName: { contains: w, mode: "insensitive" as const } },
        { hospitalNumber: { contains: w, mode: "insensitive" as const } },
      ]),
    },
    select: { id: true, firstName: true, lastName: true, hospitalNumber: true, walletBalance: true, phone: true, email: true },
    take: 20,
    orderBy: { firstName: "asc" },
  });
  return res.json(patients);
});

// GET /api/patient-wallet/:patientId/transactions
router.get("/:patientId/transactions", async (req: AuthRequest, res: Response) => {
  const transactions = await prisma.patientWalletTransaction.findMany({
    where: { patientId: req.params.patientId as string },
    orderBy: { createdAt: "desc" },
    include: { processedBy: { select: { firstName: true, lastName: true } } },
  });
  return res.json(transactions);
});

// POST /api/patient-wallet/:patientId/deposit
router.post(
  "/:patientId/deposit",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { amount, reference, notes, method } = req.body;
    if (cloudMode && ["POS","BANK_TRANSFER"].includes(method) && (typeof reference !== "string" || !reference.trim() || reference.length>128)) return res.status(400).json({error:"Enter the verified external transaction reference"});
    if (!amount || amount <= 0) return res.status(400).json({ error: "Invalid deposit amount" });

    const patientId = req.params.patientId as string;
    try {
      const depositAmount = parseFloat(amount);
      const result = await prisma.$transaction(async (tx) => {
        const patient = await tx.patient.update({
          where: { id: patientId },
          data: { walletBalance: { increment: depositAmount } },
        });
        const txn = await tx.patientWalletTransaction.create({
          data: {
            patientId,
            amount: depositAmount,
            type: "DEPOSIT",
            reference: reference || null,
            notes: notes || null,
            processedById: req.user!.id,
          },
          include: { processedBy: { select: { firstName: true, lastName: true } } },
        });
        return { txn, patient };
      });
      return res.status(201).json(result);
    } catch (err) {
      console.error("Patient wallet deposit error:", err);
      return res.status(500).json({ error: "Deposit failed" });
    }
  }
);

// POST /api/patient-wallet/:patientId/refund — cash handed back to the patient
// from their wallet balance (e.g. they no longer need the pre-paid service).
router.post(
  "/:patientId/refund",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { amount, reference, notes } = req.body;
    if (!amount || amount <= 0) return res.status(400).json({ error: "Invalid refund amount" });

    const patientId = req.params.patientId as string;
    try {
      const refundAmount = parseFloat(amount);
      const result = await prisma.$transaction(async (tx) => {
        const current = await tx.patient.findUniqueOrThrow({ where: { id: patientId }, select: { walletBalance: true } });
        if (Number(current.walletBalance) < refundAmount) {
          throw new Error("INSUFFICIENT_BALANCE");
        }
        const patient = await tx.patient.update({
          where: { id: patientId },
          data: { walletBalance: { decrement: refundAmount } },
        });
        const txn = await tx.patientWalletTransaction.create({
          data: {
            patientId,
            amount: refundAmount,
            type: "REFUND",
            reference: reference || null,
            notes: notes || null,
            processedById: req.user!.id,
          },
          include: { processedBy: { select: { firstName: true, lastName: true } } },
        });
        return { txn, patient };
      });
      return res.status(201).json(result);
    } catch (err: any) {
      if (err.message === "INSUFFICIENT_BALANCE") {
        return res.status(400).json({ error: "Refund amount exceeds the patient's wallet balance" });
      }
      console.error("Patient wallet refund error:", err);
      return res.status(500).json({ error: "Refund failed" });
    }
  }
);

export default router;

