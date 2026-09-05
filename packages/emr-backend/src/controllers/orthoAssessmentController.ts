import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/ortho-assessments/:encounterId
router.get("/:encounterId", async (req: AuthRequest, res: Response) => {
  const assessment = await prisma.orthoAssessment.findUnique({
    where: { encounterId: req.params.encounterId as string },
  });
  if (!assessment) return res.status(404).json({ error: "Ortho assessment not found" });
  return res.json(assessment);
});

// POST /api/ortho-assessments — upsert-by-encounterId, mirroring vitalsController's pattern
router.post("/", authorize(UserRole.DOCTOR), async (req: AuthRequest, res: Response) => {
  const {
    encounterId, rangeOfMotionData, gaitDescription,
    jointStabilityFindings, specialTestsPerformed, findingsNotes,
  } = req.body;

  if (!encounterId) return res.status(400).json({ error: "encounterId required" });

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
});

export default router;
