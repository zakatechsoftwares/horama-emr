import { NextFunction, Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/ortho-assessments/:encounterId
router.get("/:encounterId", authorize(UserRole.DOCTOR, UserRole.PHYSIOTHERAPIST), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const assessment = await prisma.orthoAssessment.findUnique({
      where: { encounterId: req.params.encounterId as string },
    });
    if (!assessment) return res.status(404).json({ error: "Ortho assessment not found" });
    return res.json(assessment);
  } catch (error) {
    next(error);
  }
});

// POST /api/ortho-assessments — upsert-by-encounterId, mirroring vitalsController's pattern
router.post("/", authorize(UserRole.DOCTOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      encounterId, rangeOfMotionData, gaitDescription,
      jointStabilityFindings, specialTestsPerformed, findingsNotes,
    } = req.body;

    if (!encounterId) return res.status(400).json({ error: "encounterId required" });

    const encounter = await prisma.encounter.findUnique({
      where: { id: encounterId },
      select: { status: true },
    });
    if (!encounter) return res.status(404).json({ error: "Encounter not found" });
    if (encounter.status === "LOCKED") {
      return res.status(403).json({ error: "This encounter is locked and can no longer be edited" });
    }

    if (rangeOfMotionData !== undefined && (!Array.isArray(rangeOfMotionData) ||
        rangeOfMotionData.some((entry) => !entry || typeof entry.joint !== "string" || !entry.joint.trim() ||
          typeof entry.movement !== "string" || !entry.movement.trim() || !Number.isFinite(entry.degrees)))) {
      return res.status(400).json({ error: "Each range-of-motion entry needs a joint, movement and numeric degrees" });
    }

    const assessment = await prisma.orthoAssessment.upsert({
      where: { encounterId },
      update: {
        rangeOfMotionData, gaitDescription, jointStabilityFindings, specialTestsPerformed, findingsNotes,
        recordedById: req.user!.id,
        recordedAt: new Date(),
      },
      create: {
        encounterId,
        rangeOfMotionData, gaitDescription, jointStabilityFindings, specialTestsPerformed, findingsNotes,
        recordedById: req.user!.id,
      },
    });
    return res.status(201).json(assessment);
  } catch (error) {
    next(error);
  }
});

export default router;
