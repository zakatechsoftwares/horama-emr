import { cloudMode } from "../lib/tenant";
import { CollectionError,activeCashier,reserveCollectionReference } from "../services/cloudCollection";
import { collectionAmount,collectionReference,incomingMethod,validCollectionNote } from "../services/cloudCollectionValidation";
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
    const cloudAmount=cloudMode?collectionAmount(amount):null;
    const cloudReference=cloudMode&&incomingMethod(method)?collectionReference(method,reference):null;
    if(cloudMode&&(!cloudAmount||!cloudReference||!incomingMethod(method)||!validCollectionNote(notes)))
      return res.status(400).json({error:"Enter a positive amount (up to two decimals), cash/POS/transfer method and valid receipt or verified transfer reference."});
    if (!amount || amount <= 0) return res.status(400).json({ error: "Invalid deposit amount" });

    const patientId = req.params.patientId as string;
    try {
      const depositAmount = cloudMode ? cloudAmount! : parseFloat(amount);
      const result = await prisma.$transaction(async (tx) => {
        if(cloudMode){
          await activeCashier(tx,req.user!.id);
          const patient=await tx.patient.findUnique({where:{id:patientId},select:{paymentType:true}});
          if(!patient||patient.paymentType!=="OUT_OF_POCKET")throw new CollectionError(409,"Patient wallet deposit requires an out-of-pocket patient");
          await reserveCollectionReference(tx,{targetKind:"WALLET",targetId:patientId,reference:cloudReference!,method,amount:cloudAmount!,actor:req.user!.id});
        }
        const patient = await tx.patient.update({
          where: { id: patientId },
          data: { walletBalance: { increment: depositAmount } },
        });
        const txn = await tx.patientWalletTransaction.create({
          data: {
            patientId,
            amount: depositAmount,
            type: "DEPOSIT",
            reference: cloudMode ? cloudReference : reference || null,
            notes: notes || null,
            processedById: req.user!.id,
          },
          include: { processedBy: { select: { firstName: true, lastName: true } } },
        });
        return { txn, patient };
      });
      return res.status(201).json(result);
    } catch (err) {
      if(err instanceof CollectionError)return res.status(err.status).json({error:err.message});
      if(!cloudMode)console.error("Patient wallet deposit error:", err);
      return res.status(500).json({ error: "Deposit failed; check payment history before retrying" });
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
    // Manual cash refund only: no provider refund/payout. The balance CAS prevents two cashiers overdrawing it.
    const validRefundAmount=cloudMode?collectionAmount(amount):null;
    const validRefundRef=cloudMode&&typeof reference==="string"&&reference.trim()?collectionReference("CASH",reference):null;
    if(cloudMode&&(!validRefundAmount||!validRefundRef||!validCollectionNote(notes)||req.body?.cashReturned!==true))return res.status(400).json({error:"Enter a valid amount and unique cash refund reference, and confirm cash was already returned"});
    if (!amount || amount <= 0) return res.status(400).json({ error: "Invalid refund amount" });

    const patientId = req.params.patientId as string;
    try {
      const refundAmount = cloudMode?validRefundAmount!:parseFloat(amount);
      const result = await prisma.$transaction(async (tx) => {
        let patient;
        if(cloudMode){
          await activeCashier(tx,req.user!.id);
          await reserveCollectionReference(tx,{targetKind:"WALLET_REFUND",targetId:patientId,reference:validRefundRef!,method:"CASH",amount:validRefundAmount!,actor:req.user!.id});
          // Serialize on the wallet; check the prior refund reference inside the lock.
          const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_emr.patients WHERE id=${patientId} FOR UPDATE`;
          if(!locked)throw new CollectionError(404,"Patient not found");
          const prior=await tx.patientWalletTransaction.findFirst({where:{patientId,type:"REFUND",reference:validRefundRef}});
          if(prior)throw new CollectionError(409,"Refund reference already recorded for this patient");
          const result=await tx.patient.updateMany({where:{id:patientId,walletBalance:{gte:refundAmount}},data:{walletBalance:{decrement:refundAmount}}});
          if(result.count!==1)throw new Error("INSUFFICIENT_BALANCE");
          patient=await tx.patient.findUniqueOrThrow({where:{id:patientId}});
        }else{
          const current = await tx.patient.findUniqueOrThrow({ where: { id: patientId }, select: { walletBalance: true } });
          if (Number(current.walletBalance) < Number(refundAmount)) throw new Error("INSUFFICIENT_BALANCE");
          patient=await tx.patient.update({where:{id:patientId},data:{walletBalance:{decrement:refundAmount}}});
        }
        const txn = await tx.patientWalletTransaction.create({
          data: {
            patientId,
            amount: refundAmount,
            type: "REFUND",
            reference: cloudMode ? validRefundRef : reference || null,
            notes: notes || null,
            processedById: req.user!.id,
          },
          include: { processedBy: { select: { firstName: true, lastName: true } } },
        });
        return { txn, patient };
      });
      return res.status(201).json(result);
    } catch (err: any) {
      if(err instanceof CollectionError)return res.status(err.status).json({error:err.message});
      if (err.message === "INSUFFICIENT_BALANCE") {
        return res.status(400).json({ error: "Refund amount exceeds the patient's wallet balance" });
      }
      if(!cloudMode)console.error("Patient wallet refund error:", err);
      return res.status(500).json({ error: "Refund failed" });
    }
  }
);

export default router;

