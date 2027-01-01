import prisma from "../lib/prisma";
import { generateInvoiceNumber, generateReceiptNumber } from "./numberService";
import { notifyRoles, rolesForInvestigationCategories, notifyVisitStatusRoles } from "../lib/notify";
import { NotificationType, UserRole, getPacksNeeded } from "@emr/shared";
import type { PaymentType } from "@prisma/client";
import { findVisitForEncounter, nextVisitStatusForEncounter } from "./visitProgressService";
import { statusAfterCharge } from "../lib/invoiceStatus";

/**
 * Credits a non-insurance invoice with a payment atomically — the increment happens
 * at the database level (`paidAmount: { increment }`) rather than a client-computed
 * read-then-write, so two payments landing on the same invoice close together (two
 * cashiers, a webhook retry racing a manual confirmation, etc.) can never silently
 * lose one payment's effect on the tracked balance. Callers still create the
 * `Payment` row themselves; this only reconciles the invoice's own totals.
 */
export async function creditInvoicePayment(invoiceId: string, amount: number) {
  const afterIncrement = await prisma.invoice.update({
    where: { id: invoiceId },
    data: { paidAmount: { increment: amount } },
  });
  const newPaid = Number(afterIncrement.paidAmount);
  const newBalance = Math.max(0, Number(afterIncrement.netAmount) - newPaid);
  const newStatus = newBalance <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : afterIncrement.status;
  return prisma.invoice.update({
    where: { id: invoiceId },
    data: { balanceDue: newBalance, status: newStatus, paidAt: newBalance <= 0 ? new Date() : null },
  });
}

/**
 * Moves a visit sitting in WAITING_PAYMENT on once the invoice gating it is cleared.
 * Call this from every place an invoice can become "cleared" — a cashier or Moniepoint
 * payment (paymentsController), an HMO/Corporate desk approval (hmoController), a
 * waiver (billingController), or the FAMILY_DEFERRED auto-clear at creation — so the
 * visit advances regardless of how the patient ended up paying. Two kinds of invoice
 * gate a visit:
 * - a new-patient registration fee (POST /visits' registrationServiceId branch), linked
 *   via Invoice.visitId: the visit joins the nurses' queue (WAITING_TRIAGE);
 * - a consultation or direct-lab invoice, linked via Invoice.encounterId, that was
 *   still unpaid when the doctor submitted (encountersController) or the direct-lab
 *   visit was created: the visit moves to whatever is still outstanding — tests
 *   (WAITING_RESULTS), then drugs (WAITING_PHARMACY), otherwise COMPLETED. Without
 *   this the visit stayed in the cashier's WAITING_PAYMENT queue after being paid.
 *   From there advanceVisitAfterClinicalWork (visitProgressService) carries it on.
 * A no-op for an invoice gating no visit, or a visit already past WAITING_PAYMENT.
 */
export async function advanceVisitAfterPayment(invoiceId: string): Promise<void> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: { visitId: true, encounterId: true, patientId: true },
  });
  if (!invoice) return;

  if (invoice.visitId) {
    const visit = await prisma.visit.findUnique({ where: { id: invoice.visitId } });
    if (!visit || visit.status !== "WAITING_PAYMENT") return;

    const updatedVisit = await prisma.visit.update({
      where: { id: visit.id },
      data: { status: "WAITING_TRIAGE" },
      include: {
        patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true } },
      },
    });

    await notifyVisitStatusRoles(
      updatedVisit as any,
      NotificationType.QUEUE_UPDATE,
      "New Patient in Queue",
      `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName} has completed registration payment and joined the queue.`,
      { action: "NEW_VISIT", visitId: updatedVisit.id, patientId: updatedVisit.patient.id, visit: updatedVisit }
    );
    return;
  }

  if (!invoice.encounterId) return;
  const encounter = await prisma.encounter.findUnique({ where: { id: invoice.encounterId }, select: { visitId: true, patientId: true } });
  if (!encounter) return;

  const visit = await findVisitForEncounter(encounter, ["WAITING_PAYMENT"]);
  if (!visit) return;

  const nextStatus = await nextVisitStatusForEncounter(invoice.encounterId);

  const updatedVisit = await prisma.visit.update({
    where: { id: visit.id },
    data: { status: nextStatus },
    include: { patient: { select: { firstName: true, lastName: true } } },
  });
  const patientName = `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName}`;

  await notifyVisitStatusRoles(
    updatedVisit,
    NotificationType.QUEUE_UPDATE,
    "Patient Queue Update",
    `${patientName} has paid and is now ${nextStatus.replace(/_/g, " ").toLowerCase()}`,
    { action: "STATUS_UPDATE", visitId: updatedVisit.id, status: updatedVisit.status, patientName }
  );
}

/**
 * The payment type to bill a FAMILY_ACCOUNT/FAMILY_DEFERRED patient under right now,
 * worked out from their family rather than trusted from Patient.paymentType:
 * - membership still awaiting approval (familyApprovalStatus PENDING/REJECTED) or no
 *   family linked: OUT_OF_POCKET — the family hasn't agreed to pay yet, so the
 *   invoice goes to the cashier instead of being auto-cleared onto the family;
 * - otherwise the family's own setup decides, exactly as resolveFamilyPaymentType in
 *   patientsController does on registration: a credit limit means FAMILY_DEFERRED,
 *   none means FAMILY_ACCOUNT (prepaid deposit). Patient.paymentType can drift from
 *   that (older records, a family switched between deposit and deferred), and a
 *   FAMILY_ACCOUNT patient in a deferred family can never pay — the auto-deduction
 *   needs a positive balance, which a deferred family's never is.
 * Every other payment type is returned unchanged.
 */
export async function getBillingPaymentType(patient: { id: string; paymentType: PaymentType }): Promise<PaymentType> {
  if (patient.paymentType !== "FAMILY_ACCOUNT" && patient.paymentType !== "FAMILY_DEFERRED") return patient.paymentType;
  const row = await prisma.patient.findUnique({
    where: { id: patient.id },
    select: { familyApprovalStatus: true, familyProfile: { select: { creditLimit: true } } },
  });
  if (!row?.familyProfile) return "OUT_OF_POCKET";
  if (row.familyApprovalStatus === "PENDING" || row.familyApprovalStatus === "REJECTED") return "OUT_OF_POCKET";
  return row.familyProfile.creditLimit !== null ? "FAMILY_DEFERRED" : "FAMILY_ACCOUNT";
}

/** The patient with paymentType replaced by getBillingPaymentType — pass this, not
 * the raw patient, to chargeDeferredAccount/autoDeductFamilyAccountBalance and use
 * its paymentType on any new invoice. */
export async function withBillingPaymentType<T extends { id: string; paymentType: PaymentType }>(patient: T): Promise<T> {
  return { ...patient, paymentType: await getBillingPaymentType(patient) };
}

type DeferredPatient = {
  id: string;
  paymentType: string;
  familyProfileId: string | null;
  corporateOrganizationId: string | null;
};

/**
 * A FAMILY_DEFERRED or CORPORATE_DEFERRED patient has no personal running balance —
 * every charge pools onto their family's/organization's shared accountBalance instead
 * (mirrors the pre-paid FAMILY_ACCOUNT wallet, just allowed to go negative). Call this
 * wherever a deferred-type patient is billed; it's a no-op for every other payment type
 * and a no-op if the patient is somehow missing the family/org link it needs (that link
 * is a data-integrity gap for an admin to fix — clinical service still proceeds
 * regardless, since isClearedToQueue/isClearedForInpatient are set independently).
 */
export async function chargeDeferredAccount(
  patient: DeferredPatient,
  amount: number,
  opts: { invoiceId: string; processedById: string | null; notes: string }
): Promise<void> {
  if (amount <= 0) return;
  if (patient.paymentType === "FAMILY_DEFERRED" && patient.familyProfileId) {
    const familyProfileId = patient.familyProfileId;
    await prisma.$transaction([
      prisma.familyProfile.update({ where: { id: familyProfileId }, data: { accountBalance: { decrement: amount } } }),
      prisma.familyTransaction.create({
        data: { familyProfileId, amount, type: "DEDUCTION", reference: opts.invoiceId, notes: opts.notes, processedById: opts.processedById },
      }),
    ]);
  } else if (patient.paymentType === "CORPORATE_DEFERRED" && patient.corporateOrganizationId) {
    const corporateOrganizationId = patient.corporateOrganizationId;
    await prisma.$transaction([
      prisma.corporateOrganization.update({ where: { id: corporateOrganizationId }, data: { accountBalance: { decrement: amount } } }),
      prisma.corporateTransaction.create({
        data: { corporateOrganizationId, amount, type: "DEDUCTION", reference: opts.invoiceId, notes: opts.notes, processedById: opts.processedById },
      }),
    ]);
  }
}

/**
 * The repayment counterpart of chargeDeferredAccount — call when a cashier/accountant
 * records a real payment against a FAMILY_DEFERRED/CORPORATE_DEFERRED patient's
 * invoice, so the family/org's pooled debt shrinks back down by what was actually paid.
 */
export async function creditDeferredAccount(
  patient: DeferredPatient,
  amount: number,
  opts: { invoiceId: string; processedById: string | null; notes: string }
): Promise<void> {
  if (amount <= 0) return;
  if (patient.paymentType === "FAMILY_DEFERRED" && patient.familyProfileId) {
    const familyProfileId = patient.familyProfileId;
    await prisma.$transaction([
      prisma.familyProfile.update({ where: { id: familyProfileId }, data: { accountBalance: { increment: amount } } }),
      prisma.familyTransaction.create({
        data: { familyProfileId, amount, type: "DEPOSIT", reference: opts.invoiceId, notes: opts.notes, processedById: opts.processedById },
      }),
    ]);
  } else if (patient.paymentType === "CORPORATE_DEFERRED" && patient.corporateOrganizationId) {
    const corporateOrganizationId = patient.corporateOrganizationId;
    await prisma.$transaction([
      prisma.corporateOrganization.update({ where: { id: corporateOrganizationId }, data: { accountBalance: { increment: amount } } }),
      prisma.corporateTransaction.create({
        data: { corporateOrganizationId, amount, type: "DEPOSIT", reference: opts.invoiceId, notes: opts.notes, processedById: opts.processedById },
      }),
    ]);
  }
}

/**
 * A FAMILY_ACCOUNT patient's charge is deducted from their family's prepaid
 * accountBalance automatically the moment it's billed — unlike
 * chargeDeferredAccount's FAMILY_DEFERRED/CORPORATE_DEFERRED pools (unsecured
 * debt, allowed to go negative), this only fires when the family has enough
 * balance to cover the full amount. Insufficient balance leaves the invoice
 * exactly as an unpaid charge, same as OUT_OF_POCKET, so the existing cashier
 * flow (manual "Deduct from Family Account", possibly topped up with another
 * method) still applies — this never lets the balance go negative. Records a
 * real Payment row (method FAMILY_ACCOUNT) so it shows in payment history the
 * same as a cashier-processed one. No-op for every other payment type.
 * Returns whether it actually deducted.
 */
export async function autoDeductFamilyAccountBalance(
  patient: { id: string; paymentType: string; familyProfileId: string | null },
  amount: number,
  opts: { invoiceId: string; processedById: string | null; notes: string }
): Promise<boolean> {
  if (amount <= 0) return false;
  if (patient.paymentType !== "FAMILY_ACCOUNT" || !patient.familyProfileId) return false;

  const familyProfileId = patient.familyProfileId;
  const [family, invoice] = await Promise.all([
    prisma.familyProfile.findUnique({ where: { id: familyProfileId } }),
    prisma.invoice.findUnique({ where: { id: opts.invoiceId } }),
  ]);
  if (!family || !invoice || Number(family.accountBalance) < amount) return false;

  const receiptNo = await generateReceiptNumber();
  const newPaid = Number(invoice.paidAmount) + amount;
  const newBalance = Math.max(0, Number(invoice.netAmount) - newPaid);
  const isFullyPaid = newBalance <= 0;

  await prisma.$transaction([
    prisma.familyProfile.update({ where: { id: familyProfileId }, data: { accountBalance: { decrement: amount } } }),
    prisma.familyTransaction.create({
      data: { familyProfileId, amount, type: "DEDUCTION", reference: opts.invoiceId, notes: opts.notes, processedById: opts.processedById },
    }),
    prisma.payment.create({
      data: {
        invoiceId: opts.invoiceId,
        processedById: opts.processedById,
        amount,
        method: "FAMILY_ACCOUNT",
        receiptNo,
        notes: opts.notes,
      },
    }),
    prisma.invoice.update({
      where: { id: opts.invoiceId },
      data: {
        paidAmount: newPaid,
        balanceDue: newBalance,
        status: isFullyPaid ? "PAID" : "PARTIAL",
        paidAt: isFullyPaid ? new Date() : undefined,
        isClearedToQueue: true,
        isClearedForInpatient: true,
        hasUnclearedAddition: false,
      },
    }),
  ]);

  return true;
}

/**
 * Checks whether a patient was charged a consultation fee in the last 72 hours.
 */
export async function hasBeenChargedConsultationRecently(patientId: string): Promise<boolean> {
  const seventyTwoHoursAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);

  const recentConsultationLine = await prisma.invoiceLine.findFirst({
    where: {
      invoice: {
        patientId,
        createdAt: { gte: seventyTwoHoursAgo },
        status: { not: "WAIVED" },
      },
      OR: [
        { service: { category: "CONSULTATION" } },
        { description: { contains: "Consultation", mode: "insensitive" } },
      ],
    },
  });

  return !!recentConsultationLine;
}

/**
 * Auto-generates an invoice from a submitted encounter.
 * Pulls prices from the Service table for investigations,
 * drug prices from InvoiceLines already created by prescription.
 */
export async function generateInvoiceForEncounter(encounterId: string): Promise<void> {
  const encounter = await prisma.encounter.findUniqueOrThrow({
    where: { id: encounterId },
    include: {
      patient: true,
      investigations: { include: { service: true } },
      prescriptions: {
        include: {
          lines: { include: { drugItem: true } },
        },
      },
    },
  });

  // An invoice may already exist here — not just from a prior call to this function,
  // but also from a quick-ordered investigation ("Order Now") billed while the
  // encounter was still a draft. That invoice is deliberately incomplete
  // (fullyGenerated: false) until this runs its full pass at submit time. A
  // fullyGenerated invoice means this has already run to completion — nothing to do.
  const existing = await prisma.invoice.findUnique({ where: { encounterId }, include: { lines: true } });
  if (existing?.fullyGenerated) return;

  // Service-based lines already on a pre-existing (quick-order) invoice must not be
  // re-added here. Drugs are exempt from this check: prescriptions are only ever
  // billed once, right here, and can't have been added earlier by a quick order.
  const existingServiceIds = new Set((existing?.lines || []).map((l) => l.serviceId).filter(Boolean));

  const lines: {
    serviceId?: string;
    drugItemId?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }[] = [];

  // ── Consultation fee ───────────────────────────────────────────────────────
  // Entirely skipped for ANC billing encounters (isAncVisit) — this fallback exists
  // for ordinary walk-in encounters and has no concept of ANC billing plans/fees, so
  // it would otherwise silently charge a random "new patient consultation" fee on
  // every ANC visit (booking/follow-up/postnatal) in place of the intended ANC fee,
  // since those encounters never set consultationType by design (see ANC Fee below).
  let consultService = null;
  if (!encounter.isAncVisit) {
    if (encounter.consultationType) {
      // 1. Try by ID
      consultService = await prisma.service.findFirst({
        where: { id: encounter.consultationType, category: "CONSULTATION" }
      });
      // 2. Try by code
      if (!consultService) {
        consultService = await prisma.service.findFirst({
          where: { code: encounter.consultationType, category: "CONSULTATION" }
        });
      }
      // 3. Try by exact name or name contains (backwards compatibility)
      if (!consultService) {
        consultService = await prisma.service.findFirst({
          where: { name: { contains: encounter.consultationType, mode: "insensitive" }, category: "CONSULTATION" }
        });
      }
    }

    // Fallback to default check if not found
    if (!consultService && encounter.type !== "DIRECT_LAB") {
      const consultCode =
        encounter.type === "EMERGENCY"
          ? "CONS-EMR"
          : encounter.consultationType?.toLowerCase().includes("follow")
          ? "CONS-FUP"
          : "CONS-NEW";
      consultService = await prisma.service.findUnique({ where: { code: consultCode } });
    }

    if (consultService && !existingServiceIds.has(consultService.id)) {
      const isRecentlyCharged = await hasBeenChargedConsultationRecently(encounter.patientId);
      if (!isRecentlyCharged) {
        lines.push({
          serviceId: consultService.id,
          description: consultService.name,
          quantity: 1,
          unitPrice: Number(consultService.price),
          totalPrice: Number(consultService.price),
        });
      }
    }
  }

  // ── Investigations ─────────────────────────────────────────────────────────
  // Skipped entirely when ancBundleCovered — this encounter's investigations were
  // already pre-paid as part of an ANC All-Inclusive package fee (see the ANC Fee
  // block below). The Investigation rows themselves still exist so lab still sees them.
  if (!encounter.ancBundleCovered) {
    for (const inv of encounter.investigations) {
      if (existingServiceIds.has(inv.service.id)) continue;
      lines.push({
        serviceId: inv.service.id,
        description: inv.service.name,
        quantity: 1,
        unitPrice: Number(inv.service.price),
        totalPrice: Number(inv.service.price),
      });
    }
  }

  // ── Procedures ─────────────────────────────────────────────────────────────
  if (encounter.procedures) {
    const selectedProcedures = encounter.procedures as Array<{ serviceId: string }>;
    for (const proc of selectedProcedures) {
      if (proc?.serviceId && !existingServiceIds.has(proc.serviceId)) {
        const svc = await prisma.service.findUnique({ where: { id: proc.serviceId } });
        if (svc) {
          lines.push({
            serviceId: svc.id,
            description: svc.name,
            quantity: 1,
            unitPrice: Number(svc.price),
            totalPrice: Number(svc.price),
          });
        }
      }
    }
  }

  // ── ANC Fee (Booking / Package / Follow-up / Postnatal) ────────────────────
  // Deliberately isolated from the Consultation-fee block above: no relation to
  // hasBeenChargedConsultationRecently's 72h dedupe — an ANC visit fee must always
  // be charged for its own encounter regardless of any unrelated recent OPD
  // consultation, and vice versa. encounter.ancServiceId is null (no line added)
  // for a fee-waived All-Inclusive follow-up visit — see resolveAncBilling.
  if (encounter.ancServiceId && !existingServiceIds.has(encounter.ancServiceId)) {
    const ancService = await prisma.service.findUnique({ where: { id: encounter.ancServiceId } });
    if (ancService) {
      lines.push({
        serviceId: ancService.id,
        description: ancService.name,
        quantity: 1,
        unitPrice: Number(ancService.price),
        totalPrice: Number(ancService.price),
      });
    }
  }

  // ── Admission (Ward name) ──────────────────────────────────────────────────
  const admission = await prisma.admission.findFirst({
    where: { encounterId, status: "PENDING_PAYMENT" },
    include: { ward: { include: { service: true } } }
  });
  if (admission && admission.ward) {
    let wardService = admission.ward.service;
    if (!wardService && admission.ward.serviceId) {
      wardService = await prisma.service.findUnique({ where: { id: admission.ward.serviceId } });
    }
    if (!wardService) {
      wardService = await prisma.service.findFirst({
        where: { name: { contains: admission.ward.name, mode: "insensitive" }, category: "WARD" }
      });
    }
    if (wardService && !existingServiceIds.has(wardService.id)) {
      lines.push({
        serviceId: wardService.id,
        description: `Admission Fee - ${admission.ward.name}`,
        quantity: 1,
        unitPrice: Number(wardService.price),
        totalPrice: Number(wardService.price)
      });
    }
  }

  // ── Drugs (from prescription lines) ───────────────────────────────────────
  // line.quantity is the atomic (tablet-level) count a doctor's dose/frequency/
  // duration works out to — it comes from calculatePrescriptionQuantity() on the
  // frontend and must not be re-derived here (that would double-apply the strength
  // conversion). But DrugItem.sellingPrice/ShopStock/StoreStock/Dispense are all
  // denominated in whole dispensing-unit containers (baseUnit, e.g. a 10-tablet
  // pack) — a pharmacist can't sell or hand over a fractional pack. Billing has to
  // convert the atomic quantity up to the number of packs that covers it before
  // pricing, not price the atomic quantity directly.
  // Skipped entirely when ancBundleCovered — see the Investigations block above
  // for the same rationale. Prescription rows still exist so pharmacy still sees them.
  if (!encounter.ancBundleCovered) {
    for (const prescription of encounter.prescriptions) {
      for (const line of prescription.lines) {
        let unitPrice = 0;
        let packsNeeded = line.quantity;
        if (line.drugItemId) {
          const drug = await prisma.drugItem.findUnique({ where: { id: line.drugItemId } });
          if (drug) {
            packsNeeded = getPacksNeeded(line.quantity, drug.conversionFactor);
            if (drug.sellingPrice) {
              unitPrice = Number(drug.sellingPrice);
            }
          }
        }
        lines.push({
          drugItemId: line.drugItemId ?? undefined,
          description: `${line.drugName} ${line.dose} (${line.frequency} for ${line.duration}) x${line.quantity}`,
          quantity: packsNeeded,
          unitPrice: unitPrice,
          totalPrice: unitPrice * packsNeeded,
        });
      }
    }
  }

  const addedTotal = lines.reduce((sum, l) => sum + l.totalPrice, 0);

  const activeAdmission = await prisma.admission.findFirst({
    where: { patientId: encounter.patientId, status: "ACTIVE" }
  });
  const isAdmitted = encounter.type === "INPATIENT" || encounter.admissionId || !!activeAdmission;

  // FAMILY_DEFERRED: the family settles a running balance later, so clinical
  // service must never be blocked on payment — auto-clear the invoice and charge
  // the family's pooled account (see chargeDeferredAccount) instead of the patient.
  // CORPORATE_DEFERRED keeps its existing HMO-desk-cleared review flow and is
  // intentionally excluded from auto-clear (it still pools onto the org's balance).
  //
  // Billed under the invoice's own payment type when appending to one a quick order
  // already opened (so one invoice never mixes cashier-collected and family-charged
  // lines), otherwise under the family-resolved type — see getBillingPaymentType.
  const billingPatient = existing
    ? { ...encounter.patient, paymentType: existing.paymentType }
    : await withBillingPaymentType(encounter.patient);
  const isFamilyDeferred = billingPatient.paymentType === "FAMILY_DEFERRED";
  const isDeferredType = isFamilyDeferred || billingPatient.paymentType === "CORPORATE_DEFERRED";

  // Broadcast to appropriate roles based on payment type — INSURANCE and
  // CORPORATE_DEFERRED are both cleared at the HMO desk (Receptionist), not the Cashier.
  const targetRoles = (billingPatient.paymentType === "INSURANCE" || billingPatient.paymentType === "CORPORATE_DEFERRED")
    ? [UserRole.RECEPTIONIST, UserRole.ACCOUNTANT]
    : [UserRole.CASHIER, UserRole.ACCOUNTANT];

  let invoiceId: string;
  let invoiceNoForBroadcast: string;
  let totalAmount: number;
  let familyAccountAutoCleared = false;

  if (existing) {
    // Completing an invoice a quick-ordered investigation already opened early —
    // append whatever's new (consultation fee, any further investigations,
    // procedures, admission fee, all prescriptions) instead of creating a second one.
    if (lines.length > 0) {
      await prisma.invoiceLine.createMany({ data: lines.map((l) => ({ invoiceId: existing.id, ...l })) });
    }
    const newTotal = Number(existing.totalAmount) + addedTotal;
    const newNet = Math.max(0, newTotal - Number(existing.discount));
    const newBalance = Math.max(0, newNet - Number(existing.paidAmount));
    const isNowFullyPaid = newBalance <= 0;
    const newStatus = statusAfterCharge(newBalance, Number(existing.paidAmount), existing.status);
    await prisma.invoice.update({
      where: { id: existing.id },
      data: {
        totalAmount: newTotal,
        netAmount: newNet,
        balanceDue: newBalance,
        status: newStatus,
        fullyGenerated: true,
        isClearedForInpatient: existing.isClearedForInpatient || !!isAdmitted || isFamilyDeferred,
        // Monotonic: once a quick-order invoice has been cleared, appending charges
        // at submit (consultation fee, more investigations, drugs) must not re-hide
        // investigations/prescriptions already visible and possibly in progress in
        // another department's queue (see the identical rule in investigationsController's
        // quick-order append branch). The new balance still shows and still pages
        // cashier/accountant via the INVOICE_GENERATED notification below.
        isClearedToQueue: existing.isClearedToQueue || isNowFullyPaid || isFamilyDeferred,
        // Surfaces to the cashier that this already-cleared invoice has fresh,
        // uncollected balance — see the field comment on Invoice.hasUnclearedAddition.
        // Never true for family-deferred: there's no cashier collection step to flag.
        hasUnclearedAddition: existing.isClearedToQueue && !isNowFullyPaid && !isFamilyDeferred,
      },
    });
    if (existing.paymentType === "INSURANCE") {
      await recalculateInsuranceInvoice(existing.id);
    }
    if (isDeferredType) {
      await chargeDeferredAccount(billingPatient, addedTotal, {
        invoiceId: existing.id,
        processedById: encounter.doctorId,
        notes: `Invoice ${existing.invoiceNo}`,
      });
    }
    familyAccountAutoCleared = await autoDeductFamilyAccountBalance(billingPatient, addedTotal, {
      invoiceId: existing.id,
      processedById: encounter.doctorId,
      notes: `Invoice ${existing.invoiceNo}`,
    });
    invoiceId = existing.id;
    invoiceNoForBroadcast = existing.invoiceNo;
    totalAmount = newTotal;
  } else if (addedTotal === 0 && !(await encounterHasOrders(encounter, !!isAdmitted))) {
    // ₦0 and nothing ordered (e.g. a free review/follow-up consultation within 72h of
    // a paid one): there is nothing to collect and nothing for lab/pharmacy/theatre to
    // be released for, so no invoice is created at all. The visit then moves straight
    // on (encountersController sees no unpaid invoice), and nothing lands in the
    // cashier's queue.
    await releaseFreeEncounter(encounterId);
    return;
  } else {
    // ₦0 but with orders (ANC-bundled tests, an unpriced drug, a free procedure...):
    // a record is still needed, because lab/pharmacy/theatre only release orders whose
    // encounter has a cleared invoice. It's created already PAID and cleared, so it
    // never shows in the cashier's queue. If a real charge is added later, the append
    // paths reopen it (see statusAfterCharge).
    const isFree = addedTotal === 0;
    const invoiceNo = await generateInvoiceNumber();
    const invoice = await prisma.invoice.create({
      data: {
        invoiceNo,
        patientId: encounter.patientId,
        encounterId,
        paymentType: billingPatient.paymentType,
        totalAmount: addedTotal,
        netAmount: addedTotal,
        balanceDue: addedTotal,
        status: isFree ? "PAID" : "ISSUED",
        issuedAt: new Date(),
        ...(isFree ? { paidAt: new Date() } : {}),
        isClearedForInpatient: !!isAdmitted || isFamilyDeferred,
        isClearedToQueue: isFree || isFamilyDeferred,
        fullyGenerated: true,
        lines: {
          create: lines,
        },
      },
    });
    if (isDeferredType) {
      await chargeDeferredAccount(billingPatient, addedTotal, {
        invoiceId: invoice.id,
        processedById: encounter.doctorId,
        notes: `Invoice ${invoice.invoiceNo}`,
      });
    }
    familyAccountAutoCleared = await autoDeductFamilyAccountBalance(billingPatient, addedTotal, {
      invoiceId: invoice.id,
      processedById: encounter.doctorId,
      notes: `Invoice ${invoice.invoiceNo}`,
    });
    invoiceId = invoice.id;
    invoiceNoForBroadcast = invoice.invoiceNo;
    totalAmount = addedTotal;
  }

  // Nothing to collect on a ₦0 invoice — don't page the cashier/accountant for it.
  if (totalAmount > 0) await notifyRoles(
    targetRoles,
    NotificationType.INVOICE_GENERATED,
    "New Invoice Generated",
    `Invoice ${invoiceNoForBroadcast} generated for ${encounter.patient.firstName} ${encounter.patient.lastName}`,
    {
      invoiceId,
      invoiceNo: invoiceNoForBroadcast,
      patientName: `${encounter.patient.firstName} ${encounter.patient.lastName}`,
      amount: totalAmount,
    }
  );

  // If totalAmount is 0 (free encounter), this is a family-deferred patient
  // (auto-cleared regardless of amount), or a family-account patient whose
  // balance just fully covered this charge, instantly update admission.
  if (totalAmount === 0 || isFamilyDeferred || familyAccountAutoCleared) {
    await releaseFreeEncounter(encounterId);
    // A direct-lab visit is parked at WAITING_PAYMENT when created; with nothing to
    // pay, move it on now. A no-op for any visit not waiting on payment.
    if (totalAmount === 0) await advanceVisitAfterPayment(invoiceId);
  }
}

/**
 * Whether a ₦0 encounter still needs an invoice record: anything a department only
 * releases once the encounter's invoice is cleared (tests, prescriptions,
 * procedures), or an admission (ward charges are appended to this invoice later).
 */
async function encounterHasOrders(
  encounter: { id: string; investigations: unknown[]; prescriptions: { lines: unknown[] }[]; procedures: unknown },
  isAdmitted: boolean
): Promise<boolean> {
  if (isAdmitted) return true;
  if (encounter.investigations.length > 0) return true;
  if (encounter.prescriptions.some((p) => p.lines.length > 0)) return true;
  if (Array.isArray(encounter.procedures) && encounter.procedures.length > 0) return true;
  const admission = await prisma.admission.findFirst({ where: { encounterId: encounter.id }, select: { id: true } });
  return !!admission;
}

/**
 * Releases a fully-covered encounter: moves a pending admission on to bed
 * assignment and tells departments their orders are cleared.
 */
async function releaseFreeEncounter(encounterId: string): Promise<void> {
  const admission = await prisma.admission.findFirst({
    where: { encounterId, status: "PENDING_PAYMENT" },
    include: { patient: true }
  });
  if (admission) {
    await prisma.admission.update({
      where: { id: admission.id },
      data: { status: "PENDING_BED_ASSIGNMENT" }
    });
    await notifyRoles(
      [UserRole.NURSE],
      NotificationType.GENERAL,
      "New Admission Ready",
      `Patient ${admission.patient.firstName} ${admission.patient.lastName} has a cleared admission fee and needs a bed assignment.`,
      { admissionId: admission.id }
    );
  }
  await broadcastClearedServicesForEncounter(encounterId);
}

/**
 * Broadcasts WebSocket notifications for prescriptions and investigations
 * ONLY when an invoice is fully cleared.
 */
export async function broadcastClearedServicesForEncounter(encounterId: string, forceClearInvoice: boolean = true): Promise<void> {
  const enc = await prisma.encounter.findUnique({
    where: { id: encounterId },
    include: {
      patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
      prescriptions: { include: { lines: true } },
      investigations: { include: { service: { select: { category: true } } } },
      invoice: true
    }
  });
  if (!enc) return;

  if (enc.invoice && forceClearInvoice) {
    await prisma.invoice.update({
      where: { id: enc.invoice.id },
      data: { isClearedToQueue: true, hasUnclearedAddition: false }
    });
  }

  for (const prescription of enc.prescriptions) {
    if (prescription.lines.length > 0) {
      await notifyRoles(
        [UserRole.PHARMACIST],
        NotificationType.PRESCRIPTION_READY,
        "Prescription Ready to Dispense",
        `${prescription.lines.length} drug${prescription.lines.length === 1 ? "" : "s"} for ${enc.patient.firstName} ${enc.patient.lastName}`,
        {
          prescriptionId: prescription.id,
          patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
          hospitalNumber: enc.patient.hospitalNumber,
          drugCount: prescription.lines.length,
        }
      );
    }
  }

  if (enc.investigations.length > 0) {
    const clearedTargetRoles = rolesForInvestigationCategories(enc.investigations.map((i) => i.service.category));
    if (clearedTargetRoles.length > 0) {
      await notifyRoles(
        clearedTargetRoles,
        NotificationType.INVESTIGATION_ORDERED,
        "New Investigation Order",
        `${enc.investigations.length} test${enc.investigations.length === 1 ? "" : "s"} for ${enc.patient.firstName} ${enc.patient.lastName}`,
        {
          investigations: enc.investigations,
          patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
          hospitalNumber: enc.patient.hospitalNumber,
          count: enc.investigations.length,
        }
      );
    }
  }

  // A theater booking sitting in SCHEDULED is waiting on exactly the same
  // payment/HMO clearance this function just confirmed — mirror the manual
  // PATCH /cases/:id/clear transition here so paying (or an HMO authorizing)
  // the surgical charge opens the WHO checklist without a nurse having to
  // separately click "Clear for Theater" afterward.
  const clearableCases = await prisma.theaterCase.findMany({
    where: { encounterId, status: "SCHEDULED" },
    include: { patient: { select: { firstName: true, lastName: true } } },
  });
  for (const tc of clearableCases) {
    await prisma.theaterCase.update({ where: { id: tc.id }, data: { status: "READY" } });
    await notifyRoles(
      [UserRole.NURSE, UserRole.DOCTOR],
      NotificationType.THEATER_UPDATE,
      "Theater Case Cleared",
      `${tc.patient.firstName} ${tc.patient.lastName} is cleared and ready for theater.`,
      { action: "CASE_UPDATED", caseId: tc.id, status: "READY" }
    );
  }
}

/**
 * Recalculates the totals, balance due, and status of an insurance invoice
 * based on the authorization status of its lines.
 */
export async function recalculateInsuranceInvoice(invoiceId: string): Promise<void> {
  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: {
      lines: {
        include: {
          hmoAuthorization: true
        }
      },
      payments: true
    }
  });

  if (invoice.paymentType !== "INSURANCE") {
    return;
  }

  // Calculate totals
  const totalAmount = Number(invoice.totalAmount);
  const discount = Number(invoice.discount);
  const netAmount = Math.max(0, totalAmount - discount);

  // Denied or unrequested lines must be paid out of pocket.
  // Lines that have NO authorization requested (hmoAuthorization is null) are considered out-of-pocket (denied coverage).
  const deniedTotal = invoice.lines
    .filter(l => !l.hmoAuthorization || l.hmoAuthorization.status === "DENIED")
    .reduce((sum, l) => sum + Number(l.totalPrice), 0);

  // Authorized lines (HMO status is AUTHORIZED) are covered by the HMO.
  const authorizedTotal = invoice.lines
    .filter(l => l.hmoAuthorization?.status === "AUTHORIZED")
    .reduce((sum, l) => sum + Number(l.totalPrice), 0);

  // Check if there are any lines awaiting decision
  const hasPending = invoice.lines.some(
    l => l.hmoAuthorization && (l.hmoAuthorization.status === "PENDING" || l.hmoAuthorization.status === "REVIEW_REQUIRED")
  );

  // Payments made by patient out of pocket
  const patientPaid = invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0);

  // Balance Due = Invoice Subtotal - Covered by HMO - Amount Paid - Discount
  // If there are pending lines, they are NOT "Covered by HMO" yet, so this formula implies they temporarily increase the balance due until approved.
  const balanceDue = Math.max(0, totalAmount - authorizedTotal - patientPaid - discount);

  // Status determination
  let status: "DRAFT" | "ISSUED" | "PARTIAL" | "PAID" | "WAIVED" = "ISSUED";
  if (invoice.status === "WAIVED") {
    status = "WAIVED";
  } else if (balanceDue <= 0 && !hasPending) {
    status = "PAID";
  } else if (patientPaid > 0 || authorizedTotal > 0) {
    status = "PARTIAL";
  } else {
    status = "ISSUED";
  }

  // Check if this payment/authorization completes an Admission fee
  const admissionLine = invoice.lines.find(l => l.description.startsWith("Admission Fee"));
  const isAdmissionAuthorized = admissionLine && admissionLine.hmoAuthorization?.status === "AUTHORIZED";
  const clearsForInpatient = (balanceDue <= 0 && !hasPending) || isAdmissionAuthorized;

  await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      netAmount,
      paidAmount: patientPaid,
      balanceDue,
      status,
      paidAt: (status === "PAID") ? new Date() : null,
      // Mirrors the admission-advancement check right below — without this, other
      // code that gates on isClearedForInpatient directly (pharmacy/theater clearance
      // checks) can still see this invoice as uncleared even after the admission
      // itself moves past PENDING_PAYMENT.
      isClearedForInpatient: clearsForInpatient ? true : invoice.isClearedForInpatient,
    }
  });

  if (clearsForInpatient && invoice.encounterId) {
    const admission = await prisma.admission.findFirst({
      where: { encounterId: invoice.encounterId, status: "PENDING_PAYMENT" },
      include: { patient: true }
    });
    if (admission) {
      await prisma.admission.update({
        where: { id: admission.id },
        data: { status: "PENDING_BED_ASSIGNMENT" }
      });
      // Notify nurses
      await notifyRoles(
        [UserRole.NURSE],
        NotificationType.GENERAL,
        "New Admission Ready",
        `Patient ${admission.patient.firstName} ${admission.patient.lastName} has paid or authorized the admission fee and needs a bed assignment.`,
        { admissionId: admission.id }
      );
    }
  }

  // If the invoice is now fully cleared by HMO, broadcast and mark as fully cleared
  if (balanceDue <= 0 && !hasPending && invoice.encounterId && invoice.status === "PAID") {
    await broadcastClearedServicesForEncounter(invoice.encounterId);
  } else if (authorizedTotal > 0 && invoice.encounterId) {
    // If not fully cleared, but SOME items are authorized, poke the frontend to refetch.
    // The GET endpoints will handle the line-level filtering.
    const enc = await prisma.encounter.findUnique({
      where: { id: invoice.encounterId },
      include: {
        patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
        prescriptions: { include: { lines: true } },
        investigations: { include: { service: { select: { category: true } } } }
      }
    });
    if (enc) {
      for (const prescription of enc.prescriptions) {
        if (prescription.lines.length > 0) {
          await notifyRoles(
            [UserRole.PHARMACIST],
            NotificationType.PRESCRIPTION_READY,
            "Prescription Ready to Dispense",
            `${prescription.lines.length} drug${prescription.lines.length === 1 ? "" : "s"} for ${enc.patient.firstName} ${enc.patient.lastName}`,
            {
              prescriptionId: prescription.id,
              patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
              hospitalNumber: enc.patient.hospitalNumber,
              drugCount: prescription.lines.length,
            }
          );
        }
      }
      if (enc.investigations.length > 0) {
        const partialClearTargetRoles = rolesForInvestigationCategories(enc.investigations.map((i) => i.service.category));
        if (partialClearTargetRoles.length > 0) {
          await notifyRoles(
            partialClearTargetRoles,
            NotificationType.INVESTIGATION_ORDERED,
            "New Investigation Order",
            `${enc.investigations.length} test${enc.investigations.length === 1 ? "" : "s"} for ${enc.patient.firstName} ${enc.patient.lastName}`,
            {
              investigations: enc.investigations,
              patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
              hospitalNumber: enc.patient.hospitalNumber,
              count: enc.investigations.length,
            }
          );
        }
      }
    }
  }
}


// ─────────────────────────────────────────────────────────────────────────────
// Overpayment guards
// ─────────────────────────────────────────────────────────────────────────────

const round2 = (n: number) => Math.round(n * 100) / 100;
const naira = (n: number) => `₦${n.toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

/**
 * Refuses a cashier payment (any method) larger than what the invoice still owes.
 * Extra money must not land on an invoice — it can't be spent from there and the
 * patient silently loses it (an audit found many such cases, incl. payments typed
 * onto empty ₦0 invoices). If the patient is paying in advance, the cashier records
 * only the amount owed and puts the rest in the patient's wallet / family account.
 * Insurance invoices are left to their own recalculation rules. Returns the error
 * message to show, or null when the amount is fine.
 */
export async function overpaymentError(invoiceId: string, amount: number): Promise<string | null> {
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { patient: { select: { paymentType: true, familyProfileId: true } } },
  });
  if (!inv || inv.paymentType === "INSURANCE") return null;
  return overpaymentMessageFor(inv, amount);
}

/** The same rule as overpaymentError, from figures the caller already holds (e.g. a locked row). */
export function overpaymentMessageFor(
  inv: { paidAmount: unknown; balanceDue: unknown; netAmount: unknown; totalAmount: unknown; discount: unknown; patient: { paymentType: string | null; familyProfileId: string | null } },
  amount: number,
): string | null {
  const paid = Number(inv.paidAmount);
  // Lenient: the largest of the stored balance and the two ways of recomputing it,
  // so a stale stored figure can never block a genuine payment.
  const owed = round2(Math.max(0, Number(inv.balanceDue), Number(inv.netAmount) - paid, Number(inv.totalAmount) - Number(inv.discount) - paid));
  if (amount <= owed + 0.005) return null;
  const extra =
    inv.patient.paymentType === "OUT_OF_POCKET"
      ? `If the patient is paying in advance, put the extra in their wallet with "Deposit to wallet" (Patient Wallets).`
      : inv.patient.familyProfileId
        ? `If the patient is paying in advance, deposit the extra into their family account.`
        : `Record only the amount owed.`;
  return owed <= 0
    ? `Nothing is owed on this invoice, so no payment can be recorded on it. ${extra}`
    : `Amount is more than the balance due on this invoice (${naira(owed)}). Record at most ${naira(owed)}. ${extra}`;
}

/**
 * Call after a discount or waiver lowers an invoice's net amount, with the net amount
 * before and after. Whatever is no longer owed goes back where it belongs instead of
 * being left as an overpayment on the invoice:
 * - FAMILY_DEFERRED / CORPORATE_DEFERRED: the reduction is credited back to the
 *   family's / organization's pooled account (it was charged there in full);
 * - otherwise (out-of-pocket, family account, ...): anything already paid above the
 *   new net amount is credited to the patient's wallet — or to the family account for
 *   a FAMILY_ACCOUNT invoice — and the invoice's paid amount is brought down to match.
 * Insurance invoices are untouched. Returns the amount credited (0 if none).
 */
export async function returnInvoiceReduction(
  invoiceId: string,
  oldNet: number,
  newNet: number,
  opts: { processedById: string | null; reason: string }
): Promise<number> {
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { patient: true } });
  if (inv.paymentType === "INSURANCE") return 0;
  const paid = Number(inv.paidAmount);
  const notes = `${opts.reason} on invoice ${inv.invoiceNo}`;

  if (inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "CORPORATE_DEFERRED") {
    const reduction = round2(Math.max(0, oldNet - newNet));
    if (reduction > 0) {
      await creditDeferredAccount({ ...inv.patient, paymentType: inv.paymentType }, reduction, { invoiceId, processedById: opts.processedById, notes });
    }
    if (paid > newNet) await prisma.invoice.update({ where: { id: invoiceId }, data: { paidAmount: newNet } });
    return reduction;
  }

  const excess = round2(paid - newNet);
  if (excess <= 0) return 0;
  const toFamily = inv.paymentType === "FAMILY_ACCOUNT" && !!inv.patient.familyProfileId;
  await prisma.$transaction(async (tx) => {
    await tx.invoice.update({ where: { id: invoiceId }, data: { paidAmount: newNet } });
    if (toFamily) {
      await tx.familyProfile.update({ where: { id: inv.patient.familyProfileId! }, data: { accountBalance: { increment: excess } } });
      await tx.familyTransaction.create({
        data: { familyProfileId: inv.patient.familyProfileId!, amount: excess, type: "DEPOSIT", reference: invoiceId, notes, processedById: opts.processedById },
      });
    } else {
      await tx.patient.update({ where: { id: inv.patientId }, data: { walletBalance: { increment: excess } } });
      await tx.patientWalletTransaction.create({
        data: { patientId: inv.patientId, amount: excess, type: "DEPOSIT", reference: invoiceId, notes, processedById: opts.processedById },
      });
    }
  });
  return excess;
}
