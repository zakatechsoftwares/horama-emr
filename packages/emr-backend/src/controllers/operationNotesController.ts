import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/operation-notes/patient/:patientId
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  try {
    const notes = await prisma.operationNote.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        periOperativeNurse: { select: { firstName: true, lastName: true } },
        encounter: {
          select: {
            managementPlan: true,
            prescriptions: {
              include: {
                lines: { include: { drugItem: true } }
              }
            }
          }
        }
      }
    });
    return res.json(notes);
  } catch (err) {
    console.error("Error fetching operation notes:", err);
    return res.status(500).json({ error: "Failed to fetch operation notes" });
  }
});

// GET /api/operation-notes/:id
router.get("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const note = await prisma.operationNote.findUniqueOrThrow({
      where: { id: req.params.id as string },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        periOperativeNurse: { select: { firstName: true, lastName: true } },
      }
    });
    return res.json(note);
  } catch (err) {
    return res.status(404).json({ error: "Operation note not found" });
  }
});

// POST /api/operation-notes
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        patientId,
        admissionId,
        encounterId,
        surgeon,
        anaesthetist,
        assistant,
        periOperativeNurseId,
        preOpDiagnosis,
        postOpDiagnosis,
        procedure,
        anaesthesiaType,
        findings,
        procedureDetails,
        specimenSample,
        estimatedBloodLossMl,
      } = req.body;

      if (!patientId || !surgeon || !preOpDiagnosis || !postOpDiagnosis || !procedure || !findings || !procedureDetails) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      const note = await prisma.operationNote.create({
        data: {
          patientId,
          admissionId,
          encounterId,
          surgeon,
          anaesthetist,
          assistant,
          periOperativeNurseId,
          preOpDiagnosis,
          postOpDiagnosis,
          procedure,
          anaesthesiaType,
          findings,
          procedureDetails,
          specimenSample,
          estimatedBloodLossMl: estimatedBloodLossMl ? Number(estimatedBloodLossMl) : null,
          createdById: req.user!.id,
        },
      });

      return res.status(201).json(note);
    } catch (err) {
      console.error("Error creating operation note:", err);
      return res.status(500).json({ error: "Failed to create operation note" });
    }
  }
);

export default router;
