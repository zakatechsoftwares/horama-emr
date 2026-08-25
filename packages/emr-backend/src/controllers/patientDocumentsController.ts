import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { uploadToDrive } from "../services/driveService";

const router = Router();
router.use(authenticate);

// GET /api/patient-documents/patient/:patientId — list documents for a patient
// (e.g. a scanned legacy paper chart digitized at registration)
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  try {
    const documents = await prisma.patientDocument.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { createdAt: "desc" },
      include: { uploadedBy: { select: { firstName: true, lastName: true } } },
    });
    return res.json(documents);
  } catch (err) {
    console.error("Error fetching patient documents:", err);
    return res.status(500).json({ error: "Failed to fetch documents" });
  }
});

// POST /api/patient-documents — upload a scanned document for a patient
router.post(
  "/",
  authorize(UserRole.RECEPTIONIST, UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientId, title, notes, base64Data, mimeType, filename } = req.body;
      if (!patientId || !title || !base64Data) {
        return res.status(400).json({ error: "patientId, title, and base64Data are required" });
      }

      const patient = await prisma.patient.findUnique({ where: { id: patientId } });
      if (!patient) return res.status(404).json({ error: "Patient not found" });

      const nameToUse = filename || `document_${Date.now()}.pdf`;

      let fileUrl = "";
      try {
        fileUrl = await uploadToDrive(base64Data, mimeType || "application/pdf", nameToUse);
      } catch (e: any) {
        console.warn("Drive upload fallback to data URI:", e.message);
        fileUrl = base64Data.startsWith("data:") ? base64Data : `data:${mimeType || "application/pdf"};base64,${base64Data}`;
      }

      const document = await prisma.patientDocument.create({
        data: {
          patientId,
          title,
          notes: notes || null,
          fileUrl,
          mimeType: mimeType || "application/pdf",
          uploadedById: req.user!.id,
        },
        include: { uploadedBy: { select: { firstName: true, lastName: true } } },
      });

      return res.status(201).json(document);
    } catch (err: any) {
      console.error("Error uploading patient document:", err);
      return res.status(500).json({ error: err.message || "Failed to upload document" });
    }
  }
);

// DELETE /api/patient-documents/:id — remove a document
router.delete("/:id", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.patientDocument.delete({ where: { id: req.params.id as string } });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: "Failed to delete document" });
  }
});

export default router;
