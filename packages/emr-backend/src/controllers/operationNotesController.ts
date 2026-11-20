import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { uploadToDrive } from "../services/driveService";

const router = Router();
router.use(authenticate);

const IMAGES_INCLUDE = { images: { orderBy: { createdAt: "asc" as const }, include: { uploadedBy: { select: { firstName: true, lastName: true } } } } };

// GET /api/operation-notes/patient/:patientId
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  try {
    const notes = await prisma.operationNote.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        periOperativeNurse: { select: { firstName: true, lastName: true } },
        // Set only when the note was recorded from the theatre queue — lets the
        // ward show it as the theatre's note rather than one of its own.
        theaterCase: { select: { id: true, procedureName: true, status: true } },
        encounter: {
          select: {
            consultationType: true,
            managementPlan: true,
            prescriptions: {
              include: {
                lines: { include: { drugItem: true } }
              }
            }
          }
        },
        ...IMAGES_INCLUDE,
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
        ...IMAGES_INCLUDE,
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

// POST /api/operation-notes/:id/images — attach a surgical photo/finding image to
// an existing operative note. Mirrors patientDocumentsController's upload-with-
// fallback pattern: tries the configured file store first, falls back to storing
// the image as a data URI directly if that isn't set up.
router.post(
  "/:id/images",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const note = await prisma.operationNote.findUnique({ where: { id: req.params.id as string } });
      if (!note) return res.status(404).json({ error: "Operation note not found" });

      const { base64Data, mimeType, filename, caption } = req.body;
      if (!base64Data) return res.status(400).json({ error: "base64Data is required" });

      const nameToUse = filename || `op_note_image_${Date.now()}.jpg`;

      let fileUrl = "";
      try {
        fileUrl = await uploadToDrive(base64Data, mimeType || "image/jpeg", nameToUse);
      } catch (e: any) {
        console.warn("Drive upload fallback to data URI:", e.message);
        fileUrl = base64Data.startsWith("data:") ? base64Data : `data:${mimeType || "image/jpeg"};base64,${base64Data}`;
      }

      const image = await prisma.operationNoteImage.create({
        data: {
          operationNoteId: note.id,
          fileUrl,
          mimeType: mimeType || "image/jpeg",
          caption: caption || null,
          uploadedById: req.user!.id,
        },
        include: { uploadedBy: { select: { firstName: true, lastName: true } } },
      });

      return res.status(201).json(image);
    } catch (err: any) {
      console.error("Error uploading operation note image:", err);
      return res.status(500).json({ error: err.message || "Failed to upload image" });
    }
  }
);

// DELETE /api/operation-notes/:id/images/:imageId — remove a mistakenly attached image.
router.delete(
  "/:id/images/:imageId",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const image = await prisma.operationNoteImage.findFirst({
        where: { id: req.params.imageId as string, operationNoteId: req.params.id as string },
      });
      if (!image) return res.status(404).json({ error: "Image not found" });

      await prisma.operationNoteImage.delete({ where: { id: image.id } });
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: "Failed to delete image" });
    }
  }
);

export default router;
