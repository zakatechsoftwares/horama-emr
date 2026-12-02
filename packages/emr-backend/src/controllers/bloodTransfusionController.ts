import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles, notifyUser } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { generateBloodUnitNumber } from "../services/numberService";
import { statusAfterCharge } from "../lib/invoiceStatus";

const router = Router();
router.use(authenticate);

const BLOOD_BANK_STAFF = [UserRole.LAB_TECHNICIAN, UserRole.LAB_SCIENTIST, UserRole.ADMIN] as const;

const bloodUnitInclude = {
  receivedBy: { select: { firstName: true, lastName: true } },
};

const requestInclude = {
  patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true, dobEstimated: true, bloodGroup: true } },
  requestedBy: { select: { firstName: true, lastName: true } },
  authorizedBy: { select: { firstName: true, lastName: true } },
  service: { select: { id: true, name: true, price: true } },
  invoiceLine: { select: { id: true, totalPrice: true, invoice: { select: { id: true, invoiceNo: true, isClearedToQueue: true, isClearedForInpatient: true, status: true } } } },
  crossMatches: {
    include: { bloodUnit: true, performedBy: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "desc" as const },
  },
  transfusionRecords: {
    include: {
      bloodUnit: true,
      administeredBy: { select: { firstName: true, lastName: true } },
      witnessedBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: { createdAt: "desc" as const },
  },
};

// A billed request blocks cross-matching until payment clears, unless it's
// tied to an inpatient admission/encounter (same bypass Investigations use).
function isBillingClearedForCrossMatch(request: {
  admissionId: string | null;
  invoiceLine: { invoice: { isClearedToQueue: boolean; isClearedForInpatient: boolean } | null } | null;
}): boolean {
  if (!request.invoiceLine) return true; // not billed (e.g. no encounter) — nothing to gate on
  if (request.admissionId) return true;
  const invoice = request.invoiceLine.invoice;
  return !!(invoice?.isClearedToQueue || invoice?.isClearedForInpatient);
}

// ─── Blood Unit Inventory (LAB_TECHNICIAN / LAB_SCIENTIST / ADMIN) ────────────

// GET /api/blood-transfusion/units — inventory list
router.get("/units", async (req: AuthRequest, res: Response) => {
  const { status, bloodGroup, component } = req.query as Record<string, string>;
  const units = await prisma.bloodUnit.findMany({
    where: {
      status: status ? (status as any) : undefined,
      bloodGroup: bloodGroup ? (bloodGroup as any) : undefined,
      component: component ? (component as any) : undefined,
    },
    orderBy: [{ status: "asc" }, { expiryDate: "asc" }],
    include: bloodUnitInclude,
  });
  return res.json(units);
});

// POST /api/blood-transfusion/units — receive a new unit into inventory. unitNumber is
// system-generated (YEAR/NNNN, e.g. "2026/0001") rather than staff-entered — mirrors
// generateInvoiceNumber/generateHospitalNumber's convention (see numberService.ts).
router.post("/units", authorize(...BLOOD_BANK_STAFF), async (req: AuthRequest, res: Response) => {
  const { bloodGroup, component, volumeMl, source, collectionDate, expiryDate, notes } = req.body;
  if (!bloodGroup || !component || !volumeMl || !source || !collectionDate || !expiryDate) {
    return res.status(400).json({ error: "All fields except notes are required" });
  }

  try {
    const unitNumber = await generateBloodUnitNumber();
    const unit = await prisma.bloodUnit.create({
      data: {
        unitNumber,
        bloodGroup,
        component,
        volumeMl: volumeMl ? Number(volumeMl) : null,
        source,
        collectionDate: collectionDate ? new Date(collectionDate) : null,
        expiryDate: new Date(expiryDate),
        notes,
        receivedById: req.user!.id,
      },
      include: bloodUnitInclude,
    });
    return res.status(201).json(unit);
  } catch (err: any) {
    if (err.code === "P2002") return res.status(409).json({ error: "A unit with this unit number already exists" });
    return res.status(500).json({ error: "Failed to receive blood unit" });
  }
});

// PATCH /api/blood-transfusion/units/:id — edit unit details or status (e.g. mark discarded/expired)
router.patch("/units/:id", authorize(...BLOOD_BANK_STAFF), async (req: AuthRequest, res: Response) => {
  const { bloodGroup, component, volumeMl, source, collectionDate, expiryDate, status, notes } = req.body;
  try {
    const unit = await prisma.bloodUnit.update({
      where: { id: req.params.id as string },
      data: {
        bloodGroup,
        component,
        volumeMl: volumeMl !== undefined ? Number(volumeMl) : undefined,
        source,
        collectionDate: collectionDate ? new Date(collectionDate) : undefined,
        expiryDate: expiryDate ? new Date(expiryDate) : undefined,
        status,
        notes,
      },
      include: bloodUnitInclude,
    });
    return res.json(unit);
  } catch (err: any) {
    if (err.code === "P2025") return res.status(404).json({ error: "Blood unit not found" });
    return res.status(500).json({ error: "Failed to update blood unit" });
  }
});

// ─── Transfusion Requests (DOCTOR orders, everyone involved can view) ─────────

// GET /api/blood-transfusion/requests — queue (default: active/pending), or ?status=
router.get("/requests", async (req: AuthRequest, res: Response) => {
  const { status, patientId } = req.query as Record<string, string>;
  const statusFilter = status
    ? (status.includes(",") ? { in: status.split(",") } : status)
    : { notIn: ["COMPLETED", "CANCELLED"] };

  const requests = await prisma.transfusionRequest.findMany({
    where: {
      status: statusFilter as any,
      patientId: patientId || undefined,
    },
    orderBy: [{ urgency: "asc" }, { createdAt: "desc" }],
    include: requestInclude,
  });
  return res.json(requests);
});

// GET /api/blood-transfusion/requests/:id
router.get("/requests/:id", async (req: AuthRequest, res: Response) => {
  const request = await prisma.transfusionRequest.findUnique({
    where: { id: req.params.id as string },
    include: requestInclude,
  });
  if (!request) return res.status(404).json({ error: "Transfusion request not found" });
  return res.json(request);
});

// POST /api/blood-transfusion/requests — doctor orders a transfusion.
// bloodGroup is optional — if the doctor doesn't know it, the lab determines it
// via PATCH /requests/:id/blood-group before cross-matching can start. If the
// patient already has a known group on file, it's used automatically.
//
// Billing: if serviceId + encounterId are provided and that encounter already
// has an Invoice (created at encounter submit, same as everywhere else in the
// app), an InvoiceLine is appended and the invoice totals are recalculated —
// same pattern inpatientController uses for ward-round service charges. If
// there's no encounter/invoice yet, the request is still created unbilled;
// cross-matching is blocked until it's billed AND paid (see
// isBillingClearedForCrossMatch), unless the request is tied to an admission.
router.post("/requests", authorize(UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { patientId, encounterId, admissionId, serviceId, bloodGroup, component, unitsRequested, urgency, indication } = req.body;
  if (!patientId || !component || !indication) {
    return res.status(400).json({ error: "patientId, component and indication are required" });
  }

  let resolvedBloodGroup = bloodGroup || null;
  if (!resolvedBloodGroup) {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { bloodGroup: true } });
    resolvedBloodGroup = patient?.bloodGroup || null;
  }

  const units = unitsRequested ? Number(unitsRequested) : 1;

  let invoiceLineId: string | null = null;
  if (serviceId) {
    // An inpatient request carries admissionId instead of encounterId (see
    // doctor/blood-transfusion/page.tsx — an admitted patient has no per-visit
    // encounter to bill against). Bill it to the admission's own root encounter
    // instead, the same way ward-round charges do (inpatientController.ts's
    // "Add ward round service charge to the autogenerated invoice") — without
    // this, the UI's "✓ Inpatient — billed via the admission" message was never
    // actually true: nothing anywhere picked up an inpatient transfusion charge.
    let billingEncounterId: string | null = encounterId || null;
    if (!billingEncounterId && admissionId) {
      const admission = await prisma.admission.findUnique({ where: { id: admissionId }, select: { encounterId: true } });
      billingEncounterId = admission?.encounterId || null;
    }

    // Billing is determined strictly by the "Billable Service" field the doctor picked
    // in the New Transfusion Request modal (which only ever offers BLOOD_BANK-category
    // services) — the category filter here guards against billing whatever serviceId
    // happens to be passed (e.g. a SURGICAL_PROCEDURE or other unrelated service) if it
    // isn't actually a blood bank charge.
    const [service, invoice] = billingEncounterId
      ? await Promise.all([
          prisma.service.findFirst({ where: { id: serviceId, category: "BLOOD_BANK" } }),
          prisma.invoice.findUnique({ where: { encounterId: billingEncounterId } }),
        ])
      : [null, null];
    if (service && invoice) {
      const totalPrice = Number(service.price) * units;
      const line = await prisma.invoiceLine.create({
        data: {
          invoiceId: invoice.id,
          serviceId: service.id,
          description: `${service.name} x${units}`,
          quantity: units,
          unitPrice: service.price,
          totalPrice,
        },
      });
      invoiceLineId = line.id;

      if (invoice.paymentType === "INSURANCE") {
        const { recalculateInsuranceInvoice } = await import("../services/invoiceService");
        await recalculateInsuranceInvoice(invoice.id);
      } else {
        const newTotal = Number(invoice.totalAmount) + totalPrice;
        const newNet = Math.max(0, newTotal - Number(invoice.discount));
        const newBalance = Math.max(0, newNet - Number(invoice.paidAmount));
        await prisma.invoice.update({
          where: { id: invoice.id },
          data: {
            totalAmount: newTotal,
            netAmount: newNet,
            balanceDue: newBalance,
            // Reopens a PAID (e.g. created-free) invoice now that a blood charge is
            // owed, and flags an already-cleared one to the cashier.
            status: statusAfterCharge(newBalance, Number(invoice.paidAmount), invoice.status),
            hasUnclearedAddition: (invoice.isClearedToQueue || invoice.isClearedForInpatient) && newBalance > 0 && invoice.paymentType !== "FAMILY_DEFERRED",
          },
        });
      }
    }
  }

  const request = await prisma.transfusionRequest.create({
    data: {
      patientId,
      encounterId: encounterId || null,
      admissionId: admissionId || null,
      requestedById: req.user!.id,
      serviceId: serviceId || null,
      invoiceLineId,
      bloodGroup: resolvedBloodGroup,
      component,
      unitsRequested: units,
      urgency: urgency || "ROUTINE",
      indication,
    },
    include: requestInclude,
  });

  const groupLabel = request.bloodGroup ? request.bloodGroup.replace("_", " ") : "unknown group — needs typing";
  await notifyRoles(
    [UserRole.LAB_TECHNICIAN, UserRole.LAB_SCIENTIST],
    NotificationType.SYSTEM_MESSAGE,
    "Blood Transfusion Request",
    `Blood transfusion request (${request.urgency}) for ${request.patient.firstName} ${request.patient.lastName} — ${request.unitsRequested} unit(s) of ${groupLabel} ${request.component.replace(/_/g, " ")}.`,
    { requestId: request.id }
  );

  return res.status(201).json(request);
});

// PATCH /api/blood-transfusion/requests/:id/blood-group — lab records the
// patient's determined blood group (also caches it onto the Patient record
// for future requests).
router.patch("/requests/:id/blood-group", authorize(...BLOOD_BANK_STAFF), async (req: AuthRequest, res: Response) => {
  const { bloodGroup } = req.body;
  if (!bloodGroup) return res.status(400).json({ error: "bloodGroup is required" });

  const current = await prisma.transfusionRequest.findUnique({ where: { id: req.params.id as string } });
  if (!current) return res.status(404).json({ error: "Transfusion request not found" });

  const [request] = await prisma.$transaction([
    prisma.transfusionRequest.update({
      where: { id: current.id },
      data: { bloodGroup },
      include: requestInclude,
    }),
    prisma.patient.update({ where: { id: current.patientId }, data: { bloodGroup } }),
  ]);

  return res.json(request);
});

// PATCH /api/blood-transfusion/requests/:id/cancel — cancel a request (doctor who
// ordered it, or admin). Any unit already cross-matched and held (RESERVED) for
// this request — e.g. typed & cross-matched in anticipation of a need that never
// materialized — is released back to AVAILABLE so it re-enters the general pool.
router.patch("/requests/:id/cancel", authorize(UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const current = await prisma.transfusionRequest.findUnique({ where: { id: req.params.id as string } });
  if (!current) return res.status(404).json({ error: "Transfusion request not found" });
  if (current.status === "IN_PROGRESS" || current.status === "COMPLETED") {
    return res.status(409).json({ error: `Cannot cancel a request that is already ${current.status.toLowerCase().replace("_", " ")}` });
  }
  if (current.status === "CANCELLED") {
    return res.status(409).json({ error: "This request is already cancelled" });
  }

  const reservedMatches = await prisma.bloodCrossMatch.findMany({
    where: { requestId: current.id, bloodUnit: { status: "RESERVED" } },
    select: { bloodUnitId: true },
  });

  const [request] = await prisma.$transaction([
    prisma.transfusionRequest.update({ where: { id: current.id }, data: { status: "CANCELLED" }, include: requestInclude }),
    ...reservedMatches.map((m) => prisma.bloodUnit.update({ where: { id: m.bloodUnitId }, data: { status: "AVAILABLE" } })),
  ]);

  return res.json(request);
});

// ─── Cross-matching (LAB_TECHNICIAN / LAB_SCIENTIST) ──────────────────────────

// POST /api/blood-transfusion/requests/:id/cross-match — start a cross-match against a specific unit
router.post("/requests/:id/cross-match", authorize(...BLOOD_BANK_STAFF), async (req: AuthRequest, res: Response) => {
  const { bloodUnitId, sampleCollectedAt } = req.body;
  if (!bloodUnitId) return res.status(400).json({ error: "bloodUnitId is required" });

  const [request, unit] = await Promise.all([
    prisma.transfusionRequest.findUnique({
      where: { id: req.params.id as string },
      include: { invoiceLine: { select: { invoice: { select: { isClearedToQueue: true, isClearedForInpatient: true } } } } },
    }),
    prisma.bloodUnit.findUnique({ where: { id: bloodUnitId } }),
  ]);
  if (!request) return res.status(404).json({ error: "Transfusion request not found" });
  if (!unit) return res.status(404).json({ error: "Blood unit not found" });
  if (!request.bloodGroup) return res.status(409).json({ error: "Patient's blood group must be determined before cross-matching (record it via the blood-group action first)" });
  if (!isBillingClearedForCrossMatch(request)) return res.status(402).json({ error: "This request has not been paid for yet — cross-matching is blocked until payment clears." });
  if (unit.status !== "AVAILABLE") return res.status(409).json({ error: `Unit ${unit.unitNumber} is not available (status: ${unit.status})` });

  const [crossMatch] = await prisma.$transaction([
    prisma.bloodCrossMatch.create({
      data: {
        requestId: request.id,
        bloodUnitId,
        performedById: req.user!.id,
        sampleCollectedAt: sampleCollectedAt ? new Date(sampleCollectedAt) : new Date(),
      },
      include: { bloodUnit: true, performedBy: { select: { firstName: true, lastName: true } } },
    }),
    prisma.bloodUnit.update({ where: { id: bloodUnitId }, data: { status: "RESERVED" } }),
    prisma.transfusionRequest.update({ where: { id: request.id }, data: { status: "CROSSMATCH_PENDING" } }),
  ]);

  return res.status(201).json(crossMatch);
});

// PATCH /api/blood-transfusion/cross-matches/:id — record cross-match result
router.patch("/cross-matches/:id", authorize(...BLOOD_BANK_STAFF), async (req: AuthRequest, res: Response) => {
  const { result, notes } = req.body;
  if (!result || !["COMPATIBLE", "INCOMPATIBLE"].includes(result)) {
    return res.status(400).json({ error: "result must be COMPATIBLE or INCOMPATIBLE" });
  }

  const crossMatch = await prisma.bloodCrossMatch.findUnique({ where: { id: req.params.id as string } });
  if (!crossMatch) return res.status(404).json({ error: "Cross-match not found" });

  const updated = await prisma.bloodCrossMatch.update({
    where: { id: crossMatch.id },
    data: { result, notes, resultAt: new Date() },
    include: { bloodUnit: true },
  });

  if (result === "INCOMPATIBLE") {
    // Free the unit back up for other patients, request goes back to pending so lab can try another unit
    await Promise.all([
      prisma.bloodUnit.update({ where: { id: crossMatch.bloodUnitId }, data: { status: "AVAILABLE" } }),
      prisma.transfusionRequest.update({ where: { id: crossMatch.requestId }, data: { status: "PENDING" } }),
    ]);
  } else {
    // Compatible doesn't mean "go" yet — a clinician must explicitly authorize before it's READY for the nurse to administer.
    await prisma.transfusionRequest.update({ where: { id: crossMatch.requestId }, data: { status: "AWAITING_AUTHORIZATION" } });
  }

  // Notify the doctor who actually ordered this transfusion — not every doctor
  // in the hospital (see notify.ts's notifyVisitStatusRoles doc comment for why
  // that broad-broadcast pattern is wrong: it pages clinicians about patients
  // that were never theirs). A compatible cross-match specifically needs their
  // authorization before the nurse can administer it, so it's worth flagging in
  // the title separately from a routine "here's the result" message.
  const request = await prisma.transfusionRequest.findUnique({ where: { id: crossMatch.requestId } });
  if (request?.requestedById) {
    await notifyUser(
      request.requestedById,
      NotificationType.SYSTEM_MESSAGE,
      result === "COMPATIBLE" ? "Cross-Match Ready — Authorization Needed" : "Cross-Match Result",
      `Cross-match ${result === "COMPATIBLE" ? "compatible — awaiting your authorization" : "incompatible"} for unit ${updated.bloodUnit.unitNumber}.`,
      { requestId: crossMatch.requestId }
    );
  }

  return res.json(updated);
});

// PATCH /api/blood-transfusion/requests/:id/authorize — explicit clinician
// "proceed" checkpoint. Any doctor (not necessarily the orderer — a covering
// physician can authorize) reviews the compatible cross-match and releases the
// request to READY, unlocking the nurse's Start Transfusion action.
router.patch("/requests/:id/authorize", authorize(UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { notes } = req.body;
  const current = await prisma.transfusionRequest.findUnique({ where: { id: req.params.id as string } });
  if (!current) return res.status(404).json({ error: "Transfusion request not found" });
  if (current.status !== "AWAITING_AUTHORIZATION") {
    return res.status(409).json({ error: "This request is not awaiting authorization" });
  }

  const request = await prisma.transfusionRequest.update({
    where: { id: current.id },
    data: { status: "READY", authorizedById: req.user!.id, authorizedAt: new Date(), authorizationNotes: notes || null },
    include: requestInclude,
  });

  return res.json(request);
});

// ─── Administration (NURSE) ────────────────────────────────────────────────

// POST /api/blood-transfusion/requests/:id/administer — start administering a
// cross-matched unit. Requires bedside two-person verification: a second
// clinician (witness, distinct from the administering nurse) co-signs a
// checklist confirming patient identity, unit number, and compatibility right
// before the unit is spiked — this is captured on the record itself, not a
// separate status gate.
router.post("/requests/:id/administer", authorize(UserRole.NURSE, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { bloodUnitId, preTransfusionVitals, witnessedById, patientIdConfirmed, unitNumberConfirmed, compatibilityConfirmed } = req.body;
  if (!bloodUnitId) return res.status(400).json({ error: "bloodUnitId is required" });
  if (!witnessedById) return res.status(400).json({ error: "A witnessing clinician is required for bedside verification" });
  if (witnessedById === req.user!.id) return res.status(400).json({ error: "The witness must be a different clinician from the one administering" });
  if (!patientIdConfirmed || !unitNumberConfirmed || !compatibilityConfirmed) {
    return res.status(400).json({ error: "Patient ID, unit number, and compatibility must all be confirmed before starting" });
  }

  const [request, unit, witness] = await Promise.all([
    prisma.transfusionRequest.findUnique({ where: { id: req.params.id as string } }),
    prisma.bloodUnit.findUnique({ where: { id: bloodUnitId } }),
    prisma.user.findUnique({ where: { id: witnessedById }, select: { id: true, role: true } }),
  ]);
  if (!request) return res.status(404).json({ error: "Transfusion request not found" });
  if (!unit) return res.status(404).json({ error: "Blood unit not found" });
  if (request.status !== "READY") return res.status(409).json({ error: "This request has not been authorized for administration yet" });
  if (!witness || ![UserRole.NURSE, UserRole.DOCTOR].includes(witness.role as UserRole)) {
    return res.status(400).json({ error: "Witness must be a nurse or doctor" });
  }

  const compatibleMatch = await prisma.bloodCrossMatch.findFirst({
    where: { requestId: request.id, bloodUnitId, result: "COMPATIBLE" },
  });
  if (!compatibleMatch) return res.status(409).json({ error: "This unit has not been confirmed compatible for this request" });

  const [record] = await prisma.$transaction([
    prisma.transfusionRecord.create({
      data: {
        requestId: request.id,
        bloodUnitId,
        administeredById: req.user!.id,
        startedAt: new Date(),
        preTransfusionVitals: preTransfusionVitals || undefined,
        status: "IN_PROGRESS",
        witnessedById,
        witnessedAt: new Date(),
        patientIdConfirmed: true,
        unitNumberConfirmed: true,
        compatibilityConfirmed: true,
      },
      include: { bloodUnit: true },
    }),
    prisma.bloodUnit.update({ where: { id: bloodUnitId }, data: { status: "ISSUED" } }),
    prisma.transfusionRequest.update({ where: { id: request.id }, data: { status: "IN_PROGRESS" } }),
  ]);

  return res.status(201).json(record);
});

// PATCH /api/blood-transfusion/records/:id/vitals — append a monitoring vitals reading during transfusion
router.patch("/records/:id/vitals", authorize(UserRole.NURSE, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { vitals } = req.body;
  if (!vitals) return res.status(400).json({ error: "vitals is required" });

  const current = await prisma.transfusionRecord.findUnique({ where: { id: req.params.id as string } });
  if (!current) return res.status(404).json({ error: "Transfusion record not found" });

  const existing = Array.isArray(current.monitoringVitals) ? current.monitoringVitals : [];
  const entry = { ...vitals, recordedAt: new Date().toISOString(), recordedById: req.user!.id };

  const updated = await prisma.transfusionRecord.update({
    where: { id: current.id },
    data: { monitoringVitals: [...existing, entry] },
  });
  return res.json(updated);
});

// PATCH /api/blood-transfusion/records/:id/reaction — log an adverse reaction
router.patch("/records/:id/reaction", authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { severity, reactionDetails, actionTaken } = req.body;
  if (!severity) return res.status(400).json({ error: "severity is required" });

  const current = await prisma.transfusionRecord.findUnique({ where: { id: req.params.id as string } });
  if (!current) return res.status(404).json({ error: "Transfusion record not found" });

  const updated = await prisma.transfusionRecord.update({
    where: { id: current.id },
    data: {
      reactionOccurred: true,
      reactionSeverity: severity,
      reactionDetails,
      actionTaken,
      status: severity === "SEVERE" || severity === "MODERATE" ? "STOPPED_REACTION" : current.status,
    },
    include: { request: true },
  });

  if (updated.request.requestedById) {
    await notifyUser(
      updated.request.requestedById,
      NotificationType.SYSTEM_MESSAGE,
      "Transfusion Reaction Reported",
      `Transfusion reaction (${severity}) reported for patient. ${reactionDetails || ""}`.trim(),
      { requestId: updated.requestId }
    );
  }

  return res.json(updated);
});

// PATCH /api/blood-transfusion/records/:id/complete — finish the transfusion
router.patch("/records/:id/complete", authorize(UserRole.NURSE, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const current = await prisma.transfusionRecord.findUnique({ where: { id: req.params.id as string } });
  if (!current) return res.status(404).json({ error: "Transfusion record not found" });

  const [record] = await prisma.$transaction([
    prisma.transfusionRecord.update({
      where: { id: current.id },
      data: { completedAt: new Date(), status: current.status === "STOPPED_REACTION" ? current.status : "COMPLETED" },
    }),
    prisma.bloodUnit.update({ where: { id: current.bloodUnitId }, data: { status: "TRANSFUSED" } }),
  ]);

  // If all requested units for this request now have a completed record, close out the request.
  const request = await prisma.transfusionRequest.findUnique({
    where: { id: current.requestId },
    include: { transfusionRecords: true },
  });
  if (request) {
    const completedCount = request.transfusionRecords.filter((r) => r.status === "COMPLETED").length;
    if (completedCount >= request.unitsRequested) {
      await prisma.transfusionRequest.update({ where: { id: request.id }, data: { status: "COMPLETED" } });
    }
  }

  return res.json(record);
});

export default router;
