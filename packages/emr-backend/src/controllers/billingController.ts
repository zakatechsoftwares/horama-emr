import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, authorizeFinanceApprover, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { recalculateInsuranceInvoice, broadcastClearedServicesForEncounter, advanceVisitAfterPayment, returnInvoiceReduction } from "../services/invoiceService";

const router = Router();
router.use(authenticate);

// Moves an admission off the nurse's "awaiting payment" queue once its invoice has
// been fully settled on the patient's side — cash payment, HMO approval, ward
// clearance, an exemption, or a discount that zeroes the balance. Admission.status
// is what the nurse's queue actually filters on, so every one of those approval
// routes needs to call this or the patient gets stuck showing as unpaid forever.
async function clearAdmissionForEncounter(encounterId: string): Promise<void> {
  const admission = await prisma.admission.findFirst({
    where: { encounterId, status: "PENDING_PAYMENT" },
    include: { patient: true },
  });
  if (!admission) return;

  await prisma.admission.update({
    where: { id: admission.id },
    data: { status: "PENDING_BED_ASSIGNMENT" },
  });
  await notifyRoles(
    [UserRole.NURSE],
    NotificationType.GENERAL,
    "New Admission Ready",
    `Patient ${admission.patient.firstName} ${admission.patient.lastName} has been cleared and needs a bed assignment.`,
    { admissionId: admission.id }
  );
}

// GET /api/billing/invoices
router.get("/invoices", async (req: AuthRequest, res: Response) => {
  const { status, patientId, paymentType, excludePaymentType, startDate, endDate, page = "1", limit = "20" } = req.query as Record<string, string>;
  const skip = (parseInt(page) - 1) * parseInt(limit);

  console.log(`[billing/invoices] paymentType=${paymentType} excludePaymentType=${excludePaymentType}`);

  const where: any = {};
  if (status) where.status = status.includes(',') ? { in: status.split(',') } : status;
  if (patientId) where.patientId = patientId;
  
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }
  
  // Always exclude INSURANCE from cashier unless explicitly requesting by paymentType
  if (paymentType) {
    where.paymentType = paymentType.includes(',') ? { in: paymentType.split(',') } : paymentType;
  } else if (excludePaymentType) {
    where.paymentType = { not: excludePaymentType };
  }

  const [invoices, total] = await Promise.all([
    prisma.invoice.findMany({
      where,
      skip,
      take: parseInt(limit),
      orderBy: { createdAt: "asc" },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, paymentType: true, hmoCompany: true, corporateOrganization: true } },
        lines: true,
        payments: true,
        discountRequest: true,
        partPaymentRequest: true,
        exemptionRequest: true,
      },
    }),
    prisma.invoice.count({ where }),
  ]);

  return res.json({ data: invoices, total, page: parseInt(page) });
});

// GET /api/billing/cashier-invoices  <-- Dedicated cashier endpoint, always excludes INSURANCE/CORPORATE_DEFERRED
// This is a live work queue (like the lab/pharmacy dashboards), not a paginated browse view —
// the cashier page fetches it with no page/limit params and expects the complete queue back.
// Paginating it silently hid invoices once unpaid volume passed one page, since nothing in the
// UI ever requested page 2 — so it stays unpaginated, newest-arrival-first like every other queue.
router.get("/cashier-invoices", async (req: AuthRequest, res: Response) => {
  const { status, patientId, paymentType, startDate, endDate } = req.query as Record<string, string>;

  const where: any = {
    // Always exclude INSURANCE and CORPORATE_DEFERRED – both handled by HMO desk.
    // FAMILY_DEFERRED is also excluded: it bills against the family's pooled balance
    // (see chargeDeferredAccount) and is settled at the family level (cashier/family —
    // FamilyAccountsPage), never by paying an individual invoice here. A family-deferred
    // invoice routinely sits at status ISSUED/PARTIAL forever by design (nothing ever
    // marks it PAID), so leaving it in this query meant every one of them permanently
    // cluttered "Requires Payment" with nothing a cashier could or should do about it.
    paymentType: paymentType ? paymentType : { notIn: ["INSURANCE", "CORPORATE_DEFERRED", "FAMILY_DEFERRED"] }
  };
  if (status) where.status = status.includes(',') ? { in: status.split(',') } : status;
  if (patientId) where.patientId = patientId;

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  const invoices = await prisma.invoice.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, paymentType: true, hmoCompany: true } },
      lines: true,
      payments: true,
      discountRequest: true,
      partPaymentRequest: true,
      exemptionRequest: true,
    },
  });

  return res.json({ data: invoices, total: invoices.length, page: 1 });
});

// GET /api/billing/insurance-claims — cashier's own read of the InsuranceClaim
// register, for billing visibility. The cashier Insurance Claims page used to call
// GET /reports/insurance, but that route is gated to PROPRIETOR/ACCOUNTANT/ADMIN —
// CASHIER was never actually allowed through, so the page silently 403'd for
// cashiers. Mirrors that route's query shape rather than widening its roles (which
// would also expose /reports/revenue, /reports/analytics, etc. to cashiers).
router.get("/insurance-claims", authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { from, to } = req.query as Record<string, string>;
  const start = from ? new Date(from) : new Date(new Date().setDate(1));
  const end = to ? new Date(to) : new Date();
  end.setHours(23, 59, 59, 999);

  const claims = await prisma.insuranceClaim.findMany({
    where: { createdAt: { gte: start, lte: end } },
    include: {
      invoice: {
        include: {
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true, insurancePolicyNo: true } },
          lines: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const summary = await prisma.insuranceClaim.groupBy({
    by: ["status"],
    _sum: { claimAmount: true },
    _count: true,
    where: { createdAt: { gte: start, lte: end } },
  });

  return res.json({ claims, summary });
});

// GET /api/billing/invoices/:id
router.get("/invoices/:id", async (req: AuthRequest, res: Response) => {
  const invoice = await prisma.invoice.findUnique({
    where: { id: (req.params.id as string) },
    include: {
      patient: { include: { hmoCompany: true, familyProfile: true, corporateOrganization: true } },
      encounter: { include: { doctor: { select: { firstName: true, lastName: true } } } },
      lines: {
        include: {
          // category drives the ICRC treatment form's section grouping (PrintableIcrcInvoice)
          service: { select: { name: true, category: true } },
          drugItem: { select: { genericName: true, strength: true } },
          hmoAuthorization: true,
        },
      },
      payments: { include: { processedBy: { select: { firstName: true, lastName: true } } } },
      discountRequest: { include: { requestedBy: { select: { firstName: true, lastName: true } }, approvedBy: { select: { firstName: true, lastName: true } } } },
      partPaymentRequest: true,
      exemptionRequest: { include: { requestedBy: { select: { firstName: true, lastName: true } }, approvedBy: { select: { firstName: true, lastName: true } } } },
      insuranceClaim: true,
      moniepointTransactions: true,
    },
  });

  if (!invoice) return res.status(404).json({ error: "Invoice not found" });
  return res.json(invoice);
});

// POST /api/billing/discount-request — cashier requests discount
router.post(
  "/discount-request",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amount, reason } = req.body;
    if (!invoiceId || !amount || !reason) {
      return res.status(400).json({ error: "invoiceId, amount, and reason are required" });
    }

    const request = await prisma.discountRequest.upsert({
      where: { invoiceId },
      update: {
        requestedById: req.user!.id,
        amount: parseFloat(amount),
        reason,
        status: "PENDING",
      },
      create: {
        invoiceId,
        requestedById: req.user!.id,
        amount: parseFloat(amount),
        reason,
        status: "PENDING",
      },
    });

    // Notify proprietor
    await notifyRoles(
      [UserRole.PROPRIETOR],
      NotificationType.APPROVAL_REQUEST,
      "Discount Approval Requested",
      `A discount of ₦${amount} was requested for invoice ${invoiceId}. Reason: ${reason}`,
      { type: "DISCOUNT", requestId: request.id, invoiceId, amount, reason }
    );

    return res.status(201).json(request);
  }
);

// POST /api/billing/part-payment-request
router.post(
  "/part-payment-request",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, amountNow, reason } = req.body;
    if (!invoiceId || !amountNow || !reason) {
      return res.status(400).json({ error: "invoiceId, amountNow, and reason are required" });
    }

    const request = await prisma.partPaymentRequest.upsert({
      where: { invoiceId },
      update: {
        requestedById: req.user!.id,
        amountNow: parseFloat(amountNow),
        reason,
        status: "PENDING",
      },
      create: {
        invoiceId,
        requestedById: req.user!.id,
        amountNow: parseFloat(amountNow),
        reason,
        status: "PENDING",
      },
    });

    await notifyRoles(
      [UserRole.PROPRIETOR],
      NotificationType.APPROVAL_REQUEST,
      "Part-Payment Approval Requested",
      `A part-payment of ₦${amountNow} was requested for invoice ${invoiceId}. Reason: ${reason}`,
      { type: "PART_PAYMENT", requestId: request.id, invoiceId, amountNow, reason }
    );

    return res.status(201).json(request);
  }
);

// PATCH /api/billing/discount-requests/:id/approve — proprietor approves
router.patch(
  "/discount-requests/:id/approve",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes, amount } = req.body;
    const updateData: any = {
      status: "APPROVED",
      approvedById: req.user!.id,
      reviewedAt: new Date(),
      reviewNotes,
    };

    if (amount !== undefined) {
      const parsedAmount = parseFloat(amount);
      if (isNaN(parsedAmount) || parsedAmount < 0) {
        return res.status(400).json({ error: "Invalid discount amount" });
      }
      updateData.amount = parsedAmount;
    }

    // Approve only a request that is still pending, and claim it atomically: approving
    // the same request twice (double click, two approvers) used to add the discount
    // to the invoice twice.
    const claimed = await prisma.discountRequest.updateMany({
      where: { id: req.params.id as string, status: "PENDING" },
      data: updateData,
    });
    if (claimed.count === 0) {
      return res.status(409).json({ error: "This discount request has already been decided." });
    }
    const request = await prisma.discountRequest.findUniqueOrThrow({
      where: { id: req.params.id as string },
      include: { invoice: true },
    });

    // Apply discount to invoice
    const invoice = request.invoice;
    const newDiscount = Number(invoice.discount) + Number(request.amount);
    const newNet = Math.max(0, Number(invoice.totalAmount) - newDiscount);
    let newBalance = Math.max(0, newNet - Number(invoice.paidAmount));

    // A discount that brings the balance to zero clears the invoice the same way a
    // full cash payment would — same isClearedForInpatient/admission handling as the
    // payment route, so an admission invoice doesn't stay stuck on the nurse's queue.
    const isFullyDiscounted = newBalance <= 0;

    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        discount: newDiscount,
        netAmount: newNet,
        balanceDue: newBalance,
        isClearedForInpatient: isFullyDiscounted ? true : invoice.isClearedForInpatient,
      },
    });

    // Already paid more than the discounted total, or charged to a family/corporate
    // pool: give the difference back (patient wallet / family account / pool).
    if (invoice.paymentType !== "INSURANCE") {
      await returnInvoiceReduction(invoice.id, Number(invoice.netAmount), newNet, {
        processedById: req.user!.id,
        reason: "Discount",
      });
    }

    if (invoice.paymentType === "INSURANCE") {
      await recalculateInsuranceInvoice(invoice.id);
    }

    if (isFullyDiscounted) {
      await advanceVisitAfterPayment(invoice.id);
      if (invoice.encounterId) {
        await broadcastClearedServicesForEncounter(invoice.encounterId);
        await clearAdmissionForEncounter(invoice.encounterId);
      }
    }

    return res.json(request);
  }
);

// PATCH /api/billing/discount-requests/:id/reject
router.patch(
  "/discount-requests/:id/reject",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes } = req.body;
    // A request already approved (and applied to the invoice) can't be flipped to rejected.
    const claimed = await prisma.discountRequest.updateMany({
      where: { id: req.params.id as string, status: "PENDING" },
      data: { status: "REJECTED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes },
    });
    if (claimed.count === 0) {
      return res.status(409).json({ error: "This discount request has already been decided." });
    }
    const request = await prisma.discountRequest.findUniqueOrThrow({ where: { id: req.params.id as string } });
    return res.json(request);
  }
);

// PATCH /api/billing/part-payment-requests/:id/approve
router.patch(
  "/part-payment-requests/:id/approve",
  authorizeFinanceApprover,
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes, approvedAmountNow } = req.body;
    
    let updateData: any = { status: "APPROVED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes };
    if (approvedAmountNow !== undefined) {
      updateData.amountNow = approvedAmountNow;
    }

    const request = await prisma.partPaymentRequest.update({
      where: { id: (req.params.id as string) },
      data: updateData,
    });
    return res.json(request);
  }
);

// PATCH /api/billing/part-payment-requests/:id/reject
router.patch(
  "/part-payment-requests/:id/reject",
  authorizeFinanceApprover,
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes } = req.body;
    const request = await prisma.partPaymentRequest.update({
      where: { id: (req.params.id as string) },
      data: { status: "REJECTED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes },
    });
    return res.json(request);
  }
);

// POST /api/billing/exemption-request
router.post(
  "/exemption-request",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, reason } = req.body;
    if (!invoiceId || !reason) {
      return res.status(400).json({ error: "invoiceId and reason are required" });
    }

    const request = await prisma.exemptionRequest.upsert({
      where: { invoiceId },
      update: {
        requestedById: req.user!.id,
        reason,
        status: "PENDING",
      },
      create: {
        invoiceId,
        requestedById: req.user!.id,
        reason,
        status: "PENDING",
      },
    });

    await notifyRoles(
      [UserRole.PROPRIETOR],
      NotificationType.APPROVAL_REQUEST,
      "Exemption Approval Requested",
      `An exemption was requested for invoice ${invoiceId}. Reason: ${reason}`,
      { type: "EXEMPTION", requestId: request.id, invoiceId, reason }
    );

    return res.status(201).json(request);
  }
);

// PATCH /api/billing/exemption-requests/:id/approve
router.patch(
  "/exemption-requests/:id/approve",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes } = req.body;
    // Only a pending request, claimed atomically (see the discount approval above).
    const claimed = await prisma.exemptionRequest.updateMany({
      where: { id: req.params.id as string, status: "PENDING" },
      data: { status: "APPROVED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes },
    });
    if (claimed.count === 0) {
      return res.status(409).json({ error: "This exemption request has already been decided." });
    }
    const request = await prisma.exemptionRequest.findUniqueOrThrow({
      where: { id: req.params.id as string },
      include: { invoice: true },
    });

    // Apply waiver to invoice — a 100% waiver clears it the same way a full cash
    // payment would, so isClearedForInpatient is set unconditionally here (unlike
    // the discount route, which only sets it if the discount zeroes the balance).
    const invoice = request.invoice;
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        status: "WAIVED",
        balanceDue: 0,
        netAmount: 0,
        discount: invoice.totalAmount, // 100% discount effectively
        isClearedForInpatient: true,
      },
    });

    // Anything already paid on a now-waived invoice goes back to the patient (wallet /
    // family account), and a family/corporate pool gets its charge back.
    if (invoice.paymentType !== "INSURANCE") {
      await returnInvoiceReduction(invoice.id, Number(invoice.netAmount), 0, {
        processedById: req.user!.id,
        reason: "Waiver",
      });
    }

    if (invoice.encounterId) {
      await broadcastClearedServicesForEncounter(invoice.encounterId);
      await clearAdmissionForEncounter(invoice.encounterId);
    }
    await advanceVisitAfterPayment(invoice.id);

    return res.json(request);
  }
);

// PATCH /api/billing/exemption-requests/:id/reject
router.patch(
  "/exemption-requests/:id/reject",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes } = req.body;
    // A request already approved (and applied to the invoice) can't be flipped to rejected.
    const claimed = await prisma.exemptionRequest.updateMany({
      where: { id: req.params.id as string, status: "PENDING" },
      data: { status: "REJECTED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes },
    });
    if (claimed.count === 0) {
      return res.status(409).json({ error: "This exemption request has already been decided." });
    }
    const request = await prisma.exemptionRequest.findUniqueOrThrow({ where: { id: req.params.id as string } });
    return res.json(request);
  }
);

// GET /api/billing/pending-approvals — proprietor view
router.get(
  "/pending-approvals",
  authorizeFinanceApprover,
  async (req: AuthRequest, res: Response) => {
    const isProprietorOrAdmin = req.user!.role === UserRole.PROPRIETOR || req.user!.role === UserRole.ADMIN;

    const [discounts, partPayments, exemptions, wardClearances, familyApprovals] = await Promise.all([
      isProprietorOrAdmin ? prisma.discountRequest.findMany({
        where: { status: "PENDING" },
        include: {
          invoice: { include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
          requestedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
      }) : Promise.resolve([]),
      prisma.partPaymentRequest.findMany({
        where: { status: "PENDING" },
        include: {
          invoice: { include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
          requestedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      isProprietorOrAdmin ? prisma.exemptionRequest.findMany({
        where: { status: "PENDING" },
        include: {
          invoice: { include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
          requestedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
      }) : Promise.resolve([]),
      prisma.wardClearanceRequest.findMany({
        where: { status: "PENDING" },
        include: {
          invoice: { include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
          requestedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.patient.findMany({
        where: { familyApprovalStatus: "PENDING" },
        include: {
          familyProfile: { select: { familyName: true } },
          registeredBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return res.json({ discounts, partPayments, exemptions, wardClearances, familyApprovals });
  }
);

// GET /api/billing/exemption-history — all exemptions (for proprietor log)
router.get(
  "/exemption-history",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (_req, res: Response) => {
    const exemptions = await prisma.exemptionRequest.findMany({
      include: {
        invoice: {
          include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } }
        },
        requestedBy: { select: { firstName: true, lastName: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.json(exemptions);
  }
);

// GET /api/billing/discount-history — all discount requests (for proprietor log)
router.get(
  "/discount-history",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (_req, res: Response) => {
    const discounts = await prisma.discountRequest.findMany({
      include: {
        invoice: {
          include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } }
        },
        requestedBy: { select: { firstName: true, lastName: true, role: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.json(discounts);
  }
);

// GET /api/billing/part-payment-history — all part-payment requests (for proprietor log)
router.get(
  "/part-payment-history",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (_req, res: Response) => {
    const partPayments = await prisma.partPaymentRequest.findMany({
      include: {
        invoice: {
          include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } }
        },
        requestedBy: { select: { firstName: true, lastName: true, role: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.json(partPayments);
  }
);

// --- WARD CLEARANCE REQUESTS ---

// POST /api/billing/ward-clearance-request
router.post(
  "/ward-clearance-request",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { invoiceId, reason } = req.body;
    if (!invoiceId || !reason) {
      return res.status(400).json({ error: "invoiceId and reason are required" });
    }

    const request = await prisma.wardClearanceRequest.upsert({
      where: { invoiceId },
      update: {
        requestedById: req.user!.id,
        reason,
        status: "PENDING",
      },
      create: {
        invoiceId,
        requestedById: req.user!.id,
        reason,
        status: "PENDING",
      },
    });

    await notifyRoles(
      [UserRole.PROPRIETOR],
      NotificationType.APPROVAL_REQUEST,
      "Ward Clearance Approval Requested",
      `A ward clearance was requested for invoice ${invoiceId}. Reason: ${reason}`,
      { type: "WARD_CLEARANCE", requestId: request.id, invoiceId, reason }
    );

    return res.status(201).json(request);
  }
);

// PATCH /api/billing/ward-clearance-requests/:id/approve
router.patch(
  "/ward-clearance-requests/:id/approve",
  authorizeFinanceApprover,
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes } = req.body;
    const request = await prisma.wardClearanceRequest.update({
      where: { id: (req.params.id as string) },
      data: { status: "APPROVED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes },
      include: { invoice: true },
    });

    // Mark invoice as cleared for inpatient
    await prisma.invoice.update({
      where: { id: request.invoiceId },
      data: { isClearedForInpatient: true },
    });

    // Pharmacy/lab get their own actionable, correctly-linked notifications
    // (PRESCRIPTION_READY / INVESTIGATION_ORDERED) from broadcastClearedServicesForEncounter
    // below — they have no invoice page to land on, so including them here was dead weight.
    await notifyRoles(
      [UserRole.CASHIER],
      NotificationType.GENERAL,
      "Ward Clearance Approved",
      `Invoice ${request.invoice.invoiceNo} has been cleared for inpatient services.`,
      { invoiceId: request.invoiceId }
    );

    if (request.invoice.encounterId) {
      await broadcastClearedServicesForEncounter(request.invoice.encounterId);
    }

    // If this invoice is for an admission that is PENDING_PAYMENT, update it to PENDING_BED_ASSIGNMENT
    if (request.invoice.encounterId) {
      await clearAdmissionForEncounter(request.invoice.encounterId);
    }

    return res.json(request);
  }
);

// PATCH /api/billing/ward-clearance-requests/:id/reject
router.patch(
  "/ward-clearance-requests/:id/reject",
  authorizeFinanceApprover,
  async (req: AuthRequest, res: Response) => {
    const { reviewNotes } = req.body;
    const request = await prisma.wardClearanceRequest.update({
      where: { id: (req.params.id as string) },
      data: { status: "REJECTED", approvedById: req.user!.id, reviewedAt: new Date(), reviewNotes },
    });
    return res.json(request);
  }
);

// GET /api/billing/ward-clearance-history
router.get(
  "/ward-clearance-history",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (_req, res: Response) => {
    const requests = await prisma.wardClearanceRequest.findMany({
      include: {
        invoice: {
          include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } }
        },
        requestedBy: { select: { firstName: true, lastName: true, role: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.json(requests);
  }
);

// --- INPATIENT SUMMARY ---

// GET /api/billing/inpatient-summary
// Lists all active admissions with their cumulative invoices
router.get(
  "/inpatient-summary",
  authorize(UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR, UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { patientId } = req.query as Record<string, string>;

    const where: any = {
      status: { not: "DISCHARGED" }
    };
    if (patientId) where.patientId = patientId;

    const admissions = await prisma.admission.findMany({
      where,
      include: {
        patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, paymentType: true, phone: true } },
        ward: true,
        bed: true,
        progressNotes: {
          include: {
            invoice: {
              include: {
                wardClearanceRequest: true
              }
            }
          }
        }
      },
      orderBy: { admissionDate: "desc" }
    });

    const initialEncounterIds = admissions.map(a => a.encounterId).filter(Boolean);
    const initialEncounters = await prisma.encounter.findMany({
      where: { id: { in: initialEncounterIds } },
      include: {
        invoice: {
          include: {
            wardClearanceRequest: true
          }
        }
      }
    });

    const initialEncounterMap = new Map(initialEncounters.map(e => [e.id, e]));

    // Calculate cumulative bills
    const summary = admissions.map(adm => {
      let cumulativeTotal = 0;
      let cumulativePaid = 0;
      let cumulativeBalance = 0;
      const allInvoices: any[] = [];

      const initialEnc = adm.encounterId ? initialEncounterMap.get(adm.encounterId) : null;
      const allEncounters = adm.progressNotes.filter(e => e.id !== initialEnc?.id);
      if (initialEnc) {
        allEncounters.push(initialEnc);
      }

      for (const enc of allEncounters) {
        if (enc.invoice) {
          if (enc.invoice.paymentType === "INSURANCE" && !enc.invoice.isClearedToQueue) {
            continue;
          }
          cumulativeTotal += Number(enc.invoice.totalAmount);
          cumulativePaid += Number(enc.invoice.paidAmount);
          cumulativeBalance += Number(enc.invoice.balanceDue);
          allInvoices.push({ ...enc.invoice, encounterType: enc.type || "ADMISSION" });
        }
      }

      return {
        ...adm,
        cumulativeTotal,
        cumulativePaid,
        cumulativeBalance,
        invoices: allInvoices.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      };
    });

    return res.json(summary);
  }
);

import { sendWhatsappMessage } from "../services/whatsappService";
// Note: We would import an email service here, but for simplicity we will use nodemailer directly or skip if not configured.
import nodemailer from "nodemailer";
import { hospitalBrand } from "../lib/hospitalBrand";

// POST /api/billing/invoices/:id/remind
router.post("/invoices/:id/remind", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: { patient: true }
    });

    if (!invoice) return res.status(404).json({ error: "Invoice not found" });
    if (invoice.status === "PAID" || invoice.status === "WAIVED") {
      return res.status(400).json({ error: "Invoice is already settled" });
    }

    const { patient } = invoice;
    const balance = Number(invoice.balanceDue).toLocaleString("en-NG", { minimumFractionDigits: 2 });
    
    const message = `Hello ${patient.firstName},\n\nThis is a friendly reminder from ${await hospitalBrand("Horama Specialist Hospital")} regarding your outstanding balance of ₦${balance} for Invoice #${invoice.invoiceNo}. Please arrange payment at your earliest convenience.\n\nThank you for choosing Horama.`;

    const results: any = { whatsapp: false, email: false };

    // Send WhatsApp if phone exists
    if (patient.phone) {
      try {
        await sendWhatsappMessage(patient.phone, message);
        results.whatsapp = true;
        await prisma.debtReminderLog.create({ data: { invoiceId: id, patientId: patient.id, method: "WHATSAPP", status: "SUCCESS", message } });
      } catch (err: any) {
        console.error(`[Debt Reminder] WhatsApp failed for ${patient.phone}:`, err.message);
        results.whatsappError = err.message;
        await prisma.debtReminderLog.create({ data: { invoiceId: id, patientId: patient.id, method: "WHATSAPP", status: "FAILED", message: err.message } });
      }
    }

    // Send Email if email exists
    if (patient.email) {
      try {
        // Only attempt if SMTP is configured, else simulate
        if (process.env.SMTP_HOST) {
          const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT) || 587,
            secure: false,
            auth: {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            },
          });
          await transporter.sendMail({
            from: `"${await hospitalBrand("Horama")} Billing" <${process.env.SMTP_USER}>`,
            to: patient.email,
            subject: `Outstanding Balance Reminder - Invoice #${invoice.invoiceNo}`,
            text: message,
          });
          results.email = true;
          await prisma.debtReminderLog.create({ data: { invoiceId: id, patientId: patient.id, method: "EMAIL", status: "SUCCESS", message } });
        } else {
          console.log(`[Debt Reminder] Simulated Email to ${patient.email}: ${message}`);
          results.email = true; // Simulated success
          await prisma.debtReminderLog.create({ data: { invoiceId: id, patientId: patient.id, method: "EMAIL", status: "SUCCESS", message: "[SIMULATED] " + message } });
        }
      } catch (err: any) {
        console.error(`[Debt Reminder] Email failed for ${patient.email}:`, err.message);
        results.emailError = err.message;
        await prisma.debtReminderLog.create({ data: { invoiceId: id, patientId: patient.id, method: "EMAIL", status: "FAILED", message: err.message } });
      }
    }

    return res.json({ success: true, results, message: "Reminders sent successfully" });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

router.get("/invoices/:id/reminders", authorize(UserRole.ADMIN, UserRole.PROPRIETOR, UserRole.ACCOUNTANT), async (req, res) => {
  try {
    const logs = await prisma.debtReminderLog.findMany({
      where: { invoiceId: req.params.id as string },
      orderBy: { sentAt: "desc" }
    });
    return res.json(logs);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
