import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

const RECORDED_BY_SELECT = { select: { id: true, firstName: true, lastName: true } } as const;

// GET /api/fractures/patient/:patientId
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  const records = await prisma.fractureRecord.findMany({
    where: { patientId: req.params.patientId as string },
    orderBy: { injuryDateTime: "desc" },
    include: { recordedBy: RECORDED_BY_SELECT },
  });
  return res.json(records);
});

// GET /api/fractures/:id
router.get("/:id", async (req: AuthRequest, res: Response) => {
  const record = await prisma.fractureRecord.findUnique({
    where: { id: req.params.id as string },
    include: { recordedBy: RECORDED_BY_SELECT },
  });
  if (!record) return res.status(404).json({ error: "Fracture record not found" });
  return res.json(record);
});

// POST /api/fractures
router.post("/", authorize(UserRole.DOCTOR), async (req: AuthRequest, res: Response) => {
  const {
    patientId, encounterId, admissionId, investigationId,
    anatomicalSite, fractureType, isOpen, isDisplaced,
    mechanismOfInjury, injuryDateTime, managementType,
    treatmentPlan, healingStatus, healingNotes,
  } = req.body;

  if (!patientId || !anatomicalSite || !fractureType || !injuryDateTime || !managementType) {
    return res.status(400).json({ error: "patientId, anatomicalSite, fractureType, injuryDateTime, and managementType are required" });
  }

  const record = await prisma.fractureRecord.create({
    data: {
      patientId, encounterId: encounterId || null, admissionId: admissionId || null, investigationId: investigationId || null,
      anatomicalSite, fractureType, isOpen: !!isOpen, isDisplaced: !!isDisplaced,
      mechanismOfInjury: mechanismOfInjury || null,
      injuryDateTime: new Date(injuryDateTime),
      managementType, treatmentPlan: treatmentPlan || null,
      healingStatus: healingStatus || null, healingNotes: healingNotes || null,
      recordedById: req.user!.id,
    },
  });
  return res.status(201).json(record);
});

// PATCH /api/fractures/:id — follow-up healing-status updates
router.patch("/:id", authorize(UserRole.DOCTOR), async (req: AuthRequest, res: Response) => {
  const { healingStatus, healingNotes, treatmentPlan } = req.body;

  const record = await prisma.fractureRecord.update({
    where: { id: req.params.id as string },
    data: { healingStatus, healingNotes, treatmentPlan },
  });
  return res.json(record);
});

export default router;
