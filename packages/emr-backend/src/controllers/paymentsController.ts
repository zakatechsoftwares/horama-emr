import pilotFinance from "./cloudPilotFinance";
import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { cloudMode } from "../lib/tenant";
import type { Payment } from "@prisma/client";
import { CollectionError } from "../services/cloudCollection";
import { paystackReconciliationHere, paystackTestHere } from "../services/cloudPilotScope";
import { recordCloudInvoiceCollection, type CashierInvoice } from "../services/cloudInvoiceCollection";
import crypto from "crypto";
import {
  authenticate,
  authorize,
  AuthRequest,
} from "../middleware/authMiddleware";
import { generateReceiptNumber } from "../services/numberService";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { searchWhere } from "../lib/search";
import {
  generatePaymentLink,
  handleWebhookCallback,
  pushPaymentToTerminal,
  generateDynamicAccount,
} from "../services/moniepointService";
import {
  recalculateInsuranceInvoice,
  broadcastClearedServicesForEncounter,
  creditInvoicePayment,
  creditDeferredAccount,
  advanceVisitAfterPayment,
  overpaymentError,
} from "../services/invoiceService";

// Invoices with a cashier payment currently being recorded — a second request for the
// same invoice while the first is still running (a double-clicked "Record Payment")
// is refused instead of recording the payment twice. The backend runs as a single
// process, so an in-memory set is enough.
const paymentsInFlight = new Set<string>();

const router = Router();
// These legacy routes share an Enterprise merchant and include a manual "mark paid" bypass.
// No patient-payment request on Cloud can reach that merchant, even if environment keys exist.
router.use((req,res,next)=>{
  if (cloudMode && /moniepoint|whatsapp-link/i.test(req.path)) return res.status(403).json({error:"Legacy integrated payments are disabled on Cloud. Verify payment outside the EMR and record it manually."});
  next();
});

// Handle both GET and POST for the webhook (Monnify sends a ping when saving the URL)
router.all("/moniepoint-webhook", async (req, res) => {
  if (req.method === "GET") {
    return res.status(200).json({ success: true });
  }

  const transactionRef = req.body.eventData?.product?.reference || req.body.eventData?.paymentReference || req.body.transactionRef;
  const status = req.body.eventData?.paymentStatus || req.body.status;
  const amountPaid = req.body.eventData?.amountPaid || req.body.amountPaid;

  // If payload is empty (e.g. test ping from dashboard), just return 200 OK with JSON
  if (!transactionRef || !status) {
    console.log("[Moniepoint Webhook] Received empty/test payload. Returning 200 OK.");
    return res.status(200).json({ success: true });
  }

  // Verify signature from Monnify/Moniepoint
  const signature = req.headers["monnify-signature"] as string;
  const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
  
  if (signature) {
    const secretKey = process.env.MONIEPOINT_CLIENT_SECRET;
    if (secretKey) {
      const computedSignature = crypto
        .createHmac("sha512", secretKey)
        .update((req as any).rawBody || "")
        .digest("hex");
        
      if (computedSignature !== signature) {
        console.warn("[Moniepoint Webhook] Invalid signature received");
        return res.status(401).json({ error: "Invalid signature" });
      }
    }
  } else {
    // Sandbox webhooks often do not contain a signature header, so that's allowed.
    // A real production webhook without one is indistinguishable from anyone who
    // simply omits the header to skip verification — this must be rejected, not
    // just logged, or the signature check is opt-in for an attacker.
    const isSandbox = process.env.MONIEPOINT_BASE_URL?.includes("sandbox") || (!process.env.MONIEPOINT_BASE_URL && process.env.NODE_ENV !== "production");
    if (!isSandbox && !isMock) {
      console.warn("[Moniepoint Webhook] Rejected: missing signature in production");
      return res.status(401).json({ error: "Missing signature" });
    } else {
      console.log("[Moniepoint Webhook] Missing signature header (Allowed in Sandbox/Mock)");
    }
  }

  try {
    const transaction = await handleWebhookCallback(
      transactionRef,
      status as "PAID" | "FAILED",
      amountPaid,
    );

    if (status === "PAID" && transaction) {
      if (transaction.familyProfileId) {
        // Handle Family Profile Deposit
        let method = "PAYMENT_LINK";
        if (transactionRef.includes("-POS-")) method = "POS";
        if (transactionRef.includes("-DVA-")) method = "BANK_TRANSFER";

        const actualAmount = amountPaid && Number(amountPaid) > 0 ? Number(amountPaid) : Number(transaction.amount);

        await prisma.$transaction(async (tx) => {
          await tx.familyProfile.update({
            where: { id: transaction.familyProfileId! },
            data: { accountBalance: { increment: actualAmount } },
          });

          await tx.familyTransaction.create({
            data: {
              familyProfileId: transaction.familyProfileId!,
              amount: actualAmount,
              type: "DEPOSIT",
              reference: transactionRef,
              notes: `Moniepoint Deposit (${method})`,
              processedById: null,
            },
          });
        });

        await notifyRoles(
          [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR],
          NotificationType.GENERAL,
          "Family Deposit Received",
          `A deposit of ₦${actualAmount} via ${method} has been verified.`,
          { familyProfileId: transaction.familyProfileId }
        );
        return res.status(200).json({ success: true });
      }

      if (transaction.patientId) {
        // Handle Patient Wallet Deposit
        let method = "PAYMENT_LINK";
        if (transactionRef.includes("-POS-")) method = "POS";
        if (transactionRef.includes("-DVA-")) method = "BANK_TRANSFER";

        const actualAmount = amountPaid && Number(amountPaid) > 0 ? Number(amountPaid) : Number(transaction.amount);

        await prisma.$transaction(async (tx) => {
          await tx.patient.update({
            where: { id: transaction.patientId! },
            data: { walletBalance: { increment: actualAmount } },
          });

          await tx.patientWalletTransaction.create({
            data: {
              patientId: transaction.patientId!,
              amount: actualAmount,
              type: "DEPOSIT",
              reference: transactionRef,
              notes: `Moniepoint Deposit (${method})`,
              processedById: null,
            },
          });
        });

        await notifyRoles(
          [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR],
          NotificationType.GENERAL,
          "Patient Wallet Deposit Received",
          `A deposit of ₦${actualAmount} via ${method} has been verified.`,
          { walletPatientId: transaction.patientId }
        );
        return res.status(200).json({ success: true });
      }

      if (transaction.invoiceId) {
        const invoice = await prisma.invoice.findUnique({
          where: { id: transaction.invoiceId },
          include: { patient: true },
        });
        if (invoice) {
          const receiptNo = await generateReceiptNumber();

          let method = "PAYMENT_LINK";
          if (transactionRef.includes("-POS-")) method = "POS";
          if (transactionRef.includes("-DVA-")) method = "BANK_TRANSFER";

          await prisma.payment.create({
            data: {
              invoiceId: invoice.id,
              amount: transaction.amount,
              method: method as any,
              receiptNo,
              reference: transactionRef,
              notes: `Paid via Moniepoint (${method})`,
            },
          });

          if (invoice.paymentType === "INSURANCE") {
            await recalculateInsuranceInvoice(invoice.id);
          } else {
            await creditInvoicePayment(invoice.id, Number(transaction.amount));
          }

          // Fetch the fully updated invoice to check final balance
          const updatedInvoice = await prisma.invoice.findUnique({
            where: { id: invoice.id },
            include: { partPaymentRequest: true }
          });

          // Notify Cashier and Proprietor
          await notifyRoles(
            [UserRole.CASHIER, UserRole.PROPRIETOR, UserRole.ACCOUNTANT],
            NotificationType.GENERAL,
            "Payment Received",
            `Invoice ${updatedInvoice?.invoiceNo} received ₦${transaction.amount} via ${method}.`,
            { invoiceId: updatedInvoice?.id }
          );

          const isFullyPaid = updatedInvoice && Number(updatedInvoice.balanceDue) <= 0;
          const newPaidAmount = updatedInvoice ? Number(updatedInvoice.paidAmount) : 0;
          const approvedPartPayment = updatedInvoice?.partPaymentRequest?.status === "APPROVED" ? updatedInvoice.partPaymentRequest : null;
          const isPartPaymentFulfilled = approvedPartPayment && newPaidAmount >= Number(approvedPartPayment.amountNow);

          if (updatedInvoice && (isFullyPaid || isPartPaymentFulfilled)) {
            await advanceVisitAfterPayment(updatedInvoice.id);

            if (updatedInvoice.paymentType !== "INSURANCE") {
              await prisma.invoice.update({
                where: { id: updatedInvoice.id },
                data: { isClearedToQueue: true, hasUnclearedAddition: false }
              });
            }

            if (updatedInvoice.encounterId) {
              if (newPaidAmount > 0 || isFullyPaid || isPartPaymentFulfilled) {
                // Check if this payment completes/deposits an Admission fee
                const admission = await prisma.admission.findFirst({
                  where: {
                    encounterId: updatedInvoice.encounterId,
                    status: "PENDING_PAYMENT",
                  },
                });
                if (admission) {
                  await prisma.admission.update({
                    where: { id: admission.id },
                    data: { status: "PENDING_BED_ASSIGNMENT" },
                  });
                  // Notify nurses
                  await notifyRoles(
                    [UserRole.NURSE],
                    NotificationType.GENERAL,
                    "New Admission Ready",
                    `Patient ${invoice.patient.firstName} ${invoice.patient.lastName} has made an admission deposit and needs a bed assignment.`,
                    { admissionId: admission.id }
                  );
                }
              }

              if (updatedInvoice.paymentType !== "INSURANCE") {
                await broadcastClearedServicesForEncounter(updatedInvoice.encounterId);
              }
            } else if (isFullyPaid && updatedInvoice.notes) {
              // Handle OOP invoices created from HMO rejected items
              try {
                const noteData = JSON.parse(updatedInvoice.notes);
                if (noteData.source === "HMO_REJECTED" && noteData.sourceEncounterId) {
                  console.log(`[Moniepoint Webhook] OOP invoice ${updatedInvoice.id} from HMO rejection fully paid. Routing items to queues for encounter ${noteData.sourceEncounterId}`);
                  await prisma.invoiceLine.updateMany({
                    where: { invoiceId: updatedInvoice.id },
                    data: { approvalStatus: "APPROVED" }
                  });
                  await broadcastClearedServicesForEncounter(noteData.sourceEncounterId, false);
                }
              } catch (e) {
                // notes is not JSON, ignore
              }
            }
          }
        }
      }
    }
    res.status(200).json({ success: true });
  } catch (error) {
    console.error("Moniepoint webhook error:", error);
    res.status(500).json({ error: "Error processing webhook" });
  }
});

router.use(authenticate);
// Whether Zakatech has switched Paystack TEST on for this hospital (screens only; every route checks again).
if(cloudMode)router.get("/paystack-test",async(_req,res)=>{
  try{res.set("Cache-Control","no-store");
    const [enabled,reconciliation]=await prisma.$transaction(async tx=>[await paystackTestHere(tx),await paystackReconciliationHere(tx)]);
    res.json({enabled,reconciliation});}
  catch{res.json({enabled:false,reconciliation:false});}
});
if(cloudMode)router.use("/pilot-finance",async(_req,res,next)=>{
  try{if(await prisma.$transaction(tx=>paystackReconciliationHere(tx)))return next();}catch{}
  res.sendStatus(404);
},pilotFinance);
if(cloudMode)router.post("/pilot-checkout",authorize(UserRole.CASHIER),async(req:AuthRequest,res:Response)=>{
  res.set("Cache-Control","no-store");
  const {invoiceId,provider,sandboxOnly}=req.body||{};
  if(sandboxOnly!==true||typeof invoiceId!=="string"||!invoiceId||invoiceId.length>100)
    return res.status(400).json({error:"Select a fictional invoice"});
  try{
    const {cashierCheckout}=await import("../services/cloudCashierCheckout");
    return res.json({url:await cashierCheckout(req.user!.id,invoiceId,provider),environment:"SANDBOX"});
  }catch(error){
    if(error instanceof CollectionError)return res.status(error.status).json({error:error.message});
    return res.status(503).json({error:"Unable to confirm test checkout. Review history before retrying."});
  }
});

// POST /api/payments
router.post(
  "/",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    if(cloudMode){
      let result;
      // While a Paystack TEST link is open for this bill, wait for it instead of collecting again.
      // Whatever the switches say now, an order that already exists still holds the bill (review C3, second recheck);
      // collectInvoice checks again under the bill's lock (C2).
      if(typeof req.body?.invoiceId==="string"){
        let open=true;
        try{open=await prisma.$transaction(async tx=>await paystackReconciliationHere(tx)&&(await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n
          FROM cloud_core.horama_pilot_orders WHERE hospital_id=cloud_core.context_hospital() AND invoice_id=${req.body.invoiceId}
          AND payment_id IS NULL AND expected_balance IS NOT NULL AND resolution IS NULL`)[0].n>0);}
        catch{return res.status(503).json({error:"Unable to check online payments for this bill. Try again."});}
        if(open)return res.status(409).json({error:"A Paystack TEST payment link is open for this bill. Wait for it, or cancel it in Test reconciliation."});
      }
      try{result=await recordCloudInvoiceCollection(req.body||{},req.user!.id);}
      catch(err){
        if(err instanceof CollectionError)return res.status(err.status).json({error:err.message});
        return res.status(503).json({error:"Unable to confirm payment recording. Check invoice and receipt history before retrying."});
      }
      try {
        // Only committed financial records can advance clinical queues. This preserves the
        // existing clinical workflow separately from the atomic Cloud collection transaction.
        if(result.lowBalanceMessage)await notifyRoles([UserRole.ADMIN,UserRole.PROPRIETOR],NotificationType.GENERAL,
          "Low Family Account Balance",result.lowBalanceMessage,{familyProfileId:result.invoice.patient.familyProfileId});
        await finishCashierPayment(result.invoice,result.payment,result.receiptNo,result.newBalance,result.newPaidAmount,result.amount,res,result.fullyPaid);
      }catch{
        return res.status(201).json({payment:result.payment,receiptNo:result.receiptNo,followUpRequired:true,
          message:"The payment is recorded; refresh the invoice and review pending clinical clearance before retrying."});
      }
      return;
    }
    const lockKey = typeof req.body?.invoiceId === "string" ? req.body.invoiceId : null;
    if (lockKey && paymentsInFlight.has(lockKey)) {
      return res.status(409).json({ error: "A payment for this invoice is already being recorded. Wait for it to finish, then check the invoice before trying again." });
    }
    if (lockKey) paymentsInFlight.add(lockKey);
    try {
      return await recordCashierPayment(req, res);
    } finally {
      if (lockKey) paymentsInFlight.delete(lockKey);
    }
  },
);

// Body of POST /api/payments (wrapped above so two copies can't run for one invoice).
async function recordCashierPayment(req: AuthRequest, res: Response) {
    let { invoiceId, amount, method, reference, notes } = req.body;
    if (!invoiceId || amount === undefined || amount === null || !method) {
      return res
        .status(400)
        .json({ error: "invoiceId, amount, and method are required" });
    }
    
    if (cloudMode && method === "PAYMENT_LINK") {
      return res.status(400).json({error:"Automatic payment links are not enabled for this hospital"});
    }
    if (cloudMode && ["POS","BANK_TRANSFER"].includes(method) && (typeof reference !== "string" || !reference.trim() || reference.length>128)) {
      return res.status(400).json({error:"Enter the independently verified external transaction reference"});
    }
    if (method === "CASH" && (!reference || !reference.trim())) {
      reference = `CASH-${Date.now()}`;
    }

    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { patient: true, partPaymentRequest: true },
    });

    // No payment above what the invoice still owes — extra money goes to the wallet /
    // family account as a deposit instead (see overpaymentError).
    const overpay = await overpaymentError(invoiceId, parseFloat(amount));
    if (overpay) return res.status(400).json({ error: overpay });

    // The same payment submitted twice (double click, or a retry after a slow
    // response): refuse an identical payment from the same cashier on the same invoice
    // within the last 30 seconds.
    const duplicate = await prisma.payment.findFirst({
      where: {
        invoiceId,
        method,
        amount: parseFloat(amount),
        processedById: req.user!.id,
        paidAt: { gte: new Date(Date.now() - 30_000) },
      },
    });
    if (duplicate) {
      return res.status(409).json({
        error: `This payment was already recorded a moment ago (receipt ${duplicate.receiptNo}). If the patient really paid this amount again, wait 30 seconds and record it again.`,
      });
    }

    const receiptNo = await generateReceiptNumber();

    // Handle Family Account Deduction
    if (method === "FAMILY_ACCOUNT") {
      const familyProfileId = invoice.patient.familyProfileId;
      if (!familyProfileId)
        return res
          .status(400)
          .json({ error: "Patient has no family profile linked" });

      // Block payment if family membership has not yet been approved
      if (invoice.patient.familyApprovalStatus === "PENDING") {
        return res.status(403).json({
          error: "Family account membership for this patient is awaiting Proprietor approval. Payment cannot be processed yet."
        });
      }
      if (invoice.patient.familyApprovalStatus === "REJECTED") {
        return res.status(403).json({
          error: "Family account membership for this patient was rejected. Please change the patient's payment type."
        });
      }

      const family = await prisma.familyProfile.findUniqueOrThrow({
        where: { id: familyProfileId },
      });
      const deductAmount = parseFloat(amount);
      if (Number(family.accountBalance) < deductAmount) {
        return res
          .status(400)
          .json({ error: "Insufficient balance in family account" });
      }


      let lowBalanceMessage: string | null = null;
      await prisma.$transaction(async (tx) => {
        // Deduct balance
        const updatedFamily = await tx.familyProfile.update({
          where: { id: familyProfileId },
          data: { accountBalance: { decrement: deductAmount } },
        });

        // Log transaction
        await tx.familyTransaction.create({
          data: {
            familyProfileId,
            amount: deductAmount,
            type: "DEDUCTION",
            reference: invoiceId,
            notes: `Payment for invoice ${invoice.invoiceNo}`,
            processedById: req.user!.id,
          },
        });

        // Check if balance dropped below 200,000 to notify proprietor
        if (
          Number(updatedFamily.accountBalance) < 200000 &&
          Number(family.accountBalance) >= 200000
        ) {
          lowBalanceMessage = `The family account for ${family.familyName} has dropped to ₦${Number(updatedFamily.accountBalance).toLocaleString()}.`;
        }
      });

      if (lowBalanceMessage) {
        // Previously persisted a Notification row for ADMIN only (a manual
        // per-user loop inside the transaction) but broadcast the live WS ping to
        // both ADMIN and PROPRIETOR — so a proprietor who was offline at that
        // instant never saw this in their bell at all, despite being targeted.
        await notifyRoles(
          [UserRole.ADMIN, UserRole.PROPRIETOR],
          NotificationType.GENERAL,
          "Low Family Account Balance",
          lowBalanceMessage,
          { familyProfileId }
        );
      }
    }

    // Handle Patient Wallet deduction — individual analogue of Family Account
    // above, but no approval gating (OUT_OF_POCKET patients don't need one).
    if (method === "PATIENT_WALLET") {
      const patient = await prisma.patient.findUniqueOrThrow({ where: { id: invoice.patientId } });
      const deductAmount = parseFloat(amount);
      if (Number(patient.walletBalance) < deductAmount) {
        return res.status(400).json({ error: "Insufficient balance in patient wallet" });
      }

      await prisma.$transaction(async (tx) => {
        await tx.patient.update({
          where: { id: invoice.patientId },
          data: { walletBalance: { decrement: deductAmount } },
        });
        await tx.patientWalletTransaction.create({
          data: {
            patientId: invoice.patientId,
            amount: deductAmount,
            type: "DEDUCTION",
            reference: invoiceId,
            notes: `Payment for invoice ${invoice.invoiceNo}`,
            processedById: req.user!.id,
          },
        });
      });
    }

    const payment = await prisma.payment.create({
      data: {
        invoiceId,
        processedById: req.user!.id,
        amount: parseFloat(amount),
        method,
        receiptNo,
        reference,
        notes,
      },
    });

    // Update invoice paid/balance
    let newBalance = 0;
    let newPaidAmount = 0;
    if (invoice.paymentType === "INSURANCE") {
      await recalculateInsuranceInvoice(invoiceId);
      const updatedInvoice = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
      });
      newBalance = Number(updatedInvoice.balanceDue);
      newPaidAmount = Number(updatedInvoice.paidAmount);
    } else {
      const updatedInvoice = await creditInvoicePayment(invoiceId, parseFloat(amount));
      newBalance = Number(updatedInvoice.balanceDue);
      newPaidAmount = Number(updatedInvoice.paidAmount);
    }

    // A real payment against a FAMILY_DEFERRED/CORPORATE_DEFERRED patient's invoice pays
    // down their family's/org's pooled debt (see chargeDeferredAccount) — distinct from
    // the FAMILY_ACCOUNT method block above, which spends a family's prepaid balance.
    // Keyed on the invoice's own type, not the patient's: only an invoice that was
    // actually charged to the family/org (see getBillingPaymentType) pays it back —
    // e.g. one billed out-of-pocket while family membership was awaiting approval
    // never touched the family balance, so paying it mustn't credit the family.
    if (invoice.paymentType === "FAMILY_DEFERRED" || invoice.paymentType === "CORPORATE_DEFERRED") {
      await creditDeferredAccount({ ...invoice.patient, paymentType: invoice.paymentType }, parseFloat(amount), {
        invoiceId: invoice.id,
        processedById: req.user!.id,
        notes: `Payment for invoice ${invoice.invoiceNo}`,
      });
    }

    return finishCashierPayment(invoice,payment,receiptNo,newBalance,newPaidAmount,amount,res);
}
async function finishCashierPayment(invoice:CashierInvoice,payment:Payment,receiptNo:string,newBalance:number,newPaidAmount:number,amount:string,res:Response,fullyPaidOverride?:boolean){
    const invoiceId=invoice.id;
    // Check if this payment completes the invoice or fulfills an approved part-payment
    const isFullyPaid = fullyPaidOverride ?? newBalance <= 0;
    const approvedPartPayment = invoice.partPaymentRequest?.status === "APPROVED" ? invoice.partPaymentRequest : null;
    const isPartPaymentFulfilled = approvedPartPayment && newPaidAmount >= Number(approvedPartPayment.amountNow);

    if (isFullyPaid || isPartPaymentFulfilled) {
      // Moves on a Visit still sitting in WAITING_PAYMENT on this invoice — a
      // registration fee or a consultation the doctor submitted unpaid.
      await advanceVisitAfterPayment(invoiceId);

      if (invoice.paymentType !== "INSURANCE") {
        await prisma.invoice.update({
          where: { id: invoiceId },
          data: { isClearedToQueue: true, hasUnclearedAddition: false }
        });
      }

      // Update any MedicalReport linked to this invoice or patient
      try {
        await (prisma as any).medicalReport.updateMany({
          where: {
            ...(cloudMode?{billId:invoice.id,paymentStatus:"PENDING_PAYMENT"}:{OR: [
              { billId: invoice.id },
              { patientId: invoice.patientId, paymentStatus: "PENDING_PAYMENT" }
            ]})
          },
          data: { paymentStatus: "PAID", status: "ISSUED" }
        });
      } catch (err) {
        console.error("Error clearing medical report payment:", err);
      }

      if (invoice.encounterId) {
        if (newPaidAmount > 0 || isFullyPaid || isPartPaymentFulfilled) {
          const admission = await prisma.admission.findFirst({
            where: { encounterId: invoice.encounterId, status: "PENDING_PAYMENT" },
          });
          if (admission) {
            await prisma.admission.update({
              where: { id: admission.id },
              data: { status: "PENDING_BED_ASSIGNMENT" },
            });
            // Notify nurses
            await notifyRoles(
              [UserRole.NURSE],
              NotificationType.GENERAL,
              "New Admission Ready",
              `Patient ${invoice.patient.firstName} ${invoice.patient.lastName} has made an admission deposit and needs a bed assignment.`,
              { admissionId: admission.id }
            );
          }
        }
        
        if (invoice.paymentType !== "INSURANCE") {
          await broadcastClearedServicesForEncounter(invoice.encounterId);
        }
      } else if (isFullyPaid && invoice.notes) {
        // Handle OOP invoices created from HMO rejected items (no encounterId on the invoice itself)
        try {
          const noteData = JSON.parse(invoice.notes);
          if (noteData.source === "HMO_REJECTED" && noteData.sourceEncounterId) {
            console.log(`[PAYMENT] OOP invoice ${invoice.id} from HMO rejection fully paid. Routing items to queues for encounter ${noteData.sourceEncounterId}`);
            await prisma.invoiceLine.updateMany({
              where: { invoiceId: invoice.id },
              data: { approvalStatus: "APPROVED" }
            });
            await broadcastClearedServicesForEncounter(noteData.sourceEncounterId, false);
          }
        } catch (e) {
          // notes is not JSON, ignore
        }
      }
    }

    const paidPatientName = `${invoice.patient.firstName} ${invoice.patient.lastName}`;
    await notifyRoles(
      [UserRole.DOCTOR, UserRole.PHARMACIST, UserRole.ACCOUNTANT],
      NotificationType.PAYMENT_RECEIVED,
      "Payment Received",
      `${paidPatientName}'s payment of ₦${amount} was received for invoice ${invoice.invoiceNo}.`,
      {
        paymentId: payment.id,
        receiptNo,
        patientName: paidPatientName,
        amount: parseFloat(amount),
        invoiceId,
      }
    );

    return res.status(201).json({ payment, receiptNo });
}

// GET /api/payments — full payment log with filters (Proprietor / Accountant)
router.get(
  "/",
  authorize(
    UserRole.PROPRIETOR,
    UserRole.ACCOUNTANT,
    UserRole.ADMIN,
    UserRole.CASHIER,
  ),
  async (req: AuthRequest, res: Response) => {
    const {
      from,
      to,
      cashierId,
      method,
      patient,
      invoiceNo,
      page = "1",
      limit = "30",
    } = req.query as Record<string, string>;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where: any = {};

    // Date range filter
    if (from || to) {
      const start = from ? new Date(from) : new Date(new Date().setDate(1));
      const end = to ? new Date(to) : new Date();
      end.setHours(23, 59, 59, 999);
      where.paidAt = { gte: start, lte: end };
    }

    // Cashier filter
    if (cashierId) {
      where.processedById = cashierId;
    }

    // Payment method filter
    if (method) {
      where.method = method;
    }

    // Invoice number filter
    if (invoiceNo) {
      where.invoice = {
        invoiceNo: { contains: invoiceNo, mode: "insensitive" },
      };
    }

    // Patient name search — needs join via invoice
    if (patient) {
      where.invoice = {
        ...where.invoice,
        patient: searchWhere(patient, (w) => [
          { firstName: { contains: w, mode: "insensitive" } },
          { lastName: { contains: w, mode: "insensitive" } },
          { hospitalNumber: { contains: w, mode: "insensitive" } },
        ]),
      };
    }

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip,
        take: parseInt(limit),
        orderBy: { paidAt: "desc" },
        include: {
          processedBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              staffId: true,
              role: true,
            },
          },
          invoice: {
            select: {
              id: true,
              invoiceNo: true,
              totalAmount: true,
              discount: true,
              netAmount: true,
              paidAmount: true,
              balanceDue: true,
              paymentType: true,
              status: true,
              createdAt: true,
              patient: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  hospitalNumber: true,
                  phone: true,
                  gender: true,
                  address: true,
                },
              },
              lines: {
                select: {
                  id: true,
                  description: true,
                  quantity: true,
                  unitPrice: true,
                  totalPrice: true,
                  service: { select: { name: true } },
                  drugItem: { select: { genericName: true, strength: true } },
                },
              },
            },
          },
        },
      }),
      prisma.payment.count({ where }),
    ]);

    // Fetch all cashiers for filter dropdown
    const cashiers = await prisma.user.findMany({
      where: {
        role: { in: ["CASHIER", "ACCOUNTANT", "ADMIN"] },
        isActive: true,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        staffId: true,
        role: true,
      },
      orderBy: { firstName: "asc" },
    });

    return res.json({
      data: payments,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / parseInt(limit)),
      cashiers,
    });
  },
);

// GET /api/payments/receipts/:receiptNo
router.get("/receipts/:receiptNo", async (req: AuthRequest, res: Response) => {
  const payment = await prisma.payment.findFirst({
    where: { receiptNo: req.params.receiptNo as string },
    include: {
      invoice: {
        include: {
          patient: true,
          lines: {
            include: {
              service: { select: { name: true } },
              drugItem: { select: { genericName: true, strength: true } },
            },
          },
        },
      },
      processedBy: { select: { firstName: true, lastName: true } },
    },
  });
  if (!payment) return res.status(404).json({ error: "Receipt not found" });
  return res.json(payment);
});
router.post(
  "/moniepoint-link",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount } = req.body;
    if (!invoiceId || !amount)
      return res
        .status(400)
        .json({ error: "invoiceId and amount are required" });
    {
      // Never ask the patient for more than the invoice owes (see overpaymentError).
      const overpay = await overpaymentError(invoiceId, parseFloat(amount));
      if (overpay) return res.status(400).json({ error: overpay });
    }

    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { patient: true },
    });
    const email = invoice.patient.email || "patient@example.com";
    const { paymentUrl, transactionRef } = await generatePaymentLink(
      invoiceId,
      parseFloat(amount),
      `${invoice.patient.firstName} ${invoice.patient.lastName}`,
      email,
    );

    return res.status(201).json({ paymentUrl, transactionRef });
  },
);

// POST /api/payments/moniepoint-pos
router.post(
  "/moniepoint-pos",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount } = req.body;
    if (!invoiceId || !amount)
      return res
        .status(400)
        .json({ error: "invoiceId and amount are required" });
    {
      // Never ask the patient for more than the invoice owes (see overpaymentError).
      const overpay = await overpaymentError(invoiceId, parseFloat(amount));
      if (overpay) return res.status(400).json({ error: overpay });
    }

    // Note: Terminal selection could come from req.body if we add it to the UI
    const transactionRef = `REF-${Date.now()}`;
    const result = await pushPaymentToTerminal(
      invoiceId,
      parseFloat(amount),
      transactionRef,
    );

    // Simulate Webhook firing shortly after push (only if using simulated/mock api key)
    const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
    if (isMock) {
      setTimeout(() => simulateMoniepointWebhook(result.transactionRef), 5000);
    }

    return res.status(201).json(result);
  },
);

import { sendWhatsappMessage } from "../services/whatsappService";
import { hospitalBrand } from "../lib/hospitalBrand";

// POST /api/payments/send-whatsapp-link
router.post(
  "/send-whatsapp-link",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount, phone } = req.body;
    if (!invoiceId || !amount || !phone)
      return res
        .status(400)
        .json({ error: "invoiceId, amount, and phone are required" });
    {
      // Never ask the patient for more than the invoice owes (see overpaymentError).
      const overpay = await overpaymentError(invoiceId, parseFloat(amount));
      if (overpay) return res.status(400).json({ error: overpay });
    }

    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { patient: true },
    });

    const result = await generatePaymentLink(
      invoiceId,
      parseFloat(amount),
      `${invoice.patient.firstName} ${invoice.patient.lastName}`,
      invoice.patient.email || `customer-${Date.now()}@example.com`
    );

    const message = `Hello ${invoice.patient.firstName}, here is your payment link for Invoice ${invoice.invoiceNo} (Amount: ₦${parseFloat(amount).toLocaleString()}): \n\n${result.paymentUrl}\n\nThank you for choosing ${await hospitalBrand("Horama Specialist Hospital")}.`;

    let whatsappError: string | null = null;
    try {
      await sendWhatsappMessage(phone, message);
    } catch (err: any) {
      console.error("[WhatsApp] Failed to send payment link:", err?.message || err);
      whatsappError = err?.message || "WhatsApp send failed";
    }

    return res.status(200).json({
      success: !whatsappError,
      paymentUrl: result.paymentUrl,
      whatsappError,
    });
  },
);

// POST /api/payments/send-family-whatsapp-link
router.post(
  "/send-family-whatsapp-link",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { familyProfileId, amount, phone } = req.body;
    if (!familyProfileId || !amount || !phone)
      return res
        .status(400)
        .json({ error: "familyProfileId, amount, and phone are required" });

    const family = await prisma.familyProfile.findUniqueOrThrow({
      where: { id: familyProfileId },
    });

    const result = await generatePaymentLink(
      null, // No specific invoice
      parseFloat(amount),
      family.familyName,
      family.contactEmail || `family-${Date.now()}@example.com`,
      family.id
    );

    const message = `Hello, here is the payment link to deposit ₦${parseFloat(amount).toLocaleString()} into the ${family.familyName} Family Account: \n\n${result.paymentUrl}\n\nThank you for choosing ${await hospitalBrand("Horama Specialist Hospital")}.`;

    let whatsappError: string | null = null;
    try {
      await sendWhatsappMessage(phone, message);
    } catch (err: any) {
      console.error("[WhatsApp] Failed to send family payment link:", err?.message || err);
      whatsappError = err?.message || "WhatsApp send failed";
    }

    return res.status(200).json({
      success: !whatsappError,
      paymentUrl: result.paymentUrl,
      whatsappError,
    });
  },
);

// POST /api/payments/moniepoint-transfer
router.post(
  "/moniepoint-transfer",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount } = req.body;
    if (!invoiceId || !amount)
      return res
        .status(400)
        .json({ error: "invoiceId and amount are required" });
    {
      // Never ask the patient for more than the invoice owes (see overpaymentError).
      const overpay = await overpaymentError(invoiceId, parseFloat(amount));
      if (overpay) return res.status(400).json({ error: overpay });
    }

    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { patient: true },
    });
    const result = await generateDynamicAccount(
      invoiceId,
      parseFloat(amount),
      `${invoice.patient.firstName} ${invoice.patient.lastName}`,
    );

    // Simulate Webhook firing for testing (only if using simulated/mock api key)
    const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
    if (isMock) {
      setTimeout(() => simulateMoniepointWebhook(result.transactionRef), 10000);
    }

    return res.status(201).json(result);
  },
);

// Helper for simulation
const simulateMoniepointWebhook = async (transactionRef: string) => {
  try {
    const port = process.env.PORT || 4001;
    await fetch(`http://localhost:${port}/api/payments/moniepoint-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionRef, status: "PAID", amountPaid: 0 }),
    });
  } catch (e) {
    console.error("Simulation webhook failed", e);
  }
};



// --- FAMILY MONIEPOINT ENDPOINTS ---

router.post(
  "/family-moniepoint-link",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { familyProfileId, amount } = req.body;
    if (!familyProfileId || !amount)
      return res
        .status(400)
        .json({ error: "familyProfileId and amount are required" });

    const family = await prisma.familyProfile.findUniqueOrThrow({
      where: { id: familyProfileId },
    });
    const { paymentUrl, transactionRef } = await generatePaymentLink(
      null,
      parseFloat(amount),
      family.familyName,
      family.contactEmail || "family@example.com",
      familyProfileId,
    );

    return res.status(201).json({ paymentUrl, transactionRef });
  },
);

router.post(
  "/family-moniepoint-pos",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { familyProfileId, amount } = req.body;
    if (!familyProfileId || !amount)
      return res
        .status(400)
        .json({ error: "familyProfileId and amount are required" });

    const transactionRef = `REF-${Date.now()}`;
    const result = await pushPaymentToTerminal(
      null,
      parseFloat(amount),
      transactionRef,
      familyProfileId,
    );

    const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
    if (isMock) {
      setTimeout(() => simulateMoniepointWebhook(result.transactionRef), 5000);
    }

    return res.status(201).json(result);
  },
);

router.post(
  "/family-moniepoint-transfer",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { familyProfileId, amount } = req.body;
    if (!familyProfileId || !amount)
      return res
        .status(400)
        .json({ error: "familyProfileId and amount are required" });

    const family = await prisma.familyProfile.findUniqueOrThrow({
      where: { id: familyProfileId },
    });
    const result = await generateDynamicAccount(
      null,
      parseFloat(amount),
      family.familyName,
      familyProfileId,
    );

    const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
    if (isMock) {
      setTimeout(() => simulateMoniepointWebhook(result.transactionRef), 10000);
    }

    return res.status(201).json(result);
  },
);

// --- PATIENT WALLET MONIEPOINT ENDPOINTS ---

router.post(
  "/patient-wallet-moniepoint-link",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { patientId, amount } = req.body;
    if (!patientId || !amount)
      return res
        .status(400)
        .json({ error: "patientId and amount are required" });

    const patient = await prisma.patient.findUniqueOrThrow({
      where: { id: patientId },
    });
    const { paymentUrl, transactionRef } = await generatePaymentLink(
      null,
      parseFloat(amount),
      `${patient.firstName} ${patient.lastName}`,
      patient.email || "patient@example.com",
      undefined,
      patientId,
    );

    return res.status(201).json({ paymentUrl, transactionRef });
  },
);

router.post(
  "/patient-wallet-moniepoint-pos",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { patientId, amount } = req.body;
    if (!patientId || !amount)
      return res
        .status(400)
        .json({ error: "patientId and amount are required" });

    const transactionRef = `REF-${Date.now()}`;
    const result = await pushPaymentToTerminal(
      null,
      parseFloat(amount),
      transactionRef,
      undefined,
      patientId,
    );

    const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
    if (isMock) {
      setTimeout(() => simulateMoniepointWebhook(result.transactionRef), 5000);
    }

    return res.status(201).json(result);
  },
);

router.post(
  "/patient-wallet-moniepoint-transfer",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { patientId, amount } = req.body;
    if (!patientId || !amount)
      return res
        .status(400)
        .json({ error: "patientId and amount are required" });

    const patient = await prisma.patient.findUniqueOrThrow({
      where: { id: patientId },
    });
    const result = await generateDynamicAccount(
      null,
      parseFloat(amount),
      `${patient.firstName} ${patient.lastName}`,
      undefined,
      patientId,
    );

    const isMock = !process.env.MONIEPOINT_CLIENT_SECRET || process.env.MONIEPOINT_CLIENT_SECRET.includes("mock_") || process.env.MONIEPOINT_CLIENT_SECRET.includes("simulated_");
    if (isMock) {
      setTimeout(() => simulateMoniepointWebhook(result.transactionRef), 10000);
    }

    return res.status(201).json(result);
  },
);

// POST /api/payments/send-patient-wallet-whatsapp-link
router.post(
  "/send-patient-wallet-whatsapp-link",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { patientId, amount, phone } = req.body;
    if (!patientId || !amount || !phone)
      return res
        .status(400)
        .json({ error: "patientId, amount, and phone are required" });

    const patient = await prisma.patient.findUniqueOrThrow({
      where: { id: patientId },
    });

    const result = await generatePaymentLink(
      null,
      parseFloat(amount),
      `${patient.firstName} ${patient.lastName}`,
      patient.email || `patient-${Date.now()}@example.com`,
      undefined,
      patientId,
    );

    const message = `Hello ${patient.firstName}, here is the payment link to deposit ₦${parseFloat(amount).toLocaleString()} into your Patient Wallet: \n\n${result.paymentUrl}\n\nThank you for choosing ${await hospitalBrand("Horama Specialist Hospital")}.`;

    let whatsappError: string | null = null;
    try {
      await sendWhatsappMessage(phone, message);
    } catch (err: any) {
      console.error("[WhatsApp] Failed to send patient wallet payment link:", err?.message || err);
      whatsappError = err?.message || "WhatsApp send failed";
    }

    return res.status(200).json({
      success: !whatsappError,
      paymentUrl: result.paymentUrl,
      whatsappError,
    });
  },
);

// POST /api/payments/confirm-moniepoint-transaction
router.post(
  "/confirm-moniepoint-transaction",
  authorize(UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { transactionRef } = req.body;
    if (!transactionRef) return res.status(400).json({ error: "transactionRef is required" });

    try {
      const transaction = await prisma.moniepointTransaction.findUnique({
        where: { transactionRef }
      });
      if (!transaction) return res.status(404).json({ error: "Transaction not found" });
      if (transaction.status === "PAID") return res.json({ success: true, message: "Transaction already paid" });

      // Update the transaction status to PAID
      const updatedTx = await handleWebhookCallback(transactionRef, "PAID", Number(transaction.amount));

      if (updatedTx) {
        if (updatedTx.familyProfileId) {
          let method = "BANK_TRANSFER";
          if (transactionRef.includes("-POS-")) method = "POS";
          if (transactionRef.includes("-LNK-")) method = "PAYMENT_LINK";

          const actualAmount = Number(updatedTx.amount);

          await prisma.$transaction(async (tx) => {
            await tx.familyProfile.update({
              where: { id: updatedTx.familyProfileId! },
              data: { accountBalance: { increment: actualAmount } },
            });

            await tx.familyTransaction.create({
              data: {
                familyProfileId: updatedTx.familyProfileId!,
                amount: actualAmount,
                type: "DEPOSIT",
                reference: transactionRef,
                notes: `Moniepoint Deposit (${method}) - Manually Confirmed`,
                processedById: req.user!.id,
              },
            });
          });

          await notifyRoles(
            [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR],
            NotificationType.GENERAL,
            "Family Deposit Received",
            `A deposit of ₦${actualAmount} via ${method} (Manually Confirmed) has been recorded.`,
            { familyProfileId: updatedTx.familyProfileId }
          );
        }

        if (updatedTx.patientId) {
          let method = "BANK_TRANSFER";
          if (transactionRef.includes("-POS-")) method = "POS";
          if (transactionRef.includes("-LNK-")) method = "PAYMENT_LINK";

          const actualAmount = Number(updatedTx.amount);

          await prisma.$transaction(async (tx) => {
            await tx.patient.update({
              where: { id: updatedTx.patientId! },
              data: { walletBalance: { increment: actualAmount } },
            });

            await tx.patientWalletTransaction.create({
              data: {
                patientId: updatedTx.patientId!,
                amount: actualAmount,
                type: "DEPOSIT",
                reference: transactionRef,
                notes: `Moniepoint Deposit (${method}) - Manually Confirmed`,
                processedById: req.user!.id,
              },
            });
          });

          await notifyRoles(
            [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR],
            NotificationType.GENERAL,
            "Patient Wallet Deposit Received",
            `A deposit of ₦${actualAmount} via ${method} (Manually Confirmed) has been recorded.`,
            { walletPatientId: updatedTx.patientId }
          );
        }

        if (updatedTx.invoiceId) {
          const invoice = await prisma.invoice.findUnique({
            where: { id: updatedTx.invoiceId },
            include: { patient: true },
          });
          if (invoice) {
            const receiptNo = await generateReceiptNumber();

            let method = "BANK_TRANSFER";
            if (transactionRef.includes("-POS-")) method = "POS";
            if (transactionRef.includes("-LNK-")) method = "PAYMENT_LINK";

            await prisma.payment.create({
              data: {
                invoiceId: invoice.id,
                amount: updatedTx.amount,
                method: method as any,
                receiptNo,
                reference: transactionRef,
                notes: `Paid via Moniepoint (${method}) - Manually Confirmed`,
                processedById: req.user!.id,
              },
            });

            const credited = await creditInvoicePayment(invoice.id, Number(updatedTx.amount));
            if (Number(credited.balanceDue) <= 0) {
              await advanceVisitAfterPayment(invoice.id);
            }
          }
        }
      }

      return res.json({ success: true, message: "Transaction confirmed successfully" });
    } catch (e: any) {
      console.error(e);
      return res.status(500).json({ error: e.message || "Failed to confirm transaction" });
    }
  }
);

export default router;

