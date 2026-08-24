import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// POST /api/vitals — nurse records vitals
router.post(
  "/",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const {
      visitId,
      temperature, bloodPressureSystolic, bloodPressureDiastolic,
      pulseRate, respiratoryRate, spo2, weight, height,
      painScore, gcs, bloodGlucose, notes,
      urinalysis, urinalysisProtein, urinalysisGlucose,
    } = req.body;

    if (!visitId) return res.status(400).json({ error: "visitId required" });

    if (
      temperature === undefined || temperature === null ||
      weight === undefined || weight === null ||
      height === undefined || height === null
    ) {
      return res.status(400).json({ error: "Temperature, Weight, and Height are mandatory fields" });
    }

    // Auto-calculate BMI
    const bmi = weight && height ? +(weight / (height / 100) ** 2).toFixed(1) : null;
    
    // Ensure notes is a string if provided
    const notesStr = notes !== undefined && notes !== null ? String(notes) : null;
    const urinalysisStr = urinalysis !== undefined && urinalysis !== null ? String(urinalysis) : null;
    const urinalysisProteinStr = urinalysisProtein !== undefined && urinalysisProtein !== null ? String(urinalysisProtein) : null;
    const urinalysisGlucoseStr = urinalysisGlucose !== undefined && urinalysisGlucose !== null ? String(urinalysisGlucose) : null;

    const vitals = await (prisma.vitalSigns as any).upsert({
      where: { visitId },
      update: {
        temperature, bloodPressureSystolic, bloodPressureDiastolic,
        pulseRate, respiratoryRate, spo2, weight, height, bmi,
        painScore, gcs, bloodGlucose, notes: notesStr,
        urinalysis: urinalysisStr, urinalysisProtein: urinalysisProteinStr, urinalysisGlucose: urinalysisGlucoseStr,
        recordedById: req.user!.id,
      },
      create: {
        visitId,
        recordedById: req.user!.id,
        temperature, bloodPressureSystolic, bloodPressureDiastolic,
        pulseRate, respiratoryRate, spo2, weight, height, bmi,
        painScore, gcs, bloodGlucose, notes: notesStr,
        urinalysis: urinalysisStr, urinalysisProtein: urinalysisProteinStr, urinalysisGlucose: urinalysisGlucoseStr,
      },
    });

    // Move patient to doctor's queue
    await prisma.visit.update({
      where: { id: visitId },
      data: { status: "WAITING_DOCTOR" },
    });

    const visit = await prisma.visit.findUnique({
      where: { id: visitId },
      include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } },
    });

    // Only the doctor has a new task here — the nurse who just recorded these
    // vitals doesn't need to be told to act on their own patient.
    await notifyRoles(
      [UserRole.DOCTOR],
      NotificationType.QUEUE_UPDATE,
      "Patient Ready for Consultation",
      `${visit?.patient?.firstName ?? "A patient"} ${visit?.patient?.lastName ?? ""} has had vitals recorded and is ready.`.trim(),
      { action: "VITALS_RECORDED", visitId, patient: visit?.patient }
    );

    return res.status(201).json(vitals);
  }
);

// GET /api/vitals/patient/:patientId/latest
router.get("/patient/:patientId/latest", async (req: AuthRequest, res: Response) => {
  const vitals = await prisma.vitalSigns.findFirst({
    where: { visit: { patientId: (req.params.patientId as string) } },
    orderBy: { recordedAt: "desc" },
    include: { recordedBy: { select: { firstName: true, lastName: true } } }
  });
  return res.json(vitals || null);
});

// GET /api/vitals/:visitId
router.get("/:visitId", async (req: AuthRequest, res: Response) => {
  const vitals = await prisma.vitalSigns.findUnique({
    where: { visitId: (req.params.visitId as string) },
  });
  if (!vitals) return res.status(404).json({ error: "Vitals not found" });
  return res.json(vitals);
});

export default router;
