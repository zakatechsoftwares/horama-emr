import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, ageParts, calculatePews, isAvpu, isPaediatric } from "@emr/shared";
import { maternalStatus } from "../lib/maternalStatus";

const router = Router();
router.use(authenticate);

// GET /api/vitals/meows-status/:patientId — is this woman pregnant or up to 42 days postnatal (MEOWS applies)?
router.get(
  "/meows-status/:patientId",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    res.json(await maternalStatus(req.params.patientId as string));
  }
);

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
      headCircumference, muac, pews, avpu,
    } = req.body;

    if (!visitId) return res.status(400).json({ error: "visitId required" });
    if (avpu !== undefined && avpu !== null && avpu !== "" && !isAvpu(avpu)) {
      return res.status(400).json({ error: "Consciousness must be A, V, P or U" });
    }

    if (
      temperature === undefined || temperature === null ||
      weight === undefined || weight === null ||
      height === undefined || height === null
    ) {
      return res.status(400).json({ error: "Temperature, Weight, and Height are mandatory fields" });
    }

    // Children (under 16): the PEWS observations are required, and head
    // circumference under 2 years; the PEWS total is worked out here, not trusted
    // from the browser.
    const visitRow = await prisma.visit.findUnique({ where: { id: visitId }, select: { patient: { select: { dob: true } } } });
    const dob = visitRow?.patient?.dob ?? null;
    let pewsData: any = undefined;
    let pewsScore: number | null | undefined = undefined;
    if (isPaediatric(dob)) {
      const age = ageParts(dob)!;
      if (age.totalMonths < 24 && (headCircumference === undefined || headCircumference === null || headCircumference === "")) {
        return res.status(400).json({ error: "Head circumference is required for children under 2 years" });
      }
      const result = calculatePews(pews || {}, { pulseRate, respiratoryRate }, dob);
      if (!result.complete) {
        return res.status(400).json({ error: "Complete the PEWS observations (behaviour, skin colour, capillary refill, breathing effort, oxygen) for this child" });
      }
      pewsData = {
        behaviour: pews.behaviour, skinColour: pews.skinColour, capillaryRefill: pews.capillaryRefill,
        respiratoryEffort: pews.respiratoryEffort, oxygen: pews.oxygen,
        scores: { behaviour: result.behaviour, cardiovascular: result.cardiovascular, respiratory: result.respiratory },
        level: result.level,
      };
      pewsScore = result.total;
    }
    const num = (v: any) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
    const paediatricFields = {
      headCircumference: num(headCircumference),
      muac: num(muac),
      ...(pewsData !== undefined ? { pews: pewsData, pewsScore } : {}),
      // MEOWS consciousness (AVPU); the score itself is worked out from the readings (calculateMeows).
      ...(avpu !== undefined ? { avpu: isAvpu(avpu) ? avpu : null } : {}),
    };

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
        ...paediatricFields,
        recordedById: req.user!.id,
      },
      create: {
        visitId,
        recordedById: req.user!.id,
        temperature, bloodPressureSystolic, bloodPressureDiastolic,
        pulseRate, respiratoryRate, spo2, weight, height, bmi,
        painScore, gcs, bloodGlucose, notes: notesStr,
        urinalysis: urinalysisStr, urinalysisProtein: urinalysisProteinStr, urinalysisGlucose: urinalysisGlucoseStr,
        ...paediatricFields,
      },
    });

    // Move patient to doctor's queue
    await prisma.visit.update({
      where: { id: visitId },
      data: { status: "WAITING_DOCTOR" },
    });

    // No notification here: the frontend (nurse/vitals/[visitId]) always follows
    // this call with PATCH /visits/:id { status: WAITING_DOCTOR, doctorId }, which
    // is what actually has the doctorId needed to notify the right doctor rather
    // than broadcasting every vitals recording to every doctor in the hospital.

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
