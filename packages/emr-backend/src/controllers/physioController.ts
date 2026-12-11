import { NextFunction, Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

const SESSION_INCLUDE = {
  therapist: { select: { id: true, firstName: true, lastName: true } },
} as const;

// GET /api/physio/patient/:patientId
router.get("/patient/:patientId", authorize(UserRole.DOCTOR, UserRole.PHYSIOTHERAPIST), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sessions = await prisma.physioSession.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { sessionDate: "desc" },
      include: SESSION_INCLUDE,
    });
    return res.json(sessions);
  } catch (error) {
    next(error);
  }
});

// GET /api/physio/upcoming — follow-ups due today, for the physiotherapist's queue
router.get("/upcoming", authorize(UserRole.DOCTOR, UserRole.PHYSIOTHERAPIST), async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);

    const sessions = await prisma.physioSession.findMany({
      where: { nextFollowUpDate: { gte: startOfDay, lt: endOfDay } },
      orderBy: { nextFollowUpDate: "asc" },
      include: {
        ...SESSION_INCLUDE,
        patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true } },
      },
    });
    return res.json(sessions);
  } catch (error) {
    next(error);
  }
});

// POST /api/physio
router.post("/", authorize(UserRole.PHYSIOTHERAPIST, UserRole.DOCTOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      patientId, admissionId, encounterId, sessionDate, therapistId,
      exercisesPrescribed, painScore, mobilityScore, progressNotes, nextFollowUpDate,
    } = req.body;

    if (!patientId || typeof exercisesPrescribed !== "string" || !exercisesPrescribed.trim()) {
      return res.status(400).json({ error: "patientId and exercisesPrescribed are required" });
    }

    const sessionTime = sessionDate ? new Date(sessionDate) : new Date();
    const followUpTime = nextFollowUpDate ? new Date(nextFollowUpDate) : null;
    if (!Number.isFinite(sessionTime.getTime()) || (followUpTime && !Number.isFinite(followUpTime.getTime()))) {
      return res.status(400).json({ error: "Enter valid session and follow-up dates" });
    }
    if ([painScore, mobilityScore].some((score) => score != null && (!Number.isInteger(score) || score < 0 || score > 10))) {
      return res.status(400).json({ error: "Pain and mobility scores must be whole numbers from 0 to 10" });
    }

    const [admission, encounter] = await Promise.all([
      admissionId ? prisma.admission.findUnique({ where: { id: admissionId }, select: { patientId: true } }) : null,
      encounterId ? prisma.encounter.findUnique({ where: { id: encounterId }, select: { patientId: true } }) : null,
    ]);
    if ((admissionId && admission?.patientId !== patientId) || (encounterId && encounter?.patientId !== patientId)) {
      return res.status(400).json({ error: "The linked admission and encounter must belong to this patient" });
    }

    const session = await prisma.physioSession.create({
      data: {
        patientId, admissionId: admissionId || null, encounterId: encounterId || null,
        sessionDate: sessionTime,
        therapistId: therapistId || req.user!.id,
        exercisesPrescribed: exercisesPrescribed.trim(), painScore, mobilityScore, progressNotes: progressNotes || null,
        nextFollowUpDate: followUpTime,
        createdById: req.user!.id,
      },
    });
    return res.status(201).json(session);
  } catch (error) {
    next(error);
  }
});

export default router;
