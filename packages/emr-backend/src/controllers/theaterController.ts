import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { generateInvoiceForEncounter } from "../services/invoiceService";

const router = Router();
router.use(authenticate);

const CASE_INCLUDE = {
  patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true } },
  theaterRoom: { select: { id: true, name: true } },
  surgeon: { select: { id: true, firstName: true, lastName: true } },
  anaesthetist: { select: { id: true, firstName: true, lastName: true } },
  scrubNurse: { select: { id: true, firstName: true, lastName: true } },
  circulatingNurse: { select: { id: true, firstName: true, lastName: true } },
  anaesthesiaRecord: { select: { id: true, status: true } },
} as const;

const BOOKABLE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

// Reverses the surgical charge a booking added (see POST /cases). Refuses when that charge
// is already paid or under an HMO authorization — those need a refund or claim reversal in
// billing, not a silent line removal.
async function reverseTheaterBilling(tc: {
  encounterId: string;
  autoOrderedServiceId: string | null;
  billingInvoiceLineId: string | null;
}): Promise<string | null> {
  if (!tc.billingInvoiceLineId) return null;
  const line = await prisma.invoiceLine.findUnique({
    where: { id: tc.billingInvoiceLineId },
    include: { invoice: { include: { payments: { select: { id: true } } } } },
  });
  if (!line) return null;
  if (line.invoice.payments.length > 0) {
    return "The surgical charge for this case has already been paid. Refund it in billing before cancelling the case.";
  }
  if (line.hmoAuthorizationId) {
    return "The surgical charge for this case is under an HMO authorization. Reverse the authorization in billing before cancelling the case.";
  }

  await prisma.invoiceLine.delete({ where: { id: line.id } });
  await prisma.invoice.update({
    where: { id: line.invoiceId },
    data: {
      totalAmount: { decrement: line.totalPrice },
      netAmount: { decrement: line.totalPrice },
      balanceDue: { decrement: line.totalPrice },
    },
  });

  if (tc.autoOrderedServiceId) {
    const enc = await prisma.encounter.findUnique({ where: { id: tc.encounterId }, select: { procedures: true } });
    const procedures: any[] = Array.isArray(enc?.procedures) ? (enc!.procedures as any[]) : [];
    await prisma.encounter.update({
      where: { id: tc.encounterId },
      data: { procedures: procedures.filter((p) => p?.serviceId !== tc.autoOrderedServiceId) },
    });
  }
  return null;
}

function extractServiceIds(procedures: unknown): string[] {
  return Array.isArray(procedures)
    ? (procedures as Array<{ serviceId: string }>).map((p) => p?.serviceId).filter(Boolean)
    : [];
}

// Same match used by PATCH /cases/:id/checklist's Sign In gate: patientId (and
// admissionId when the case has one), never encounterId — the only consent-capture
// UI never passes an encounterId, so every real consent is saved with encounterId:
// null. Bulk version so the case list can show "consent not yet signed" without an
// N+1 query per row.
async function attachConsentFlags<T extends { patientId: string; admissionId: string | null }>(
  cases: T[]
): Promise<(T & { hasConsent: boolean })[]> {
  const patientIds = [...new Set(cases.map((c) => c.patientId))];
  const admissionIds = [...new Set(cases.map((c) => c.admissionId).filter((id): id is string => !!id))];
  const consents = await prisma.procedureConsent.findMany({
    where: {
      consentGiven: true,
      OR: [
        { patientId: { in: patientIds } },
        ...(admissionIds.length ? [{ admissionId: { in: admissionIds } }] : []),
      ],
    },
    select: { patientId: true, admissionId: true },
  });
  const byPatient = new Set(consents.map((c) => c.patientId));
  const byAdmission = new Set(consents.map((c) => c.admissionId).filter(Boolean) as string[]);
  return cases.map((c) => ({
    ...c,
    hasConsent: byPatient.has(c.patientId) || (!!c.admissionId && byAdmission.has(c.admissionId)),
  }));
}

// Mirrors PATCH /cases/:id/clear's isCleared check — paid in full, cleared for
// inpatient/queue, or the surgical line has HMO authorization/approval.
function isEncounterInvoiceCleared(invoice: {
  status: string;
  isClearedForInpatient: boolean;
  isClearedToQueue: boolean;
  lines: { approvalStatus: string; hmoAuthorization: { status: string } | null }[];
} | undefined | null): boolean {
  return !!(
    invoice?.status === "PAID" ||
    invoice?.isClearedForInpatient ||
    invoice?.isClearedToQueue ||
    invoice?.lines.some((l) => l.hmoAuthorization?.status === "AUTHORIZED" || l.approvalStatus === "APPROVED")
  );
}

const SURGICAL_INVOICE_INCLUDE = {
  lines: {
    where: { service: { category: "SURGICAL_PROCEDURE" as const } },
    include: { hmoAuthorization: true },
  },
} as const;

// GET /api/theater/bookable-encounters/:patientId — this patient's submitted encounters
// from the last 7 days that carry a SURGICAL_PROCEDURE order which has been paid/cleared,
// and have no theater case booked yet (or every existing case was cancelled), for the
// case-booking picker.
router.get("/bookable-encounters/:patientId", async (req: AuthRequest, res: Response) => {
  const encounters = await prisma.encounter.findMany({
    where: {
      patientId: req.params.patientId as string,
      status: { in: ["SUBMITTED", "LOCKED"] },
      theaterCases: { every: { status: "CANCELLED" } },
      createdAt: { gte: new Date(Date.now() - BOOKABLE_WINDOW_MS) },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, createdAt: true, admissionId: true, procedures: true, managementPlan: true,
      doctor: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  const bookable = [];
  for (const enc of encounters) {
    const serviceIds = extractServiceIds(enc.procedures);
    if (serviceIds.length === 0) continue;
    const surgicalServices = await prisma.service.findMany({
      where: { id: { in: serviceIds }, category: "SURGICAL_PROCEDURE" },
      select: { id: true, name: true },
    });
    if (surgicalServices.length === 0) continue;

    const invoice = await prisma.invoice.findUnique({
      where: { encounterId: enc.id },
      include: SURGICAL_INVOICE_INCLUDE,
    });
    if (!isEncounterInvoiceCleared(invoice)) continue;

    bookable.push({
      id: enc.id,
      createdAt: enc.createdAt,
      admissionId: enc.admissionId,
      managementPlan: enc.managementPlan,
      surgicalServices,
      doctor: enc.doctor,
    });
  }

  return res.json(bookable);
});

// GET /api/theater/bookable-patients — every patient (irrespective of which doctor
// ordered it) with a submitted/locked encounter from the last 7 days that carries a
// paid/cleared SURGICAL_PROCEDURE order and has no theater case booked yet (or every
// existing case was cancelled), for the "Book Theater Case" modal's patient picker.
// One row per qualifying patient — their most recent qualifying encounter's doctor and
// date are included for display in the picker.
router.get("/bookable-patients", async (_req: AuthRequest, res: Response) => {
  const encounters = await prisma.encounter.findMany({
    where: {
      status: { in: ["SUBMITTED", "LOCKED"] },
      theaterCases: { every: { status: "CANCELLED" } },
      createdAt: { gte: new Date(Date.now() - BOOKABLE_WINDOW_MS) },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, patientId: true, procedures: true, createdAt: true,
      doctor: { select: { id: true, firstName: true, lastName: true } },
      patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true } },
    },
  });

  const allServiceIds = new Set<string>();
  for (const enc of encounters) extractServiceIds(enc.procedures).forEach((id) => allServiceIds.add(id));
  if (allServiceIds.size === 0) return res.json([]);

  const surgicalServiceIds = new Set(
    (
      await prisma.service.findMany({
        where: { id: { in: Array.from(allServiceIds) }, category: "SURGICAL_PROCEDURE" },
        select: { id: true },
      })
    ).map((s) => s.id)
  );
  if (surgicalServiceIds.size === 0) return res.json([]);

  const candidates = encounters.filter((enc) => extractServiceIds(enc.procedures).some((id) => surgicalServiceIds.has(id)));
  if (candidates.length === 0) return res.json([]);

  const invoices = await prisma.invoice.findMany({
    where: { encounterId: { in: candidates.map((e) => e.id) } },
    include: SURGICAL_INVOICE_INCLUDE,
  });
  const invoiceByEncounterId = new Map(invoices.filter((inv) => inv.encounterId).map((inv) => [inv.encounterId as string, inv]));

  const results: { id: string; hospitalNumber: string; firstName: string; lastName: string; encounterDate: Date; doctor: { id: string; firstName: string; lastName: string } | null }[] = [];
  const seenPatientIds = new Set<string>();
  // encounters is already sorted createdAt desc, so the first cleared encounter found
  // per patient is their most recent one.
  for (const enc of candidates) {
    if (seenPatientIds.has(enc.patientId)) continue;
    if (!isEncounterInvoiceCleared(invoiceByEncounterId.get(enc.id))) continue;
    seenPatientIds.add(enc.patientId);
    results.push({
      id: enc.patient.id,
      hospitalNumber: enc.patient.hospitalNumber,
      firstName: enc.patient.firstName,
      lastName: enc.patient.lastName,
      encounterDate: enc.createdAt,
      doctor: enc.doctor,
    });
  }

  results.sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
  return res.json(results);
});

// ── Theater rooms ────────────────────────────────────────────────────────────

// GET /api/theater/rooms
router.get("/rooms", async (_req: AuthRequest, res: Response) => {
  const rooms = await prisma.theaterRoom.findMany({ orderBy: { name: "asc" } });
  return res.json(rooms);
});

// POST /api/theater/rooms
router.post(
  "/rooms",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: "name is required" });

    const room = await prisma.theaterRoom.create({ data: { name, description: description || null } });
    return res.status(201).json(room);
  }
);

// PATCH /api/theater/rooms/:id
router.patch(
  "/rooms/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, description, isActive } = req.body;
    const room = await prisma.theaterRoom.update({
      where: { id: req.params.id as string },
      data: { name, description, isActive },
    });
    return res.json(room);
  }
);

// ── Theater cases ────────────────────────────────────────────────────────────

// GET /api/theater/cases — queue/list
router.get("/cases", async (req: AuthRequest, res: Response) => {
  const { date, status, theaterRoomId, labourRecordId, admissionId } = req.query as Record<string, string>;

  const where: any = {};
  if (status) where.status = status;
  if (theaterRoomId) where.theaterRoomId = theaterRoomId;
  if (labourRecordId) where.labourRecordId = labourRecordId;
  if (admissionId) where.admissionId = admissionId;
  if (date) {
    const startOfDay = new Date(date);
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);
    where.scheduledStart = { gte: startOfDay, lt: endOfDay };
  }

  const cases = await prisma.theaterCase.findMany({
    where,
    orderBy: { scheduledStart: "asc" },
    include: CASE_INCLUDE,
  });
  return res.json(await attachConsentFlags(cases));
});

// GET /api/theater/cases/:id
router.get("/cases/:id", async (req: AuthRequest, res: Response) => {
  const theaterCase = await prisma.theaterCase.findUnique({
    where: { id: req.params.id as string },
    include: {
      ...CASE_INCLUDE,
      encounter: { select: { id: true, procedures: true } },
      operationNote: { include: { images: { orderBy: { createdAt: "asc" } } } },
    },
  });
  if (!theaterCase) return res.status(404).json({ error: "Theater case not found" });

  // Matched on patientId (and admissionId when the case has one), not encounterId —
  // see attachConsentFlags/the Sign In gate in PATCH /cases/:id/checklist.
  const consent = await prisma.procedureConsent.findFirst({
    where: {
      consentGiven: true,
      OR: theaterCase.admissionId
        ? [{ admissionId: theaterCase.admissionId }, { patientId: theaterCase.patientId }]
        : [{ patientId: theaterCase.patientId }],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, consentGiven: true, consentDate: true },
  });

  return res.json({ ...theaterCase, consent: consent || null, hasConsent: !!consent });
});

// POST /api/theater/cases — book a case
router.post(
  "/cases",
  authorize(UserRole.DOCTOR),
  async (req: AuthRequest, res: Response) => {
    const {
      patientId, encounterId: encounterIdInput, admissionId, theaterRoomId,
      procedureName, priority, scheduledStart, scheduledEnd,
      surgeonId, anaesthetistId, scrubNurseId, circulatingNurseId,
      labourRecordId, surgicalServiceId,
    } = req.body;

    if (!patientId || !procedureName || !scheduledStart || !surgeonId) {
      return res.status(400).json({ error: "patientId, procedureName, scheduledStart, and surgeonId are required" });
    }

    if (labourRecordId) {
      const labour = await prisma.labourRecord.findUnique({ where: { id: labourRecordId }, select: { patientId: true } });
      if (!labour) return res.status(400).json({ error: "Labour record not found" });
      if (labour.patientId !== patientId) return res.status(400).json({ error: "This labour record belongs to a different patient" });
    }

    let encounterId: string | undefined = encounterIdInput;
    if (!encounterId && labourRecordId) {
      const latestAdmission = await prisma.admission.findFirst({
        where: { patientId },
        orderBy: { admissionDate: "desc" },
        select: { encounterId: true },
      });
      encounterId = latestAdmission?.encounterId;
    }
    if (!encounterId) return res.status(400).json({ error: "No encounter found for this patient — an encounter is required to book theater" });

    const linkedEncounter = await prisma.encounter.findUnique({ where: { id: encounterId }, select: { patientId: true } });
    if (!linkedEncounter || linkedEncounter.patientId !== patientId) {
      return res.status(400).json({ error: "The encounter must belong to this patient" });
    }
    if (admissionId) {
      const linkedAdmission = await prisma.admission.findUnique({ where: { id: admissionId }, select: { patientId: true } });
      if (!linkedAdmission || linkedAdmission.patientId !== patientId) return res.status(400).json({ error: "The admission must belong to this patient" });
    }

    // A labour-ward caesarean has no surgical order yet, so the one chosen here is
    // added to the encounter and billed onto its invoice before the check below.
    let autoOrderedServiceId: string | null = null;
    let billingInvoiceLineId: string | null = null;
    if (surgicalServiceId) {
      const service = await prisma.service.findFirst({
        where: { id: surgicalServiceId, category: "SURGICAL_PROCEDURE", isActive: true },
        select: { id: true, name: true },
      });
      if (!service) return res.status(400).json({ error: "The selected surgical procedure was not found" });

      const current = await prisma.encounter.findUnique({ where: { id: encounterId }, select: { procedures: true } });
      const procedures: any[] = Array.isArray(current?.procedures) ? (current!.procedures as any[]) : [];
      if (!procedures.some((p) => p?.serviceId === service.id)) {
        await prisma.encounter.update({
          where: { id: encounterId },
          data: { procedures: [...procedures, { serviceId: service.id, serviceName: service.name }] },
        });
        await generateInvoiceForEncounter(encounterId);
        autoOrderedServiceId = service.id;
        const billedLine = await prisma.invoiceLine.findFirst({
          where: { serviceId: service.id, invoice: { encounterId } },
          select: { id: true },
        });
        billingInvoiceLineId = billedLine?.id ?? null;
      }
    }

    // The encounter must actually carry a SURGICAL_PROCEDURE order — otherwise there's
    // nothing on the bill for this case and it isn't really booked yet.
    const encounter = await prisma.encounter.findUnique({
      where: { id: encounterId },
      select: { id: true, procedures: true },
    });
    if (!encounter) return res.status(400).json({ error: "Encounter not found" });

    const orderedServiceIds: string[] = Array.isArray(encounter.procedures)
      ? (encounter.procedures as Array<{ serviceId: string }>).map((p) => p?.serviceId).filter(Boolean)
      : [];
    const surgicalServices = orderedServiceIds.length
      ? await prisma.service.findMany({
          where: { id: { in: orderedServiceIds }, category: "SURGICAL_PROCEDURE" },
          select: { id: true },
        })
      : [];
    if (surgicalServices.length === 0) {
      return res.status(400).json({ error: "This encounter has no surgical procedure ordered — order one before booking a theater case." });
    }

    // Reject an overlapping booking in the same room.
    if (theaterRoomId) {
      const start = new Date(scheduledStart);
      const end = scheduledEnd ? new Date(scheduledEnd) : new Date(start.getTime() + 60 * 60 * 1000);
      const overlapping = await prisma.theaterCase.findFirst({
        where: {
          theaterRoomId,
          status: { notIn: ["COMPLETED", "CANCELLED"] },
          scheduledStart: { lt: end },
          OR: [
            { scheduledEnd: { gt: start } },
            { scheduledEnd: null },
          ],
        },
      });
      if (overlapping) {
        return res.status(400).json({ error: "This theater room already has a case booked in that time slot." });
      }
    }

    const theaterCase = await prisma.theaterCase.create({
      data: {
        patientId, encounterId, admissionId: admissionId || null, theaterRoomId: theaterRoomId || null,
        labourRecordId: labourRecordId || null,
        autoOrderedServiceId, billingInvoiceLineId,
        procedureName, priority: priority || "ELECTIVE",
        scheduledStart: new Date(scheduledStart),
        scheduledEnd: scheduledEnd ? new Date(scheduledEnd) : null,
        surgeonId, anaesthetistId: anaesthetistId || null,
        scrubNurseId: scrubNurseId || null, circulatingNurseId: circulatingNurseId || null,
        createdById: req.user!.id,
      },
      include: CASE_INCLUDE,
    });

    await notifyRoles(
      [UserRole.NURSE, UserRole.DOCTOR],
      NotificationType.THEATER_UPDATE,
      "New Theater Case Booked",
      `${theaterCase.patient.firstName} ${theaterCase.patient.lastName} — ${theaterCase.procedureName}`,
      { action: "NEW_CASE", caseId: theaterCase.id }
    );

    return res.status(201).json(theaterCase);
  }
);

// PATCH /api/theater/cases/:id — team/reschedule/cancel/general update
router.patch("/cases/:id", async (req: AuthRequest, res: Response) => {
  const {
    theaterRoomId, procedureName, priority, scheduledStart, scheduledEnd,
    surgeonId, anaesthetistId, scrubNurseId, circulatingNurseId,
    status, cancelReason,
  } = req.body;

  if (status === "CANCELLED" && req.user!.role !== UserRole.DOCTOR && req.user!.role !== UserRole.NURSE) {
    return res.status(403).json({ error: "Only a doctor or nurse can cancel a theater case." });
  }

  // Once the safety checklist's Sign In is done the patient is already in theater
  // being prepped for anaesthesia — cancelling from that point on would leave a
  // real, already-underway case with no record of what actually happened. Only
  // SCHEDULED (booked) and READY (payment/authorization cleared) cases can still
  // be cancelled; anything CHECKED_IN or later must instead run to completion.
  if (status === "CANCELLED") {
    const existing = await prisma.theaterCase.findUnique({
      where: { id: req.params.id as string },
      select: { status: true, encounterId: true, autoOrderedServiceId: true, billingInvoiceLineId: true },
    });
    if (!existing) return res.status(404).json({ error: "Theater case not found" });
    if (!["SCHEDULED", "READY"].includes(existing.status)) {
      return res.status(400).json({ error: "This case has already started (checked in) and can no longer be cancelled." });
    }
    const billingError = await reverseTheaterBilling(existing);
    if (billingError) return res.status(409).json({ error: billingError });
  }

  if (status === "COMPLETED") {
    const existing = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string }, select: { operationNoteId: true } });
    if (!existing) return res.status(404).json({ error: "Theater case not found" });
    if (!existing.operationNoteId) {
      return res.status(400).json({ error: "Record the operative note before marking this case complete." });
    }
  }

  const theaterCase = await prisma.theaterCase.update({
    where: { id: req.params.id as string },
    data: {
      theaterRoomId, procedureName, priority,
      scheduledStart: scheduledStart ? new Date(scheduledStart) : undefined,
      scheduledEnd: scheduledEnd !== undefined ? (scheduledEnd ? new Date(scheduledEnd) : null) : undefined,
      surgeonId, anaesthetistId, scrubNurseId, circulatingNurseId,
      status, cancelReason,
    },
    include: CASE_INCLUDE,
  });

  await notifyRoles(
    [UserRole.NURSE, UserRole.DOCTOR],
    NotificationType.THEATER_UPDATE,
    "Theater Case Updated",
    `${theaterCase.patient.firstName} ${theaterCase.patient.lastName} — ${theaterCase.status.replace(/_/g, " ").toLowerCase()}`,
    { action: "CASE_UPDATED", caseId: theaterCase.id, status: theaterCase.status }
  );

  return res.json(theaterCase);
});

// PATCH /api/theater/cases/:id/clear — move SCHEDULED -> READY once payment/HMO authorization clears
router.patch("/cases/:id/clear", async (req: AuthRequest, res: Response) => {
  const theaterCase = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string } });
  if (!theaterCase) return res.status(404).json({ error: "Theater case not found" });

  const invoice = await prisma.invoice.findUnique({
    where: { encounterId: theaterCase.encounterId },
    include: {
      lines: {
        where: { service: { category: "SURGICAL_PROCEDURE" } },
        include: { hmoAuthorization: true },
      },
    },
  });

  const isCleared =
    invoice?.status === "PAID" ||
    invoice?.isClearedForInpatient ||
    invoice?.isClearedToQueue ||
    (invoice?.lines.some((l) => l.hmoAuthorization?.status === "AUTHORIZED" || l.approvalStatus === "APPROVED") ?? false);

  // Emergencies go to theater without waiting on payment — the charge still bills to the encounter.
  if (!isCleared && theaterCase.priority !== "EMERGENCY") {
    return res.status(400).json({ error: "This case's surgical procedure charge has not been paid or authorized yet." });
  }

  const updated = await prisma.theaterCase.update({
    where: { id: theaterCase.id },
    data: { status: "READY" },
    include: CASE_INCLUDE,
  });

  await notifyRoles(
    [UserRole.NURSE, UserRole.DOCTOR],
    NotificationType.THEATER_UPDATE,
    "Theater Case Cleared",
    `${updated.patient.firstName} ${updated.patient.lastName} is cleared and ready for theater.`,
    { action: "CASE_UPDATED", caseId: updated.id, status: updated.status }
  );

  return res.json(updated);
});

// PATCH /api/theater/cases/:id/checklist — WHO Surgical Safety Checklist phase
router.patch("/cases/:id/checklist", authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  const { phase, data } = req.body;
  const confirmedById = req.user!.id;
  const confirmedAt = new Date();
  const requiredStatus: Record<string, string> = { signIn: "READY", timeOut: "CHECKED_IN", signOut: "IN_PROGRESS" };
  if (!Object.prototype.hasOwnProperty.call(requiredStatus, phase)) return res.status(400).json({ error: "Invalid checklist phase" });
  const currentCase = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string }, select: { status: true } });
  if (!currentCase) return res.status(404).json({ error: "Theater case not found" });
  if (currentCase.status !== requiredStatus[phase]) return res.status(400).json({ error: "Complete checklist phases in order" });

  // Informed consent is a hard gate at Sign In (before induction of anaesthesia) —
  // not just the checklist's manual checkbox item, which nothing previously verified
  // against the actual ProcedureConsent record. Matched on patientId (and admissionId
  // when the case has one) rather than encounterId: the only consent-capture UI
  // (ConsentHistoryPanel, from the patient profile or the admission's Consents tab)
  // never actually passes an encounterId, so every real consent is saved with
  // encounterId: null — matching on encounterId here would reject every consent
  // unconditionally, even a genuinely recorded one.
  if (phase === "signIn") {
    const existing = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string }, select: { patientId: true, admissionId: true } });
    if (!existing) return res.status(404).json({ error: "Theater case not found" });
    const consent = await prisma.procedureConsent.findFirst({
      where: {
        consentGiven: true,
        OR: existing.admissionId
          ? [{ admissionId: existing.admissionId }, { patientId: existing.patientId }]
          : [{ patientId: existing.patientId }],
      },
    });
    if (!consent) {
      return res.status(400).json({ error: "Informed consent has not been recorded for this procedure yet — capture consent before Sign In." });
    }
  }

  let updateData: Parameters<typeof prisma.theaterCase.update>[0]["data"];
  if (phase === "signIn") {
    updateData = { signInData: data ?? {}, signInConfirmedById: confirmedById, signInConfirmedAt: confirmedAt, status: "CHECKED_IN" };
  } else if (phase === "timeOut") {
    updateData = { timeOutData: data ?? {}, timeOutConfirmedById: confirmedById, timeOutConfirmedAt: confirmedAt, status: "IN_PROGRESS" };
  } else if (phase === "signOut") {
    updateData = { signOutData: data ?? {}, signOutConfirmedById: confirmedById, signOutConfirmedAt: confirmedAt, status: "RECOVERY" };
  } else {
    return res.status(400).json({ error: "phase must be one of signIn, timeOut, signOut" });
  }

  const updated = await prisma.theaterCase.update({
    where: { id: req.params.id as string },
    data: updateData,
    include: CASE_INCLUDE,
  });

  await notifyRoles(
    [UserRole.NURSE, UserRole.DOCTOR],
    NotificationType.THEATER_UPDATE,
    "Theater Checklist Updated",
    `${updated.patient.firstName} ${updated.patient.lastName} — ${phase} complete, now ${updated.status.replace(/_/g, " ").toLowerCase()}`,
    { action: "CHECKLIST_UPDATED", caseId: updated.id, phase, status: updated.status }
  );

  return res.json(updated);
});

// POST /api/theater/cases/:id/operation-note — record the intra-op note and link it to the case
router.post(
  "/cases/:id/operation-note",
  authorize(UserRole.DOCTOR),
  async (req: AuthRequest, res: Response) => {
    const theaterCase = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string } });
    if (!theaterCase) return res.status(404).json({ error: "Theater case not found" });

    const {
      surgeon, anaesthetist, assistant, periOperativeNurseId,
      preOpDiagnosis, postOpDiagnosis, procedure, anaesthesiaType,
      findings, procedureDetails, specimenSample, estimatedBloodLossMl,
    } = req.body;

    if (!surgeon || !preOpDiagnosis || !postOpDiagnosis || !procedure || !findings || !procedureDetails) {
      return res.status(400).json({ error: "Missing required operative note fields" });
    }

    const note = await prisma.operationNote.create({
      data: {
        patientId: theaterCase.patientId,
        admissionId: theaterCase.admissionId,
        encounterId: theaterCase.encounterId,
        surgeon, anaesthetist, assistant, periOperativeNurseId,
        preOpDiagnosis, postOpDiagnosis, procedure, anaesthesiaType,
        findings, procedureDetails, specimenSample,
        estimatedBloodLossMl: estimatedBloodLossMl ? Number(estimatedBloodLossMl) : null,
        createdById: req.user!.id,
      },
    });

    const updated = await prisma.theaterCase.update({
      where: { id: theaterCase.id },
      data: { operationNoteId: note.id },
      include: CASE_INCLUDE,
    });

    return res.status(201).json({ operationNote: note, theaterCase: updated });
  }
);

// ── Intraoperative anaesthetic monitoring record ────────────────────────────
// Kept alongside (not inside) the WHO checklist and OperationNote — one header
// row per case plus two append-only child logs (observations = periodic vitals,
// events = drugs/fluids/blood products/complications). Entries are never edited
// or deleted once charted, matching the audit-trail convention used elsewhere
// for time-critical clinical records (e.g. LabourObservation).

const ANAESTHESIA_INCLUDE = {
  anaesthetist: { select: { id: true, firstName: true, lastName: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  observations: {
    orderBy: { observationTime: "asc" as const },
    include: { recordedBy: { select: { id: true, firstName: true, lastName: true } } },
  },
  events: {
    orderBy: { eventTime: "asc" as const },
    include: { recordedBy: { select: { id: true, firstName: true, lastName: true } } },
  },
};

// GET /api/theater/cases/:id/anaesthesia — returns null if not yet started (a normal
// state, not an error — recording only becomes possible once the case is checked in).
router.get("/cases/:id/anaesthesia", async (req: AuthRequest, res: Response) => {
  const record = await prisma.anaesthesiaRecord.findUnique({
    where: { theaterCaseId: req.params.id as string },
    include: ANAESTHESIA_INCLUDE,
  });
  return res.json(record);
});

// POST /api/theater/cases/:id/anaesthesia — start the record. Idempotent: if one
// already exists for this case, returns it instead of erroring (mirrors the
// visitId-dedup pattern in POST /api/encounters).
router.post(
  "/cases/:id/anaesthesia",
  authorize(UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    const theaterCase = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string } });
    if (!theaterCase) return res.status(404).json({ error: "Theater case not found" });

    const existing = await prisma.anaesthesiaRecord.findUnique({
      where: { theaterCaseId: theaterCase.id },
      include: ANAESTHESIA_INCLUDE,
    });
    if (existing) return res.status(200).json(existing);

    if (["SCHEDULED", "READY", "CANCELLED"].includes(theaterCase.status)) {
      return res.status(400).json({ error: "The case must be checked in before starting the anaesthesia record." });
    }

    const {
      asaGrade, anaesthesiaTechnique, airwayDevice, airwayDetails, monitorsUsed, positioning,
      preOpAssessmentNotes, anaesthesiaStartTime, inductionTime,
    } = req.body;

    const record = await prisma.anaesthesiaRecord.create({
      data: {
        theaterCaseId: theaterCase.id,
        patientId: theaterCase.patientId,
        anaesthetistId: theaterCase.anaesthetistId,
        asaGrade, airwayDevice, airwayDetails,
        anaesthesiaTechnique: Array.isArray(anaesthesiaTechnique) ? anaesthesiaTechnique : [],
        monitorsUsed: Array.isArray(monitorsUsed) ? monitorsUsed : [],
        positioning, preOpAssessmentNotes,
        anaesthesiaStartTime: anaesthesiaStartTime ? new Date(anaesthesiaStartTime) : new Date(),
        inductionTime: inductionTime ? new Date(inductionTime) : null,
        createdById: req.user!.id,
      },
      include: ANAESTHESIA_INCLUDE,
    });

    return res.status(201).json(record);
  }
);

// PATCH /api/theater/anaesthesia/:id — update header fields (technique, airway, timings,
// totals, complications). Never touches the observations/events audit trail.
router.patch(
  "/anaesthesia/:id",
  authorize(UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    const existing = await prisma.anaesthesiaRecord.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ error: "Anaesthesia record not found" });

    const {
      asaGrade, anaesthesiaTechnique, airwayDevice, airwayDetails, monitorsUsed, positioning,
      preOpAssessmentNotes, anaesthetistId,
      anaesthesiaStartTime, inductionTime, procedureStartTime, procedureEndTime,
      reversalTime, extubationTime, anaesthesiaEndTime,
      totalFluidsMl, totalBloodLossMl, urineOutputMl, complications, postOpInstructions,
    } = req.body;

    // Everything else is locked for audit integrity once the record is completed,
    // but post-op instructions are often only written after the patient has already
    // left theater — i.e. after Complete was clicked — so that one field stays open.
    if (existing.status === "COMPLETED") {
      const record = await prisma.anaesthesiaRecord.update({
        where: { id: existing.id },
        data: { postOpInstructions },
        include: ANAESTHESIA_INCLUDE,
      });
      return res.json(record);
    }

    const toDate = (v: any) => (v === undefined ? undefined : v ? new Date(v) : null);
    const toInt = (v: any) => (v === undefined ? undefined : v === "" || v === null ? null : Number(v));

    const record = await prisma.anaesthesiaRecord.update({
      where: { id: existing.id },
      data: {
        asaGrade, airwayDevice, airwayDetails,
        anaesthesiaTechnique: Array.isArray(anaesthesiaTechnique) ? anaesthesiaTechnique : undefined,
        monitorsUsed: Array.isArray(monitorsUsed) ? monitorsUsed : undefined,
        positioning, preOpAssessmentNotes, anaesthetistId,
        anaesthesiaStartTime: toDate(anaesthesiaStartTime),
        inductionTime: toDate(inductionTime),
        procedureStartTime: toDate(procedureStartTime),
        procedureEndTime: toDate(procedureEndTime),
        reversalTime: toDate(reversalTime),
        extubationTime: toDate(extubationTime),
        anaesthesiaEndTime: toDate(anaesthesiaEndTime),
        totalFluidsMl: toInt(totalFluidsMl),
        totalBloodLossMl: toInt(totalBloodLossMl),
        urineOutputMl: toInt(urineOutputMl),
        complications, postOpInstructions,
      },
      include: ANAESTHESIA_INCLUDE,
    });

    return res.json(record);
  }
);

// POST /api/theater/anaesthesia/:id/observations — append one vitals reading.
router.post(
  "/anaesthesia/:id/observations",
  authorize(UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    const existing = await prisma.anaesthesiaRecord.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ error: "Anaesthesia record not found" });
    if (existing.status === "COMPLETED") {
      return res.status(400).json({ error: "This anaesthesia record is already completed and locked." });
    }

    const {
      observationTime, systolicBp, diastolicBp, meanArterialPressure, pulseBpm,
      spo2, etco2, respiratoryRate, temperatureC, fio2Percent, notes,
    } = req.body;

    const observation = await prisma.anaesthesiaObservation.create({
      data: {
        anaesthesiaRecordId: existing.id,
        observationTime: observationTime ? new Date(observationTime) : new Date(),
        recordedById: req.user!.id,
        systolicBp: systolicBp !== undefined && systolicBp !== "" ? Number(systolicBp) : null,
        diastolicBp: diastolicBp !== undefined && diastolicBp !== "" ? Number(diastolicBp) : null,
        meanArterialPressure: meanArterialPressure !== undefined && meanArterialPressure !== "" ? Number(meanArterialPressure) : null,
        pulseBpm: pulseBpm !== undefined && pulseBpm !== "" ? Number(pulseBpm) : null,
        spo2: spo2 !== undefined && spo2 !== "" ? Number(spo2) : null,
        etco2: etco2 !== undefined && etco2 !== "" ? Number(etco2) : null,
        respiratoryRate: respiratoryRate !== undefined && respiratoryRate !== "" ? Number(respiratoryRate) : null,
        temperatureC: temperatureC !== undefined && temperatureC !== "" ? Number(temperatureC) : null,
        fio2Percent: fio2Percent !== undefined && fio2Percent !== "" ? Number(fio2Percent) : null,
        notes,
      },
      include: { recordedBy: { select: { id: true, firstName: true, lastName: true } } },
    });

    return res.status(201).json(observation);
  }
);

// POST /api/theater/anaesthesia/:id/events — append one drug/fluid/blood product/
// complication/note entry to the timeline.
router.post(
  "/anaesthesia/:id/events",
  authorize(UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    const existing = await prisma.anaesthesiaRecord.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ error: "Anaesthesia record not found" });
    if (existing.status === "COMPLETED") {
      return res.status(400).json({ error: "This anaesthesia record is already completed and locked." });
    }

    const { eventTime, type, description, doseOrVolume } = req.body;
    // type is a plain string, not a fixed enum — the frontend suggests MEDICATION,
    // FLUID, BLOOD_PRODUCT, COMPLICATION, NOTE but also allows an arbitrary custom
    // category, so only non-emptiness (and a sane length) is enforced here.
    if (!type || typeof type !== "string" || !type.trim()) {
      return res.status(400).json({ error: "type is required" });
    }
    if (!description) return res.status(400).json({ error: "description is required" });

    const event = await prisma.anaesthesiaEvent.create({
      data: {
        anaesthesiaRecordId: existing.id,
        eventTime: eventTime ? new Date(eventTime) : new Date(),
        type: type.trim().slice(0, 50), description, doseOrVolume,
        recordedById: req.user!.id,
      },
      include: { recordedBy: { select: { id: true, firstName: true, lastName: true } } },
    });

    return res.status(201).json(event);
  }
);

// PATCH /api/theater/anaesthesia/:id/complete — finalize and lock the record.
router.patch(
  "/anaesthesia/:id/complete",
  authorize(UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    const existing = await prisma.anaesthesiaRecord.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ error: "Anaesthesia record not found" });
    if (existing.status === "COMPLETED") return res.status(200).json(existing);

    const record = await prisma.anaesthesiaRecord.update({
      where: { id: existing.id },
      data: {
        status: "COMPLETED",
        anaesthesiaEndTime: existing.anaesthesiaEndTime ?? new Date(),
      },
      include: ANAESTHESIA_INCLUDE,
    });

    return res.json(record);
  }
);

export default router;
