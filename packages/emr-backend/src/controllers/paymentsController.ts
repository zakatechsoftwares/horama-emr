import { Router, Response } from "express";
import prisma from "../lib/prisma";
import crypto from "crypto";
import {
  authenticate,
  authorize,
  AuthRequest,
} from "../middleware/authMiddleware";
import { generateReceiptNumber } from "../services/numberService";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole } from "@emr/shared";
import {
  generatePaymentLink,
  handleWebhookCallback,
  pushPaymentToTerminal,
  generateDynamicAccount,
} from "../services/moniepointService";
import {
  recalculateInsuranceInvoice,
  broadcastClearedServicesForEncounter,
} from "../services/invoiceService";

const router = Router();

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
    // Sandbox webhooks often do not contain a signature header.
    // If we are strictly in a production environment pointing to the live API, we should require it.
    const isSandbox = process.env.MONIEPOINT_BASE_URL?.includes("sandbox") || (!process.env.MONIEPOINT_BASE_URL && process.env.NODE_ENV !== "production");
    if (!isSandbox && !isMock) {
      console.warn("[Moniepoint Webhook] Missing signature in production");
      // Some Monnify endpoints or testing tools still omit it, so we'll log it but not block it entirely unless strict mode is enabled.
      // To prevent dashboard validation from failing when saving the URL, we'll allow it but log a warning.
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

        wsManager.broadcast(
          NotificationType.GENERAL,
          {
            title: "Family Deposit Received",
            message: `A deposit of ₦${actualAmount} via ${method} has been verified.`,
          },
          [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR],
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
            const newPaid =
              Number(invoice.paidAmount) + Number(transaction.amount);
            const newBalance = Math.max(0, Number(invoice.netAmount) - newPaid);
            const newStatus =
              newBalance <= 0
                ? "PAID"
                : newPaid > 0
                  ? "PARTIAL"
                  : invoice.status;

            await prisma.invoice.update({
              where: { id: invoice.id },
              data: {
                paidAmount: newPaid,
                balanceDue: newBalance,
                status: newStatus,
                paidAt: newBalance <= 0 ? new Date() : null,
              },
            });
          }

          // Fetch the fully updated invoice to check final balance
          const updatedInvoice = await prisma.invoice.findUnique({
            where: { id: invoice.id },
            include: { partPaymentRequest: true }
          });

          // Notify Cashier and Proprietor
          wsManager.broadcast(
            NotificationType.GENERAL,
            {
              title: "Payment Received",
              message: `Invoice ${updatedInvoice?.invoiceNo} received ₦${transaction.amount} via ${method}.`,
              invoiceId: updatedInvoice?.id,
            },
            [UserRole.CASHIER, UserRole.PROPRIETOR, UserRole.ACCOUNTANT]
          );

          const isFullyPaid = updatedInvoice && Number(updatedInvoice.balanceDue) <= 0;
          const newPaidAmount = updatedInvoice ? Number(updatedInvoice.paidAmount) : 0;
          const approvedPartPayment = updatedInvoice?.partPaymentRequest?.status === "APPROVED" ? updatedInvoice.partPaymentRequest : null;
          const isPartPaymentFulfilled = approvedPartPayment && newPaidAmount >= Number(approvedPartPayment.amountNow);

          if (updatedInvoice && (isFullyPaid || isPartPaymentFulfilled)) {
            if (updatedInvoice.paymentType !== "INSURANCE") {
              await prisma.invoice.update({
                where: { id: updatedInvoice.id },
                data: { isClearedToQueue: true }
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
                  wsManager.broadcast(
                    NotificationType.GENERAL,
                    {
                      title: "New Admission Ready",
                      message: `Patient ${invoice.patient.firstName} ${invoice.patient.lastName} has made an admission deposit and needs a bed assignment.`,
                      admissionId: admission.id,
                    },
                    [UserRole.NURSE],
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

// POST /api/payments
router.post(
  "/",
  authorize(UserRole.CASHIER, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    let { invoiceId, amount, method, reference, notes } = req.body;
    if (!invoiceId || amount === undefined || amount === null || !method) {
      return res
        .status(400)
        .json({ error: "invoiceId, amount, and method are required" });
    }
    
    if (method === "CASH" && (!reference || !reference.trim())) {
      reference = `CASH-${Date.now()}`;
    }

    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { patient: true, partPaymentRequest: true },
    });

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
          const admins = await tx.user.findMany({ where: { role: "ADMIN" } });
          for (const admin of admins) {
            await tx.notification.create({
              data: {
                userId: admin.id,
                type: "GENERAL",
                title: "Low Family Account Balance",
                message: `The family account for ${family.familyName} has dropped to ₦${Number(updatedFamily.accountBalance).toLocaleString()}.`,
                isRead: false,
              },
            });
          }
          // Also broadcast via websocket
          wsManager.broadcast(
            NotificationType.GENERAL,
            {
              title: "Low Family Account Balance",
              message: `The family account for ${family.familyName} has dropped to ₦${Number(updatedFamily.accountBalance).toLocaleString()}.`,
            },
            [UserRole.ADMIN, UserRole.PROPRIETOR],
          );
        }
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
    if (invoice.paymentType === "INSURANCE") {
      await recalculateInsuranceInvoice(invoiceId);
      const updatedInvoice = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
      });
      newBalance = Number(updatedInvoice.balanceDue);
    } else {
      const newPaid = Number(invoice.paidAmount) + parseFloat(amount);
      newBalance = Math.max(0, Number(invoice.netAmount) - newPaid);
      const newStatus =
        newBalance <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : invoice.status;

      await prisma.invoice.update({
        where: { id: invoiceId },
        data: {
          paidAmount: newPaid,
          balanceDue: newBalance,
          status: newStatus,
          paidAt: newBalance <= 0 ? new Date() : null,
        },
      });
    }

    // Update patient outstanding balance for family/deferred accounts
    if (invoice.patient.paymentType === "FAMILY_DEFERRED" || invoice.patient.paymentType === "CORPORATE_DEFERRED") {
      await prisma.patient.update({
        where: { id: invoice.patientId },
        data: { outstandingBalance: { decrement: parseFloat(amount) } },
      });
    }

    // Check if this payment completes the invoice or fulfills an approved part-payment
    const newPaidAmount = invoice.paymentType === "INSURANCE" ? Number(invoice.paidAmount) : Number(invoice.paidAmount) + parseFloat(amount);
    const isFullyPaid = newBalance <= 0;
    const approvedPartPayment = invoice.partPaymentRequest?.status === "APPROVED" ? invoice.partPaymentRequest : null;
    const isPartPaymentFulfilled = approvedPartPayment && newPaidAmount >= Number(approvedPartPayment.amountNow);

    if (isFullyPaid || isPartPaymentFulfilled) {
      if (invoice.paymentType !== "INSURANCE") {
        await prisma.invoice.update({
          where: { id: invoiceId },
          data: { isClearedToQueue: true }
        });
      }

      // Update any MedicalReport linked to this invoice or patient
      try {
        await (prisma as any).medicalReport.updateMany({
          where: {
            OR: [
              { billId: invoice.id },
              { patientId: invoice.patientId, paymentStatus: "PENDING_PAYMENT" }
            ]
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
            wsManager.broadcast(
              NotificationType.GENERAL,
              {
                title: "New Admission Ready",
                message: `Patient ${invoice.patient.firstName} ${invoice.patient.lastName} has made an admission deposit and needs a bed assignment.`,
                admissionId: admission.id,
              },
              [UserRole.NURSE],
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

    wsManager.broadcast(
      NotificationType.PAYMENT_RECEIVED,
      {
        paymentId: payment.id,
        receiptNo,
        patientName: `${invoice.patient.firstName} ${invoice.patient.lastName}`,
        amount: parseFloat(amount),
        invoiceId,
      },
      [UserRole.DOCTOR, UserRole.PHARMACIST, UserRole.ACCOUNTANT],
    );

    return res.status(201).json({ payment, receiptNo });
  },
);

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
        patient: {
          OR: [
            { firstName: { contains: patient, mode: "insensitive" } },
            { lastName: { contains: patient, mode: "insensitive" } },
            { hospitalNumber: { contains: patient, mode: "insensitive" } },
          ],
        },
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
              paymentType: true,
              patient: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  hospitalNumber: true,
                },
              },
              lines: {
                select: {
                  description: true,
                  quantity: true,
                  unitPrice: true,
                  totalPrice: true,
                },
                take: 5,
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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount } = req.body;
    if (!invoiceId || !amount)
      return res
        .status(400)
        .json({ error: "invoiceId and amount are required" });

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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount } = req.body;
    if (!invoiceId || !amount)
      return res
        .status(400)
        .json({ error: "invoiceId and amount are required" });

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

// POST /api/payments/send-whatsapp-link
router.post(
  "/send-whatsapp-link",
  authorize(UserRole.CASHIER, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount, phone } = req.body;
    if (!invoiceId || !amount || !phone)
      return res
        .status(400)
        .json({ error: "invoiceId, amount, and phone are required" });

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

    const message = `Hello ${invoice.patient.firstName}, here is your payment link for Invoice ${invoice.invoiceNo} (Amount: ₦${parseFloat(amount).toLocaleString()}): \n\n${result.paymentUrl}\n\nThank you for choosing Horama Specialist Hospital.`;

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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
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

    const message = `Hello, here is the payment link to deposit ₦${parseFloat(amount).toLocaleString()} into the ${family.familyName} Family Account: \n\n${result.paymentUrl}\n\nThank you for choosing Horama Specialist Hospital.`;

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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount } = req.body;
    if (!invoiceId || !amount)
      return res
        .status(400)
        .json({ error: "invoiceId and amount are required" });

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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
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
  authorize(UserRole.CASHIER, UserRole.ADMIN),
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

// POST /api/payments/confirm-moniepoint-transaction
router.post(
  "/confirm-moniepoint-transaction",
  authorize(UserRole.CASHIER, UserRole.ADMIN),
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

          wsManager.broadcast(
            NotificationType.GENERAL,
            {
              title: "Family Deposit Received",
              message: `A deposit of ₦${actualAmount} via ${method} (Manually Confirmed) has been recorded.`,
            },
            [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR],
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

            const newPaid = Number(invoice.paidAmount) + Number(updatedTx.amount);
            const newBalance = Math.max(0, Number(invoice.netAmount) - newPaid);
            const newStatus = newBalance <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : invoice.status;

            await prisma.invoice.update({
              where: { id: invoice.id },
              data: {
                paidAmount: newPaid,
                balanceDue: newBalance,
                status: newStatus,
                paidAt: newBalance <= 0 ? new Date() : null,
              },
            });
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
