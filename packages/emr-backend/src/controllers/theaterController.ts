import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

const CASE_INCLUDE = {
  patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, gender: true } },
  theaterRoom: { select: { id: true, name: true } },
  surgeon: { select: { id: true, firstName: true, lastName: true } },
  anaesthetist: { select: { id: true, firstName: true, lastName: true } },
  scrubNurse: { select: { id: true, firstName: true, lastName: true } },
  circulatingNurse: { select: { id: true, firstName: true, lastName: true } },
} as const;

// GET /api/theater/bookable-encounters/:patientId — this patient's submitted encounters
// that already carry a SURGICAL_PROCEDURE order and have no theater case booked yet, for
// the case-booking picker.
router.get("/bookable-encounters/:patientId", async (req: AuthRequest, res: Response) => {
  const encounters = await prisma.encounter.findMany({
    where: {
      patientId: req.params.patientId as string,
      status: { in: ["SUBMITTED", "LOCKED"] },
      theaterCases: { none: {} },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, admissionId: true, procedures: true, managementPlan: true },
  });

  const bookable = [];
  for (const enc of encounters) {
    const serviceIds: string[] = Array.isArray(enc.procedures)
      ? (enc.procedures as Array<{ serviceId: string }>).map((p) => p?.serviceId).filter(Boolean)
      : [];
    if (serviceIds.length === 0) continue;
    const surgicalServices = await prisma.service.findMany({
      where: { id: { in: serviceIds }, category: "SURGICAL_PROCEDURE" },
      select: { id: true, name: true },
    });
    if (surgicalServices.length > 0) {
      bookable.push({
        id: enc.id,
        createdAt: enc.createdAt,
        admissionId: enc.admissionId,
        managementPlan: enc.managementPlan,
        surgicalServices,
      });
    }
  }

  return res.json(bookable);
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
  const { date, status, theaterRoomId } = req.query as Record<string, string>;

  const where: any = {};
  if (status) where.status = status;
  if (theaterRoomId) where.theaterRoomId = theaterRoomId;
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
  return res.json(cases);
});

// GET /api/theater/cases/:id
router.get("/cases/:id", async (req: AuthRequest, res: Response) => {
  const theaterCase = await prisma.theaterCase.findUnique({
    where: { id: req.params.id as string },
    include: {
      ...CASE_INCLUDE,
      encounter: { select: { id: true, procedures: true } },
      operationNote: true,
    },
  });
  if (!theaterCase) return res.status(404).json({ error: "Theater case not found" });

  const consent = await prisma.procedureConsent.findFirst({
    where: { encounterId: theaterCase.encounterId },
    orderBy: { createdAt: "desc" },
    select: { id: true, consentGiven: true, consentDate: true },
  });

  return res.json({ ...theaterCase, consent: consent || null });
});

// POST /api/theater/cases — book a case
router.post(
  "/cases",
  authorize(UserRole.DOCTOR),
  async (req: AuthRequest, res: Response) => {
    const {
      patientId, encounterId, admissionId, theaterRoomId,
      procedureName, priority, scheduledStart, scheduledEnd,
      surgeonId, anaesthetistId, scrubNurseId, circulatingNurseId,
    } = req.body;

    if (!patientId || !encounterId || !procedureName || !scheduledStart || !surgeonId) {
      return res.status(400).json({ error: "patientId, encounterId, procedureName, scheduledStart, and surgeonId are required" });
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

  if (!isCleared) {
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
router.patch("/cases/:id/checklist", async (req: AuthRequest, res: Response) => {
  const { phase, data } = req.body;
  const confirmedById = req.user!.id;
  const confirmedAt = new Date();

  // Informed consent is a hard gate at Sign In (before induction of anaesthesia) —
  // not just the checklist's manual checkbox item, which nothing previously verified
  // against the actual ProcedureConsent record.
  if (phase === "signIn") {
    const existing = await prisma.theaterCase.findUnique({ where: { id: req.params.id as string }, select: { encounterId: true } });
    if (!existing) return res.status(404).json({ error: "Theater case not found" });
    const consent = await prisma.procedureConsent.findFirst({
      where: { encounterId: existing.encounterId, consentGiven: true },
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

export default router;
