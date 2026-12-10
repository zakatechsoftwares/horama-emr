import { NextFunction, Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

const RECORDED_BY_SELECT = { select: { id: true, firstName: true, lastName: true } } as const;

// GET /api/fractures/patient/:patientId
router.get("/patient/:patientId", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.PHYSIOTHERAPIST), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const records = await prisma.fractureRecord.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { injuryDateTime: "desc" },
      include: { recordedBy: RECORDED_BY_SELECT },
    });
    return res.json(records);
  } catch (error) {
    next(error);
  }
});

// GET /api/fractures/encounter/:encounterId — fractures charted on one consultation note
router.get("/encounter/:encounterId", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.PHYSIOTHERAPIST), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const records = await prisma.fractureRecord.findMany({
      where: { encounterId: req.params.encounterId as string },
      orderBy: { injuryDateTime: "desc" },
      include: { recordedBy: RECORDED_BY_SELECT },
    });
    return res.json(records);
  } catch (error) {
    next(error);
  }
});

// GET /api/fractures/:id
router.get("/:id", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.PHYSIOTHERAPIST), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const record = await prisma.fractureRecord.findUnique({
      where: { id: req.params.id as string },
      include: { recordedBy: RECORDED_BY_SELECT },
    });
    if (!record) return res.status(404).json({ error: "Fracture record not found" });
    return res.json(record);
  } catch (error) {
    next(error);
  }
});

// POST /api/fractures
router.post("/", authorize(UserRole.DOCTOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      patientId, encounterId, admissionId, investigationId,
      anatomicalSite, fractureType, isOpen, isDisplaced,
      mechanismOfInjury, injuryDateTime, managementType,
      treatmentPlan, healingStatus, healingNotes,
    } = req.body;

    if (!patientId || !anatomicalSite || !fractureType || !injuryDateTime || !managementType) {
      return res.status(400).json({ error: "patientId, anatomicalSite, fractureType, injuryDateTime, and managementType are required" });
    }

    const injuryDate = typeof injuryDateTime === "string" ? new Date(injuryDateTime) : new Date(NaN);
    if (!Number.isFinite(injuryDate.getTime()) || !["CONSERVATIVE", "SURGICAL"].includes(managementType)) {
      return res.status(400).json({ error: "Enter a valid injury date and management type" });
    }
    if (typeof anatomicalSite !== "string" || !anatomicalSite.trim() ||
        typeof fractureType !== "string" || !fractureType.trim()) {
      return res.status(400).json({ error: "Anatomical site and fracture type must be non-empty text" });
    }
    if ([isOpen, isDisplaced].some((value) => value !== undefined && typeof value !== "boolean")) {
      return res.status(400).json({ error: "Open and displaced indicators must be boolean" });
    }

    // When charted from a consultation note, the encounter must belong to this patient and still be editable
    if (encounterId) {
      const encounter = await prisma.encounter.findUnique({
        where: { id: encounterId as string },
        select: { patientId: true, status: true },
      });
      if (!encounter) return res.status(404).json({ error: "Encounter not found" });
      if (encounter.patientId !== patientId) {
        return res.status(400).json({ error: "Encounter does not belong to this patient" });
      }
      if (encounter.status === "LOCKED") {
        return res.status(403).json({ error: "This encounter is locked and can no longer be edited" });
      }
    }

    // Same check for a ward round / progress note: the admission must belong to this patient
    if (admissionId) {
      const admission = await prisma.admission.findUnique({
        where: { id: admissionId as string },
        select: { patientId: true },
      });
      if (!admission) return res.status(404).json({ error: "Admission not found" });
      if (admission.patientId !== patientId) {
        return res.status(400).json({ error: "Admission does not belong to this patient" });
      }
    }

    if (investigationId) {
      const investigation = await prisma.investigation.findUnique({
        where: { id: investigationId },
        select: { patientId: true },
      });
      if (!investigation) return res.status(404).json({ error: "Investigation not found" });
      if (investigation.patientId !== patientId) {
        return res.status(400).json({ error: "Investigation does not belong to this patient" });
      }
    }

    const record = await prisma.fractureRecord.create({
      data: {
        patientId, encounterId: encounterId || null, admissionId: admissionId || null, investigationId: investigationId || null,
        anatomicalSite: anatomicalSite.trim(), fractureType: fractureType.trim(), isOpen: isOpen ?? false, isDisplaced: isDisplaced ?? false,
        mechanismOfInjury: mechanismOfInjury || null,
        injuryDateTime: injuryDate,
        managementType, treatmentPlan: treatmentPlan || null,
        healingStatus: healingStatus || null, healingNotes: healingNotes || null,
        recordedById: req.user!.id,
      },
    });
    return res.status(201).json(record);
  } catch (error) {
    next(error);
  }
});

// PATCH /api/fractures/:id — follow-up healing-status updates
router.patch("/:id", authorize(UserRole.DOCTOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { healingStatus, healingNotes, treatmentPlan } = req.body;

    const record = await prisma.fractureRecord.update({
      where: { id: req.params.id as string },
      data: { healingStatus, healingNotes, treatmentPlan },
    });
    return res.json(record);
  } catch (error) {
    next(error);
  }
});

export default router;
