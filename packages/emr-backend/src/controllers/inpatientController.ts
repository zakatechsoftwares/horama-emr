import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, NotificationType, getPacksNeeded, isPaediatric, calculatePews, calculateMeows, isAvpu } from "@emr/shared";
import { maternalStatus } from "../lib/maternalStatus";
import { notifyRoles } from "../lib/notify";
import { hasBeenChargedConsultationRecently } from "../services/invoiceService";
import { statusAfterCharge } from "../lib/invoiceStatus";

const router = Router();
router.use(authenticate);

// ─────────────────────────────────────────────────────────────────────────────
// VITALS & I/O CHARTING
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/inpatient/admissions/:id/vitals
router.get(
  "/admissions/:id/vitals",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admissionId = req.params.id as string;
    const vitals = await prisma.inpatientVitals.findMany({
      where: { admissionId },
      orderBy: { recordedAt: "desc" },
      include: {
        recordedBy: { select: { firstName: true, lastName: true, role: true } },
      },
    });
    return res.json(vitals);
  }
);

// POST /api/inpatient/admissions/:id/vitals
router.post(
  "/admissions/:id/vitals",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admissionId = req.params.id as string;
    const {
      temperature, bloodPressureSystolic, bloodPressureDiastolic,
      pulseRate, respiratoryRate, spo2, painScore, gcs, bloodGlucose,
      oralFluid, ivFluid, urineOutput, drainOutput, bowels, fetalHeartRate, notes, pews, avpu,
      weight, height, muac
    } = req.body;
    // Child growth measurements: optional, but must be sensible numbers when given.
    const growth: Record<string, number | null> = {};
    for (const [key, value, min, max, label] of [["weight", weight, 0.3, 300, "Weight (kg)"], ["height", height, 20, 250, "Length / height (cm)"], ["muac", muac, 5, 60, "MUAC (cm)"]] as const) {
      if (value === undefined || value === null || value === "") continue;
      const n = Number(value);
      if (!Number.isFinite(n) || n < min || n > max) return res.status(400).json({ error: `${label} should be between ${min} and ${max}` });
      growth[key] = n;
    }
    if (avpu !== undefined && avpu !== null && avpu !== "" && !isAvpu(avpu)) {
      return res.status(400).json({ error: "Consciousness must be A, V, P or U" });
    }

    // Children (under 16): an entry with heart or breathing rate is a set of
    // observations, so the PEWS observations are required and the score is worked out
    // here. A score of 5+ (urgent review) alerts the doctors. Entries with only fluid
    // balance / bowels / notes don't need PEWS.
    const admission = await prisma.admission.findUnique({
      where: { id: admissionId },
      select: { admittedById: true, patientId: true, patient: { select: { firstName: true, lastName: true, hospitalNumber: true, dob: true } }, ward: { select: { name: true } }, bed: { select: { bedNo: true } } },
    });
    if (!admission) return res.status(404).json({ error: "Admission not found" });
    let pewsData: any = undefined;
    let pewsScore: number | undefined = undefined;
    const isObsSet = (pulseRate != null && pulseRate !== "") || (respiratoryRate != null && respiratoryRate !== "");
    if (isPaediatric(admission.patient.dob) && isObsSet) {
      const result = calculatePews(pews || {}, { pulseRate, respiratoryRate }, admission.patient.dob);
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

    const vitals = await prisma.inpatientVitals.create({
      data: {
        admissionId,
        recordedById: req.user!.id,
        temperature, bloodPressureSystolic, bloodPressureDiastolic,
        pulseRate, respiratoryRate, spo2, painScore, gcs, bloodGlucose,
        oralFluid, ivFluid, urineOutput, drainOutput, bowels, fetalHeartRate, notes,
        ...growth,
        ...(pewsData !== undefined ? { pews: pewsData, pewsScore } : {}),
        ...(avpu !== undefined ? { avpu: isAvpu(avpu) ? avpu : null } : {}),
      },
      include: {
        recordedBy: { select: { firstName: true, lastName: true } }
      }
    });

    if (pewsScore != null && pewsScore >= 5) {
      const p = admission.patient;
      const where = [admission.ward?.name, admission.bed ? `bed ${admission.bed.bedNo}` : null].filter(Boolean).join(", ");
      const title = `URGENT: PEWS ${pewsScore} — ${p.firstName} ${p.lastName}`;
      const message = `${p.firstName} ${p.lastName} (${p.hospitalNumber})${where ? `, ${where}` : ""} has a Paediatric Early Warning Score of ${pewsScore}/9. Urgent medical review needed.`;
      const payload = { admissionId, pewsScore, type: "PEWS_ALERT" };
      try {
        await notifyRoles([UserRole.DOCTOR], NotificationType.GENERAL, title, message, payload);
      } catch (err) {
        console.error("PEWS alert failed:", err);
      }
    }

    // MEOWS: women who are pregnant or up to 42 days after birth. One red or two yellows
    // alert the doctors for urgent obstetric review.
    if (isObsSet || (bloodPressureSystolic != null && bloodPressureSystolic !== "") || (spo2 != null && spo2 !== "") || (temperature != null && temperature !== "") || isAvpu(avpu)) {
      try {
        const status = await maternalStatus(admission.patientId);
        if (status.eligible) {
          const meows = calculateMeows({ respiratoryRate, spo2, temperature, bloodPressureSystolic, bloodPressureDiastolic, pulseRate, painScore, avpu });
          if (meows.triggered) {
            const p = admission.patient;
            const where = [admission.ward?.name, admission.bed ? `bed ${admission.bed.bedNo}` : null].filter(Boolean).join(", ");
            const list = meows.findings.map(f => `${f.parameter} ${f.value} (${f.zone === "RED" ? "red" : "yellow"})`).join(", ");
            await notifyRoles([UserRole.DOCTOR], NotificationType.GENERAL,
              `URGENT: MEOWS trigger — ${p.firstName} ${p.lastName}`,
              `${p.firstName} ${p.lastName} (${p.hospitalNumber})${where ? `, ${where}` : ""} has triggered MEOWS: ${list}. Urgent obstetric review needed.`,
              { admissionId, type: "MEOWS_ALERT", reds: meows.reds, yellows: meows.yellows });
          }
        }
      } catch (err) {
        console.error("MEOWS alert failed:", err);
      }
    }

    return res.status(201).json(vitals);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// WARD ROUNDS
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/inpatient/admissions/:id/ward-rounds
router.get(
  "/admissions/:id/ward-rounds",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });
    
    const rounds = await prisma.encounter.findMany({
      where: {
        admissionId: admission.id,
        type: "INPATIENT",
        status: { in: ["SUBMITTED", "LOCKED"] }
      },
      orderBy: { createdAt: "desc" },
      include: {
        doctor: { select: { firstName: true, lastName: true } },
        investigations: { include: { service: true } },
        prescriptions: { include: { lines: { include: { drugItem: true } } } },
      },
    });
    
    // Map encounters back to WardRound shape for frontend compatibility
    const mapped = rounds.map(enc => ({
      id: enc.id,
      encounterId: admission.encounterId,
      doctorId: enc.doctorId,
      reviewType: enc.consultationType || "Ward Round",
      ward: enc.consultationPlace,
      consultant: enc.consultant,
      intervalHistory: enc.historyOfPresentingComplaint,
      currentSymptoms: enc.presentingComplaints,
      fluidBalance: enc.fluidBalance,
      intervalEvents: enc.intervalEvents,
      reviewOfSystems: enc.reviewOfSystems,
      vitalSigns: enc.generalExamination ? (enc.generalExamination as any).vitals : null,
      generalAppearance: enc.generalExamination ? (enc.generalExamination as any).appearance : null,
      cardiovascularExam: enc.cardiovascularExam,
      respiratoryExam: enc.respiratoryExam,
      abdominalExam: enc.abdominalExam,
      neurologicalExam: enc.neurologicalExam,
      musculoskeletalExam: enc.musculoskeletalExam,
      obGynExam: enc.obGynExam,
      problemList: enc.problemList,
      plan: enc.managementPlan,
      procedures: enc.procedures,
      clinicalSummary: enc.differentialDiagnoses && Array.isArray(enc.differentialDiagnoses) && (enc.differentialDiagnoses as string[]).length > 0 ? "Differentials: " + (enc.differentialDiagnoses as string[]).join(", ") : null,
      status: enc.status,
      createdAt: enc.createdAt,
      updatedAt: enc.updatedAt,
      doctor: enc.doctor,
      investigations: enc.investigations,
      prescriptions: enc.prescriptions,
    }));
    
    return res.json(mapped);
  }
);

// GET /api/inpatient/admissions/:id/ward-rounds/draft
router.get(
  "/admissions/:id/ward-rounds/draft",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });
    const draft = await prisma.encounter.findFirst({
      where: {
        admissionId: admission.id,
        type: "INPATIENT",
        doctorId: req.user!.id,
        status: "DRAFT"
      },
      include: {
        doctor: { select: { id: true, firstName: true, lastName: true } }
      }
    });
    
    if (!draft) return res.json(null);
    
    return res.json({
      id: draft.id,
      encounterId: admission.encounterId,
      doctorId: draft.doctorId,
      reviewType: draft.consultationType,
      ward: draft.consultationPlace,
      consultant: draft.consultant,
      intervalHistory: draft.historyOfPresentingComplaint,
      currentSymptoms: draft.presentingComplaints,
      fluidBalance: draft.fluidBalance,
      intervalEvents: draft.intervalEvents,
      reviewOfSystems: draft.reviewOfSystems,
      vitalSigns: draft.generalExamination ? (draft.generalExamination as any).vitals : null,
      generalAppearance: draft.generalExamination ? (draft.generalExamination as any).appearance : null,
      cardiovascularExam: draft.cardiovascularExam,
      respiratoryExam: draft.respiratoryExam,
      abdominalExam: draft.abdominalExam,
      neurologicalExam: draft.neurologicalExam,
      musculoskeletalExam: draft.musculoskeletalExam,
      obGynExam: draft.obGynExam,
      problemList: draft.problemList,
      plan: draft.managementPlan,
      procedures: draft.procedures,
      clinicalSummary: draft.differentialDiagnoses && Array.isArray(draft.differentialDiagnoses) && (draft.differentialDiagnoses as string[]).length > 0 ? "Differentials: " + (draft.differentialDiagnoses as string[]).join(", ") : null,
      // We read them back from initialInvestigations where we stored them
      draftPrescriptions: draft.initialInvestigations ? (draft.initialInvestigations as any).prescriptions || [] : [],
      draftInvestigations: draft.initialInvestigations ? (draft.initialInvestigations as any).investigations || [] : [],
      doctor: draft.doctor
    });
  }
);

// POST /api/inpatient/admissions/:id/ward-rounds/draft
router.post(
  "/admissions/:id/ward-rounds/draft",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });

    const {
      reviewType, ward, consultant, intervalHistory,
      clinicalSummary, problemList, assessment, plan,
      reviewOfSystems, vitalSigns, generalAppearance,
      cardiovascularExam, respiratoryExam, abdominalExam,
      neurologicalExam, musculoskeletalExam, obGynExam,
      procedures, draftPrescriptions, draftInvestigations, currentSymptoms
    } = req.body;

    // Delete existing draft ward round first
    await prisma.encounter.deleteMany({
      where: {
        admissionId: admission.id,
        doctorId: req.user!.id,
        type: "INPATIENT",
        status: "DRAFT"
      }
    });
    
    let managementPlan: string | null = plan ? plan : null;

    let generalExamination: any = {};
    if (generalAppearance) generalExamination.appearance = generalAppearance;
    if (vitalSigns) generalExamination.vitals = vitalSigns;
    if (Object.keys(generalExamination).length === 0) generalExamination = undefined;

    const round = await prisma.encounter.create({
      data: {
        patientId: admission.patientId,
        admissionId: admission.id,
        doctorId: req.user!.id,
        createdById: req.user!.id,
        type: "INPATIENT",
        consultationPlace: "INPATIENT_WARD",
        status: "DRAFT",
        consultationType: reviewType || "Ward Round",
        consultant,
        presentingComplaints: currentSymptoms || null,
        historyOfPresentingComplaint: intervalHistory,
        managementPlan,
        problemList,
        reviewOfSystems,
        generalExamination,
        cardiovascularExam,
        respiratoryExam,
        abdominalExam,
        neurologicalExam,
        musculoskeletalExam,
        obGynExam,
        procedures: procedures || null,
        differentialDiagnoses: clinicalSummary ? clinicalSummary.replace("Differentials: ", "").split(", ").filter(Boolean) : null,
        // Hack: temporarily store draft prescriptions in initialInvestigations field for draft phase
        initialInvestigations: draftPrescriptions || draftInvestigations ? { prescriptions: draftPrescriptions, investigations: draftInvestigations } : undefined
      },
      include: {
        doctor: { select: { firstName: true, lastName: true } }
      }
    });

    return res.status(201).json(round);
  }
);

// POST /api/inpatient/admissions/:id/ward-rounds
router.post(
  "/admissions/:id/ward-rounds",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });

    const {
      reviewType, ward, consultant, intervalHistory,
      clinicalSummary, problemList, assessment, plan,
      reviewOfSystems, vitalSigns, generalAppearance,
      cardiovascularExam, respiratoryExam, abdominalExam,
      neurologicalExam, musculoskeletalExam, obGynExam,
      procedures, currentSymptoms
    } = req.body;

    // Delete existing draft ward round first
    await prisma.encounter.deleteMany({
      where: {
        admissionId: admission.id,
        doctorId: req.user!.id,
        type: "INPATIENT",
        status: "DRAFT"
      }
    });
    
    let managementPlan: string | null = plan ? plan : null;

    let generalExamination: any = {};
    if (generalAppearance) generalExamination.appearance = generalAppearance;
    if (vitalSigns) generalExamination.vitals = vitalSigns;
    if (Object.keys(generalExamination).length === 0) generalExamination = undefined;

    const round = await prisma.encounter.create({
      data: {
        patientId: admission.patientId,
        admissionId: admission.id,
        doctorId: req.user!.id,
        createdById: req.user!.id,
        type: "INPATIENT",
        consultationPlace: "INPATIENT_WARD",
        status: "SUBMITTED",
        submittedAt: new Date(),
        consultationType: reviewType || "Ward Round",
        consultant,
        presentingComplaints: currentSymptoms || null,
        historyOfPresentingComplaint: intervalHistory,
        managementPlan,
        problemList,
        reviewOfSystems,
        generalExamination,
        cardiovascularExam,
        respiratoryExam,
        abdominalExam,
        neurologicalExam,
        musculoskeletalExam,
        obGynExam,
        procedures: procedures || null,
        differentialDiagnoses: clinicalSummary ? clinicalSummary.replace("Differentials: ", "").split(", ").filter(Boolean) : null
      },
      include: {
        doctor: { select: { firstName: true, lastName: true } }
      }
    });

    // Add ward round service charge to the autogenerated invoice
    if (reviewType) {
      const isRecentlyCharged = await hasBeenChargedConsultationRecently(admission.patientId);
      if (!isRecentlyCharged) {
        let service = await prisma.service.findFirst({
          where: { id: reviewType, category: "CONSULTATION" }
        });
        if (!service) {
          service = await prisma.service.findFirst({
            where: { code: reviewType, category: "CONSULTATION" }
          });
        }
        if (!service) {
          service = await prisma.service.findFirst({
            where: { name: { contains: reviewType, mode: "insensitive" }, category: "CONSULTATION" }
          });
        }

        if (service) {
          const invoice = await prisma.invoice.findUnique({
            where: { encounterId: admission.encounterId }
          });

          if (invoice) {
            await prisma.invoiceLine.create({
              data: {
                invoiceId: invoice.id,
                serviceId: service.id,
                description: `${service.name} (Progress Note)`,
                quantity: 1,
                unitPrice: service.price,
                totalPrice: service.price
              }
            });

            // Recalculate invoice totals
            const { recalculateInsuranceInvoice } = await import("../services/invoiceService");
            if (invoice.paymentType === "INSURANCE") {
              await recalculateInsuranceInvoice(invoice.id);
            } else {
              const newTotal = Number(invoice.totalAmount) + Number(service.price);
              const newNet = Math.max(0, newTotal - Number(invoice.discount));
              const newBalance = Math.max(0, newNet - Number(invoice.paidAmount));
              await prisma.invoice.update({
                where: { id: invoice.id },
                data: {
                  totalAmount: newTotal,
                  netAmount: newNet,
                  balanceDue: newBalance,
                  // Reopens an invoice that was PAID (e.g. created free) now that
                  // there's money owed, and flags a cleared one to the cashier —
                  // same convention as the ward-days recalculation below.
                  status: statusAfterCharge(newBalance, Number(invoice.paidAmount), invoice.status),
                  hasUnclearedAddition: (invoice.isClearedToQueue || invoice.isClearedForInpatient) && newBalance > 0 && invoice.paymentType !== "FAMILY_DEFERRED",
                }
              });
            }
          }
        }
      }
    }

    return res.status(201).json(round);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// MEDICATION ADMINISTRATION RECORD (MAR)
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/inpatient/admissions/:id/prescriptions
// Fetches active prescriptions for the admission with their administration history
router.get(
  "/admissions/:id/prescriptions",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.PHARMACIST, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });

    const prescriptions = await prisma.prescription.findMany({
      where: { 
        OR: [
          { encounterId: admission.encounterId },
          { encounter: { admissionId: admission.id } }
        ]
      },
      include: {
        doctor: { select: { firstName: true, lastName: true } },
        encounter: {
          include: {
            invoice: {
              include: { lines: { include: { hmoAuthorization: true } } }
            }
          }
        },
        lines: {
          include: {
            dispenses: {
              orderBy: { dispensedAt: "desc" },
              take: 1
            },
            administrations: {
              orderBy: { administeredAt: "desc" },
              include: { administeredBy: { select: { firstName: true, lastName: true } } }
            },
            drugItem: { select: { form: true, genericName: true, brandName: true, strength: true } },
            ivFluidAdministrations: {
              where: { admissionId: admission.id },
              orderBy: { startedAt: "desc" },
              include: {
                startedBy: { select: { firstName: true, lastName: true } },
                stoppedBy: { select: { firstName: true, lastName: true } },
                changes: { orderBy: { changedAt: "asc" }, include: { changedBy: { select: { firstName: true, lastName: true } } } },
              }
            }
          }
        }
      },
      orderBy: { createdAt: "desc" }
    });

    const filteredPrescriptions = prescriptions.reduce((acc: any[], prescription) => {
      if (prescription.encounter?.status === "DRAFT") return acc;
      
      // Every line is returned, including ones pharmacy hasn't dispensed yet (PENDING) —
      // the drug chart shows those greyed out as "Awaiting pharmacy" so the nurse can
      // see what's coming, and POST /mar/:prescriptionLineId refuses to record a dose
      // against them.
      if (prescription.lines.length > 0) {
        acc.push(prescription);
      }

      return acc;
    }, []);

    const final = filteredPrescriptions.map(p => {
      const { encounter, ...rest } = p;
      const { invoice, ...encounterRest } = encounter as any;
      return { ...rest, encounter: encounterRest };
    });

    return res.json(final);
  }
);

// PATCH /api/inpatient/admissions/:id/prescriptions/lines/:lineId
// Allows doctors to edit dose, discontinue, or recommence a drug
router.patch(
  "/admissions/:id/prescriptions/lines/:lineId",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { action, newDose } = req.body;
    const lineId = req.params.lineId as string;

    const line = await prisma.prescriptionLine.findUniqueOrThrow({ where: { id: lineId }, include: { drugItem: true } });

    if (action === "EDIT") {
      const { newDose, newFrequency, newDuration } = req.body;
      const editNote = `(Edited by Dr. ${req.user!.name} on ${new Date().toLocaleString()})`;
      const updatedLine = await prisma.prescriptionLine.update({
        where: { id: lineId },
        data: { 
          dose: newDose || line.dose,
          frequency: newFrequency || line.frequency,
          duration: newDuration || line.duration,
          notes: line.notes ? line.notes + " | " + editNote : editNote 
        }
      });
      return res.json(updatedLine);
    } else if (action === "DISCONTINUE") {
      const discNote = `(Discontinued by Dr. ${req.user!.name} on ${new Date().toLocaleString()})`;
      const updatedLine = await prisma.prescriptionLine.update({
        where: { id: lineId },
        data: { status: "CANCELLED", notes: line.notes ? line.notes + " | " + discNote : discNote }
      });
      return res.json(updatedLine);
    } else if (action === "RECOMMENCE") {
      // line.quantity is atomic (tablets); dispensedQty is whole-pack counts — see
      // getPacksNeeded in @emr/shared.
      const packsNeeded = getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null);
      const newStatus = line.dispensedQty >= packsNeeded ? "DISPENSED" : (line.dispensedQty > 0 ? "PARTIAL" : "PENDING");
      const recNote = `(Recommenced by Dr. ${req.user!.name} on ${new Date().toLocaleString()})`;
      const updatedLine = await prisma.prescriptionLine.update({
        where: { id: lineId },
        data: { status: newStatus, notes: line.notes ? line.notes + " | " + recNote : recNote }
      });
      return res.json(updatedLine);
    } else if (action === "ADD_COMMENT") {
      const { comment } = req.body;
      if (!comment) return res.status(400).json({ error: "comment is required" });
      const nurseNote = `(Note by Nurse ${req.user!.name} on ${new Date().toLocaleString()}: ${comment})`;
      const updatedLine = await prisma.prescriptionLine.update({
        where: { id: lineId },
        data: { notes: line.notes ? line.notes + " | " + nurseNote : nurseNote }
      });
      return res.json(updatedLine);
    }

    return res.status(400).json({ error: "Invalid action" });
  }
);

// POST /api/inpatient/mar/:prescriptionLineId
router.post(
  "/mar/:prescriptionLineId",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { status, notes } = req.body;

    const line = await prisma.prescriptionLine.findUnique({
      where: { id: req.params.prescriptionLineId as string },
      select: { status: true },
    });
    if (!line) return res.status(404).json({ error: "Prescription line not found" });
    if (line.status === "PENDING") {
      return res.status(409).json({ error: "This drug hasn't been dispensed by pharmacy yet, so a dose can't be recorded" });
    }
    if (line.status === "CANCELLED") {
      return res.status(409).json({ error: "This drug has been discontinued" });
    }

    const admin = await prisma.medicationAdministration.create({
      data: {
        prescriptionLineId: req.params.prescriptionLineId as string,
        administeredById: req.user!.id,
        status: status || "GIVEN",
        notes
      },
      include: {
        administeredBy: { select: { firstName: true, lastName: true } }
      }
    });

    return res.status(201).json(admin);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// IV FLUIDS — one record per bag/run against an IV fluid PrescriptionLine: when it
// was hung, the rate in drops per minute, and when it finished or was stopped.
// ─────────────────────────────────────────────────────────────────────────────

// POST /api/inpatient/admissions/:id/iv-fluids/:prescriptionLineId — hang a new bag
router.post(
  "/admissions/:id/iv-fluids/:prescriptionLineId",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { dropsPerMinute, volumeMl, notes } = req.body;
    const startRate = dropsPerMinute != null && dropsPerMinute !== "" ? Math.round(Number(dropsPerMinute)) : null;
    if (startRate != null && !(startRate >= 0 && startRate <= 500)) return res.status(400).json({ error: "Drops per minute should be 0–500" });
    const volume = volumeMl != null && volumeMl !== "" ? Number(volumeMl) : null;
    if (volume != null && (!Number.isFinite(volume) || volume <= 0)) return res.status(400).json({ error: "Enter a valid fluid volume" });

    try {
      const result = await prisma.$transaction(async (tx) => {
        const admission = await tx.admission.findUnique({
          where: { id: req.params.id as string }, select: { id: true, patientId: true, encounterId: true, status: true },
        });
        if (!admission) return { status: 404, body: { error: "Admission not found" } };
        if (admission.status === "DISCHARGED") return { status: 409, body: { error: "This patient has been discharged" } };
        // Match the same admission prescription scope used by the chart.
        const line = await tx.prescriptionLine.findFirst({
          where: {
            id: req.params.prescriptionLineId as string,
            prescription: {
              patientId: admission.patientId,
              OR: [{ encounterId: admission.encounterId }, { encounter: { admissionId: admission.id } }],
              encounter: { status: { not: "DRAFT" } },
            },
          },
          select: { status: true },
        });
        if (!line) return { status: 404, body: { error: "Prescription line not found for this admission" } };
        if (line.status === "PENDING") return { status: 409, body: { error: "This fluid hasn't been dispensed by pharmacy yet" } };
        if (line.status === "CANCELLED") return { status: 409, body: { error: "This fluid has been discontinued" } };
        const startedAt = new Date();
        const admin = await tx.ivFluidAdministration.create({
          data: {
            admissionId: admission.id,
            prescriptionLineId: req.params.prescriptionLineId as string,
            startedAt, startedById: req.user!.id,
            dropsPerMinute: startRate,
            volumeMl: volume,
            notes: notes || null,
            changes: { create: { action: "START", toDropsPerMinute: startRate, changedAt: startedAt, changedById: req.user!.id } },
          },
          include: {
            startedBy: { select: { firstName: true, lastName: true } },
            stoppedBy: { select: { firstName: true, lastName: true } },
          },
        });
        return { status: 201, body: admin };
      }, { isolationLevel: "Serializable" });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (err?.code === "P2034") return res.status(409).json({ error: "Another staff member updated this chart. Refresh and review before retrying." });
      console.error("IV fluid start failed:", err?.code || "unknown");
      return res.status(500).json({ error: "Could not start IV fluid" });
    }
  }
);

// PATCH /api/inpatient/iv-fluids/:id — change the rate, or mark finished/stopped
router.patch(
  "/iv-fluids/:id",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { dropsPerMinute, volumeMl, stop, notes, reason } = req.body;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.ivFluidAdministration.findUnique({ where: { id: req.params.id as string } });
        if (!existing) return { status: 404, body: { error: "IV fluid record not found" } };
        if (existing.stoppedAt) return { status: 409, body: { error: "This infusion has already finished" } };

        // Read and write within the same serializable transaction: the historical
        // previous rate must be from the same state that was actually changed.
        const now = new Date();
        const fromRate = existing.dropsPerMinute;
        const newRate = dropsPerMinute != null && dropsPerMinute !== "" ? Math.round(Number(dropsPerMinute)) : fromRate;
        if (newRate != null && !(newRate >= 0 && newRate <= 500)) return { status: 400, body: { error: "Drops per minute should be 0–500" } };
        if (stop && newRate !== fromRate) return { status: 400, body: { error: "Record the rate change separately before stopping the fluid" } };
        const volume = volumeMl != null && volumeMl !== "" ? Number(volumeMl) : existing.volumeMl;
        if (volumeMl != null && volumeMl !== "" && (!Number.isFinite(volume) || volume! <= 0)) return { status: 400, body: { error: "Enter a valid fluid volume" } };
        const why = typeof reason === "string" && reason.trim() ? reason.trim() : null;
        const log = stop
          ? { action: "STOP", fromDropsPerMinute: fromRate, toDropsPerMinute: 0, reason: why ?? (typeof notes === "string" && notes.trim() ? notes.trim() : null) }
          : newRate !== fromRate
            ? { action: "CHANGE", fromDropsPerMinute: fromRate, toDropsPerMinute: newRate, reason: why }
            : null;
        if (!stop && !log && (volumeMl == null || volumeMl === "") && notes === undefined) return { status: 400, body: { error: "Enter a new rate" } };
        const updated = await tx.ivFluidAdministration.update({
          where: { id: existing.id },
          data: {
            dropsPerMinute: newRate,
            volumeMl: volume,
            notes: notes !== undefined ? notes : existing.notes,
            ...(stop ? { stoppedAt: now, stoppedById: req.user!.id } : {}),
          },
          include: {
            startedBy: { select: { firstName: true, lastName: true } },
            stoppedBy: { select: { firstName: true, lastName: true } },
          },
        });
        if (log) await tx.ivFluidChange.create({ data: { administrationId: existing.id, ...log, changedAt: now, changedById: req.user!.id } });
        return { status: 200, body: updated };
      }, { isolationLevel: "Serializable" });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      if (err?.code === "P2034") return res.status(409).json({ error: "Another staff member updated this chart. Refresh and review before retrying." });
      console.error("IV fluid update failed:", err?.code || "unknown");
      return res.status(500).json({ error: "Could not update IV fluid" });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// SINGLE ADMISSION
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/inpatient/admissions/:id — the discharge and discharge-summary pages
// (and the admission dashboard) all need a single admission by id; there was no
// route serving this at all, so it 404'd every time either page tried to load.
router.get(
  "/admissions/:id",
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUnique({
      where: { id: req.params.id as string },
      include: {
        patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true, paymentType: true, phone: true } },
        ward: true,
        bed: { include: { ward: true } },
        admittedBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (!admission) return res.status(404).json({ error: "Admission not found" });
    return res.json(admission);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// DISCHARGE SUMMARY
// ─────────────────────────────────────────────────────────────────────────────

// Discharge medications (TTO) are not typed on the discharge form — they are whatever
// was prescribed in the most recent submitted ward round of this admission, so the
// doctor writes TTO as a normal prescription (billed and sent to pharmacy) and it flows
// onto the summary. Unlike GET /admissions/:id/prescriptions (dispensed lines only, for
// the MAR), this includes lines pharmacy hasn't dispensed yet: TTO is usually written
// just before discharge and collected on the way out. Discontinued lines (CANCELLED)
// and pharmacist-attached device lines are left out.
async function getDischargeMedications(admission: { id: string; encounterId: string }) {
  const prescriptions = await prisma.prescription.findMany({
    where: {
      OR: [{ encounterId: admission.encounterId }, { encounter: { admissionId: admission.id } }],
      encounter: { status: { not: "DRAFT" } },
    },
    include: {
      lines: {
        where: { status: { not: "CANCELLED" }, parentLineId: null },
        include: { _count: { select: { administrations: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // "Newly prescribed" — whatever was ordered in the latest ward round with
  // lines, same as before.
  const latest = prescriptions.find((p) => p.lines.length > 0);
  const newlyPrescribed = latest ? prescriptions.filter((p) => p.encounterId === latest.encounterId).flatMap((p) => p.lines) : [];

  // Also carry forward any drug ordered earlier in this same admission that the
  // patient hasn't finished taking (doses actually given, per the MAR, still
  // short of the total quantity ordered) — it doesn't stop just because the
  // discharging round didn't re-prescribe it.
  const stillOngoing = prescriptions
    .filter((p) => p.encounterId !== latest?.encounterId)
    .flatMap((p) => p.lines)
    .filter((l) => l._count.administrations < l.quantity);

  return [...newlyPrescribed, ...stillOngoing].map((l) => ({
    id: l.id,
    drugName: l.drugName,
    dose: l.dose,
    frequency: l.frequency,
    duration: l.duration,
    route: l.route,
    regimenStep: l.regimenStep,
    continuing: !newlyPrescribed.includes(l),
  }));
}

const formatDischargeMedication = (m: { drugName: string; dose: string; frequency: string; duration: string; regimenStep?: string | null }) =>
  `${m.drugName}${m.regimenStep ? ` [${m.regimenStep}]` : ""} - ${m.dose} ${m.frequency} (${m.duration})`;

// Investigation.result is the lab's free-text summary, filled in alongside (or instead
// of) the structured resultData — not every result template guarantees one, so fall back
// to flattening resultData.parameters (the common structured shape) when it's empty.
function formatInvestigationResultSummary(result: string | null, resultData: unknown): string {
  if (result && result.trim()) return result.trim();
  if (resultData && typeof resultData === "object" && Array.isArray((resultData as any).parameters)) {
    const parts = (resultData as any).parameters
      .filter((p: any) => p?.name)
      .map((p: any) => `${p.name}: ${p.value ?? ""}${p.unit ? ` ${p.unit}` : ""}`);
    if (parts.length > 0) return parts.join(", ");
  }
  return "See full lab report for structured result.";
}

// Every COMPLETED/PARTIAL investigation result from this admission (same "tied to this
// admission" OR as getDischargeMedications above), auto-added to the discharge summary.
// excludeIds lets the doctor drop ones they don't want carried into the printed summary —
// resolved server-side at save time so what's trusted as "the result" always comes from
// the actual Investigation record, never from client-typed text.
async function getDischargeInvestigationResults(admission: { id: string; encounterId: string }, excludeIds: string[] = []) {
  const investigations = await prisma.investigation.findMany({
    where: {
      OR: [{ encounterId: admission.encounterId }, { encounter: { admissionId: admission.id } }],
      status: { in: ["COMPLETED", "PARTIAL"] },
      id: { notIn: excludeIds },
    },
    include: { service: { select: { name: true } } },
    orderBy: { resultedAt: "asc" },
  });
  return investigations.map((i) => ({
    id: i.id,
    serviceName: i.service.name,
    summary: formatInvestigationResultSummary(i.result, i.resultData),
    resultedAt: i.resultedAt,
  }));
}

const formatInvestigationResultLine = (i: { serviceName: string; summary: string }) => `${i.serviceName} — ${i.summary}`;

// GET /api/inpatient/admissions/:id/discharge-investigations — preview for the discharge form
router.get(
  "/admissions/:id/discharge-investigations",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });
    return res.json(await getDischargeInvestigationResults(admission));
  }
);

// GET /api/inpatient/admissions/:id/discharge-medications — preview for the discharge form
router.get(
  "/admissions/:id/discharge-medications",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUniqueOrThrow({ where: { id: req.params.id as string } });
    return res.json(await getDischargeMedications(admission));
  }
);

// POST /api/inpatient/admissions/:id/discharge
router.post(
  "/admissions/:id/discharge",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { summary } = req.body;
    
    if (!summary) {
      return res.status(400).json({ error: "Discharge summary data is required" });
    }

    const admission = await prisma.admission.findUniqueOrThrow({
      where: { id: req.params.id as string },
      include: { bed: true }
    });

    if (admission.status === "DISCHARGED") {
      return res.status(400).json({ error: "Patient is already discharged" });
    }

    // TTO, investigation results and the discharging doctor are set here, never taken
    // from the client. excludedInvestigationIds is the one thing the client does
    // control — which auto-added results the doctor chose to drop — everything else
    // about "what the result actually was" is re-resolved from the Investigation
    // records themselves, not whatever the client claims.
    const { excludedInvestigationIds, ...restSummary } = summary;
    const dischargeMedications = await getDischargeMedications(admission);
    const dischargeInvestigationResults = await getDischargeInvestigationResults(
      admission,
      Array.isArray(excludedInvestigationIds) ? excludedInvestigationIds : []
    );
    const savedSummary = {
      ...restSummary,
      dischargeMedications,
      ttoMedications: dischargeMedications.map(formatDischargeMedication).join("\n"),
      dischargeInvestigationResults,
      keyInvestigations: dischargeInvestigationResults.length > 0
        ? dischargeInvestigationResults.map(formatInvestigationResultLine).join("\n")
        : (restSummary.keyInvestigations || ""),
      dischargedBy: { id: req.user!.id, name: req.user!.name, role: req.user!.role },
    };

    const txResult = await prisma.$transaction(async (tx) => {
      // 1. Update Admission status and save summary
      const updated = await tx.admission.update({
        where: { id: admission.id },
        data: {
          status: "DISCHARGED",
          dischargeDate: new Date(),
          dischargeSummary: JSON.stringify(savedSummary),
          finalDiagnosis: summary.principalDiagnosis || null
        }
      });

      // 2. Free up the bed — use the bedId as of this write, not the copy read
      // before the transaction, so a concurrent change-bed can't leave the
      // patient's new bed stuck OCCUPIED after discharge.
      if (updated.bedId) {
        await tx.bed.update({
          where: { id: updated.bedId },
          data: { status: "AVAILABLE" }
        });
      }

      // 3. Update Invoice Ward Cost based on number of days spent
      const daysSpent = Math.max(1, Math.ceil((new Date().getTime() - admission.admissionDate.getTime()) / (1000 * 60 * 60 * 24)));
      const invoice = await tx.invoice.findUnique({
        where: { encounterId: admission.encounterId },
        include: { lines: true }
      });

      let requiresInsuranceRecalc = false;

      if (invoice) {
        const admissionLine = invoice.lines.find(l => l.description.startsWith("Admission Fee"));
        if (admissionLine && admissionLine.quantity !== daysSpent) {
          const oldLineTotal = Number(admissionLine.totalPrice);
          const newLineTotal = Number(admissionLine.unitPrice) * daysSpent;
          
          await tx.invoiceLine.update({
            where: { id: admissionLine.id },
            data: {
              quantity: daysSpent,
              totalPrice: newLineTotal
            }
          });

          if (invoice.paymentType !== "INSURANCE") {
            const difference = newLineTotal - oldLineTotal;
            const newTotal = Number(invoice.totalAmount) + difference;
            const newNet = Math.max(0, newTotal - Number(invoice.discount));
            const newBalance = Math.max(0, newNet - Number(invoice.paidAmount));
            // The extra ward-cost days just charged on top of an already-cleared invoice
            // must surface to the cashier as needing fresh attention — same
            // hasUnclearedAddition convention as invoiceService.ts's
            // generateInvoiceForEncounter and investigationsController.ts's quick-order
            // append path. Without this, the cashier's "Requires Payment" tab
            // (!isClearedToQueue && !isClearedForInpatient) never sees the new balance —
            // the invoice was already cleared at admission and stays cleared here, so it
            // silently lands in "Cleared (Deferred Balance)" instead. Never for
            // FAMILY_DEFERRED, which auto-clears regardless (see chargeDeferredAccount).
            const wasCleared = invoice.isClearedToQueue || invoice.isClearedForInpatient;
            const isFamilyDeferred = invoice.paymentType === "FAMILY_DEFERRED";
            await tx.invoice.update({
              where: { id: invoice.id },
              data: {
                totalAmount: newTotal,
                netAmount: newNet,
                balanceDue: newBalance,
                status: newBalance <= 0 ? "PAID" : Number(invoice.paidAmount) > 0 ? "PARTIAL" : "ISSUED",
                hasUnclearedAddition: wasCleared && newBalance > 0 && !isFamilyDeferred,
              }
            });
          } else {
            requiresInsuranceRecalc = true;
          }
        }
      }

      return { updated, invoiceId: invoice?.id, requiresInsuranceRecalc };
    });

    if (txResult.requiresInsuranceRecalc && txResult.invoiceId) {
      const { recalculateInsuranceInvoice } = await import("../services/invoiceService");
      await recalculateInsuranceInvoice(txResult.invoiceId);
    }

    // 4. Notify ward staff a bed has freed up — previously broadcast with no
    // targetRoles and no persisted row; no frontend handler even listens for a
    // bare GENERAL push, so this reached no one. Targeted at NURSE (ward/bed
    // management) so it's both persisted and actually delivered.
    await notifyRoles(
      [UserRole.NURSE],
      NotificationType.GENERAL,
      "Bed Available",
      `A patient was discharged and bed ${admission.bed?.bedNo || ""} is now available.`,
      { admissionId: txResult.updated.id }
    );

    return res.status(200).json(txResult.updated);
  }
);

export default router;
