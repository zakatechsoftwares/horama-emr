import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

const SESSION_INCLUDE = {
  therapist: { select: { id: true, firstName: true, lastName: true } },
} as const;

// GET /api/physio/patient/:patientId
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  const sessions = await prisma.physioSession.findMany({
    where: { patientId: req.params.patientId as string },
    orderBy: { sessionDate: "desc" },
    include: SESSION_INCLUDE,
  });
  return res.json(sessions);
});

// GET /api/physio/upcoming — follow-ups due today, for the physiotherapist's queue
router.get("/upcoming", async (_req: AuthRequest, res: Response) => {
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
});

// POST /api/physio
router.post("/", authorize(UserRole.PHYSIOTHERAPIST, UserRole.DOCTOR), async (req: AuthRequest, res: Response) => {
  const {
    patientId, admissionId, encounterId, sessionDate, therapistId,
    exercisesPrescribed, painScore, mobilityScore, progressNotes, nextFollowUpDate,
  } = req.body;

  if (!patientId || !exercisesPrescribed) {
    return res.status(400).json({ error: "patientId and exercisesPrescribed are required" });
  }

  const session = await prisma.physioSession.create({
    data: {
      patientId, admissionId: admissionId || null, encounterId: encounterId || null,
      sessionDate: sessionDate ? new Date(sessionDate) : new Date(),
      therapistId: therapistId || req.user!.id,
      exercisesPrescribed, painScore, mobilityScore, progressNotes: progressNotes || null,
      nextFollowUpDate: nextFollowUpDate ? new Date(nextFollowUpDate) : null,
      createdById: req.user!.id,
    },
  });
  return res.status(201).json(session);
});

export default router;
