import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

const CLAIM_DESK_ROLES = [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN, UserRole.RECEPTIONIST] as const;

// "YYYY-MM" -> the calendar month as a [gte, lt) Date range. Used to scope a
// monthly claim to services actually incurred that month, rather than every
// still-unclaimed line regardless of age.
function periodToDateRange(period: string): { gte: Date; lt: Date } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]); // 1-12
  if (month < 1 || month > 12) return null;
  const gte = new Date(Date.UTC(year, month - 1, 1));
  const lt = new Date(Date.UTC(year, month, 1));
  return { gte, lt };
}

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

// POST /api/claims/monthly — saves a claim draft. The claim's own lines are
// re-validated and locked in atomically via insuranceClaimLine (a unique
// constraint on invoiceLineId), not just trusted from the request body: two
// concurrent submissions racing to claim the same invoice line (a double-
// click on "Save Claim Draft", or two staff working the same HMO) will have
// the loser's transaction fail on that constraint instead of both silently
// succeeding and double-billing the HMO for the same service.
router.post(
  "/monthly",
  authorize(...CLAIM_DESK_ROLES),
  async (req: AuthRequest, res: Response) => {
    const { hmoCompanyId, period, claimLines, insurerName } = req.body;

    if (!hmoCompanyId || !period || !claimLines) {
      return res.status(400).json({ error: "Missing required fields" });
    }
    if (!Array.isArray(claimLines) || claimLines.length === 0) {
      return res.status(400).json({ error: "At least one claim line is required" });
    }

    try {
      const invoiceLineIds = claimLines
        .map((l: any) => l.invoiceLineId)
        .filter((id: any): id is string => typeof id === "string" && id.length > 0);

      // What the HMO is billed comes from the invoice, not the request: a line
      // tied to an invoice line must still be an approved service for this HMO
      // and match its billed amount. Manual lines have no invoice to compare
      // against, so they only need a positive amount. The claim total is always
      // worked out here, so it can't drift from its lines.
      const invoiceLines = await prisma.invoiceLine.findMany({
        where: {
          id: { in: invoiceLineIds },
          approvalStatus: "APPROVED",
          invoice: { paymentType: "INSURANCE", patient: { hmoCompanyId } },
        },
        select: { id: true, totalPrice: true },
      });
      const billedKoboById = new Map(invoiceLines.map((l) => [l.id, Math.round(Number(l.totalPrice) * 100)]));

      let totalKobo = 0;
      const validatedLines: any[] = [];
      for (const line of claimLines) {
        const label = line.serviceDescription || "A service line";
        const kobo = Math.round(Number(line.amount) * 100);
        if (typeof line.invoiceLineId === "string" && line.invoiceLineId.length > 0) {
          const billedKobo = billedKoboById.get(line.invoiceLineId);
          if (billedKobo === undefined) {
            return res.status(400).json({ error: `${label} is not an approved service for this HMO. Refresh the approved-services list and try again.` });
          }
          if (kobo !== billedKobo) {
            return res.status(400).json({ error: `${label} must be claimed at its billed amount of ₦${(billedKobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}.` });
          }
        } else if (!Number.isFinite(kobo) || kobo <= 0) {
          return res.status(400).json({ error: `${label} needs an amount greater than zero.` });
        }
        totalKobo += kobo;
        validatedLines.push({ ...line, amount: kobo / 100 });
      }
      if (totalKobo <= 0) {
        return res.status(400).json({ error: "The claim total must be greater than zero." });
      }

      const claim = await prisma.$transaction(async (tx) => {
        const created = await tx.insuranceClaim.create({
          data: {
            hmoCompanyId,
            insurerName,
            monthlyClaimPeriod: period,
            claimLines: validatedLines,
            claimAmount: totalKobo / 100,
            status: "DRAFT",
          },
        });
        if (invoiceLineIds.length > 0) {
          // Fails as one unit if any invoiceLineId is already claimed
          // (unique constraint) — no skipDuplicates, so a partial/silent
          // success isn't possible here.
          await tx.insuranceClaimLine.createMany({
            data: invoiceLineIds.map((invoiceLineId: string) => ({ claimId: created.id, invoiceLineId })),
          });
        }
        return created;
      });
      return res.status(201).json(claim);
    } catch (err: any) {
      if (err.code === "P2002") {
        return res.status(409).json({ error: "One or more of these services has already been claimed in another claim. Refresh the approved-services list and try again." });
      }
      console.error("Failed to create monthly claim:", err);
      return res.status(500).json({ error: "Failed to create claim" });
    }
  }
);

// DELETE /api/claims/monthly/:id — withdraw a DRAFT claim, e.g. the wrong HMO
// was picked or a line shouldn't have been included. Only DRAFT is
// deletable — once SUBMITTED it's already out at the HMO's portal and
// deleting it here wouldn't undo that. Cascade-deletes its
// insuranceClaimLine rows, which is what actually releases those invoice
// lines back into GET /monthly/approved-lines.
router.delete(
  "/monthly/:id",
  authorize(...CLAIM_DESK_ROLES),
  async (req: AuthRequest, res: Response) => {
    const claim = await prisma.insuranceClaim.findUnique({ where: { id: req.params.id as string } });
    if (!claim) return res.status(404).json({ error: "Claim not found" });
    if (claim.status !== "DRAFT") {
      return res.status(400).json({ error: "Only a DRAFT claim can be deleted — it has already been submitted." });
    }
    await prisma.insuranceClaim.delete({ where: { id: claim.id } });
    return res.json({ success: true });
  }
);

// PATCH /api/claims/:id/submit
router.patch(
  "/:id/submit",
  authorize(...CLAIM_DESK_ROLES),
  async (req: AuthRequest, res: Response) => {
    const claim = await prisma.insuranceClaim.findUnique({ where: { id: req.params.id as string } });
    if (!claim) return res.status(404).json({ error: "Claim not found" });
    if (claim.status !== "DRAFT") {
      return res.status(400).json({ error: `Cannot submit a claim that is already ${claim.status}` });
    }
    const updated = await prisma.insuranceClaim.update({
      where: { id: claim.id },
      data: { status: "SUBMITTED", submittedAt: new Date() }
    });
    return res.json(updated);
  }
);

// PATCH /api/claims/:id/acknowledge — HMO has confirmed receipt of the claim
// (a distinct checkpoint from actually approving/paying it).
router.patch(
  "/:id/acknowledge",
  authorize(...CLAIM_DESK_ROLES),
  async (req: AuthRequest, res: Response) => {
    const claim = await prisma.insuranceClaim.findUnique({ where: { id: req.params.id as string } });
    if (!claim) return res.status(404).json({ error: "Claim not found" });
    if (claim.status !== "SUBMITTED") {
      return res.status(400).json({ error: `Cannot acknowledge a claim that is ${claim.status} — it must be SUBMITTED first` });
    }
    const updated = await prisma.insuranceClaim.update({
      where: { id: claim.id },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() }
    });
    return res.json(updated);
  }
);

// PATCH /api/claims/:id/approve — HMO has approved the claim for payment
// (some HMOs skip a separate acknowledgement step, so this is allowed
// straight from SUBMITTED too, not only from ACKNOWLEDGED).
router.patch(
  "/:id/approve",
  authorize(...CLAIM_DESK_ROLES),
  async (req: AuthRequest, res: Response) => {
    const claim = await prisma.insuranceClaim.findUnique({ where: { id: req.params.id as string } });
    if (!claim) return res.status(404).json({ error: "Claim not found" });
    if (claim.status !== "SUBMITTED" && claim.status !== "ACKNOWLEDGED") {
      return res.status(400).json({ error: `Cannot approve a claim that is ${claim.status} — it must be SUBMITTED or ACKNOWLEDGED first` });
    }
    const updated = await prisma.insuranceClaim.update({
      where: { id: claim.id },
      data: { status: "APPROVED", approvedAt: new Date() }
    });
    return res.json(updated);
  }
);

// PATCH /api/claims/:id/reject — HMO rejected the claim (in whole or part);
// rejectionReason is required so the discrepancy is explainable later.
router.patch(
  "/:id/reject",
  authorize(...CLAIM_DESK_ROLES),
  async (req: AuthRequest, res: Response) => {
    const { rejectionReason } = req.body;
    if (!rejectionReason) return res.status(400).json({ error: "rejectionReason is required" });

    const claim = await prisma.insuranceClaim.findUnique({ where: { id: req.params.id as string } });
    if (!claim) return res.status(404).json({ error: "Claim not found" });
    if (claim.status !== "SUBMITTED" && claim.status !== "ACKNOWLEDGED") {
      return res.status(400).json({ error: `Cannot reject a claim that is ${claim.status} — it must be SUBMITTED or ACKNOWLEDGED first` });
    }
    const updated = await prisma.insuranceClaim.update({
      where: { id: claim.id },
      data: { status: "REJECTED", rejectionReason }
    });
    return res.json(updated);
  }
);

// PATCH /api/claims/:id/paid
router.patch(
  "/:id/paid",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    // ₦0 is a real answer (the HMO paid nothing) and must be stored as 0 so the
    // claim shows its full discrepancy — a truthiness check used to drop it,
    // leaving a PAID claim with no amount and nothing flagged.
    const amountReceived = Number(req.body.amountReceived);
    if (req.body.amountReceived === undefined || req.body.amountReceived === null || req.body.amountReceived === ""
        || !Number.isFinite(amountReceived) || amountReceived < 0) {
      return res.status(400).json({ error: "Enter the amount received from the HMO (₦0 or more)." });
    }
    const claim = await prisma.insuranceClaim.findUnique({ where: { id: req.params.id as string } });
    if (!claim) return res.status(404).json({ error: "Claim not found" });
    if (!["SUBMITTED", "ACKNOWLEDGED", "APPROVED"].includes(claim.status)) {
      return res.status(400).json({ error: `Cannot mark a claim as paid while it is ${claim.status}` });
    }
    const updated = await prisma.insuranceClaim.update({
      where: { id: claim.id },
      data: {
        status: "PAID",
        paidAt: new Date(),
        amountReceived,
      }
    });
    return res.json(updated);
  }
);

// GET /api/claims/monthly/approved-lines
// Fetches approved invoice lines for a specific HMO, incurred within the
// given period, to auto-fill the claims table. Both hmoCompanyId and period
// are required — without a period this previously returned every
// still-unclaimed approved line regardless of age, silently pooling old
// stragglers into whatever month happened to be selected.
router.get("/monthly/approved-lines", async (req: AuthRequest, res: Response) => {
  try {
    const { hmoCompanyId, period } = req.query as Record<string, string>;
    if (!hmoCompanyId) return res.status(400).json({ error: "hmoCompanyId required" });
    if (!period) return res.status(400).json({ error: "period required" });
    const range = periodToDateRange(period);
    if (!range) return res.status(400).json({ error: "period must be in YYYY-MM format" });

    // Lines already locked into any claim (any status — DRAFT included, so a
    // still-unsubmitted draft can't be double-claimed either) via the
    // relational join table, not the old approach of re-scanning every
    // claim's claimLines JSON blob.
    const claimedLines = await prisma.insuranceClaimLine.findMany({
      where: { invoiceLineId: { not: null } },
      select: { invoiceLineId: true },
    });
    const claimedLineIds = claimedLines.map((l) => l.invoiceLineId as string);

    const lines = await prisma.invoiceLine.findMany({
      where: {
        approvalStatus: "APPROVED",
        id: { notIn: claimedLineIds },
        invoice: {
          paymentType: "INSURANCE",
          patient: { hmoCompanyId },
          createdAt: { gte: range.gte, lt: range.lt },
        },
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
