import { Router } from "express";
import { authenticate, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";
import { closeFertilityRecordsFor } from "../lib/fertilityAutoClose";
import { Prisma } from "@prisma/client";
import { calculateEDD, calculateEGA, calculateGestationalAgeDays } from "../utils/ancCalculators";

const router = Router();
router.use(authenticate);
router.use(authorize(UserRole.DOCTOR, UserRole.ADMIN));

const parseDate = (d: any) => {
  if (!d) return null;
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? null : parsed;
};

// Booking/Primary Assessment (Tabs 1 & 2) stay editable for 24h after the Primary
// Assessment is first saved — same edit-window convention as Encounter's SUBMITTED
// state — after which they're permanently locked. Before the assessment exists at
// all, editing is unrestricted (equivalent to Encounter's DRAFT state).
const ANC_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

async function getAncEditLockError(bookingId: string): Promise<string | null> {
  const assessment = await prisma.ancPrimaryAssessment.findUnique({
    where: { bookingId },
    select: { assessmentDate: true },
  });
  if (!assessment) return null;
  if (Date.now() - assessment.assessmentDate.getTime() > ANC_EDIT_WINDOW_MS) {
    return "This ANC booking is locked — the 24-hour edit window after Primary Assessment has expired.";
  }
  return null;
}

const buildCleanMedicalHistory = (input: any) => {
  return {
    hypertension: Boolean(input.hypertension),
    hypertensionDetails: input.hypertensionDetails || null,
    chestDisease: Boolean(input.chestDisease),
    chestDiseaseDetails: input.chestDiseaseDetails || null,
    kidneyDisease: Boolean(input.kidneyDisease),
    kidneyDiseaseDetails: input.kidneyDiseaseDetails || null,
    bloodTransfusion: Boolean(input.bloodTransfusion),
    bloodTransfusionDetails: input.bloodTransfusionDetails || null,
    diabetesMellitus: Boolean(input.diabetesMellitus),
    diabetesMellitusDetails: input.diabetesMellitusDetails || null,
    asthma: Boolean(input.asthma),
    asthmaDetails: input.asthmaDetails || null,
    epilepsy: Boolean(input.epilepsy),
    epilepsyDetails: input.epilepsyDetails || null,
    otherPastHistory: input.otherPastHistory || null,
    redFlag: input.redFlag || null,

    fhMultiplePregnancy: Boolean(input.fhMultiplePregnancy),
    fhMultipleRelation: input.fhMultipleRelation || input.fhMultiplePregnancyDetails || null,
    fhDiabetes: Boolean(input.fhDiabetes),
    fhDiabetesRelation: input.fhDiabetesRelation || input.fhDiabetesDetails || null,
    fhHypertension: Boolean(input.fhHypertension),
    fhHypertensionRelation: input.fhHypertensionRelation || input.fhHypertensionDetails || null,
    fhHeartDisease: Boolean(input.fhHeartDisease || input.fhCardiacDisease),
    fhHeartRelation: input.fhHeartRelation || input.fhCardiacDiseaseDetails || input.fhHeartDiseaseDetails || null,
    fhSickleCell: Boolean(input.fhSickleCell),
    fhSickleCellRelation: input.fhSickleCellRelation || input.fhSickleCellDetails || null,
    // fhOther is a free-text catch-all field on the form, but the Tuberculosis
    // checkbox also derives its detail into this same column — join both rather
    // than letting one silently overwrite the other when a doctor fills in both.
    fhOther: [
      input.fhTuberculosis ? `Tuberculosis${input.fhTuberculosisDetails ? `: ${input.fhTuberculosisDetails}` : ""}` : null,
      input.fhOther || null,
    ].filter(Boolean).join("; ") || null,
    fhOtherRelation: input.fhOtherRelation || input.fhTuberculosisDetails || null,
  };
};

// Order-builder state (ConsultationOrders) rides on the same frontend object as the
// assessment fields but is only meant to drive separate /prescriptions, /investigations
// and /admissions calls after the assessment save — it has no column on either
// AncPrimaryAssessment or AncPelvicAssessment and must never reach the Prisma upsert.
const TRANSIENT_KEYS = ["rxLines", "invOrders", "selectedProcedures", "admissionWardId", "scheduleFollowUp", "followUpDate", "followUpTime", "followUpReason"];

const sanitizePayload = (body: any) => {
  const {
    id,
    createdAt,
    updatedAt,
    booking,
    patient,
    followupVisits,
    previousPregnancies,
    primaryAssessment,
    pelvicAssessment,
    medicalHistory,
    ...cleanData
  } = body || {};
  for (const key of Object.keys(cleanData)) {
    // `has_<symptom>` is Tab1's UI-only checkbox flag for whether to show a detail
    // field — not a real column (the detail text itself, e.g. `bleeding`, is).
    if (key.startsWith("has_") || TRANSIENT_KEYS.includes(key)) delete cleanData[key];
  }
  return cleanData;
};

// 1. ANC Bookings
router.post("/bookings", async (req, res) => {
  try {
    const { patientId, lmp, husbandName, husbandOccupation, husbandAddress, husbandPhone, gravida, para, miscarriages, livingChildren, billingPlan } = req.body;

    if (!patientId) return res.status(400).json({ error: "patientId is required" });
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { gender: true } });
    if (!patient) return res.status(404).json({ error: "Patient not found" });
    if (patient.gender !== "FEMALE") {
      return res.status(400).json({ error: "ANC booking can only be created for a female patient" });
    }

    // Auto-generate ANC number
    const count = await prisma.ancBooking.count();
    const ancNumber = `ANC/${new Date().getFullYear()}/${String(count + 1).padStart(4, "0")}`;
    
    let edd = null;
    let egaAtBooking = null;
    
    if (lmp) {
      edd = calculateEDD(lmp);
      egaAtBooking = calculateEGA(lmp);
    }

    const booking = await prisma.ancBooking.create({
      data: {
        patientId,
        ancNumber,
        husbandName,
        husbandOccupation,
        husbandAddress,
        husbandPhone,
        gravida: Number(gravida) || 1,
        para: Number(para) || 0,
        miscarriages: Number(miscarriages) || 0,
        livingChildren: Number(livingChildren) || 0,
        lmp: lmp ? new Date(lmp) : null,
        edd,
        egaAtBooking,
        bookingOfficerId: (req as any).user?.id,
        status: "ACTIVE",
        billingPlan: billingPlan === "ALL_INCLUSIVE" ? "ALL_INCLUSIVE" : "PAY_AS_YOU_GO"
      }
    });
    await closeFertilityRecordsFor(patientId, "Booked for antenatal care");
    res.status(201).json(booking);
  } catch (error: any) {
    console.error("Error creating booking:", error);
    res.status(500).json({ error: "Failed to create ANC booking" });
  }
});

router.get("/bookings/active", async (req, res) => {
  try {
    const bookings = await prisma.ancBooking.findMany({
      where: {
        status: "ACTIVE",
        primaryAssessment: { isNot: null }
      },
      include: {
        patient: true,
        primaryAssessment: true,
        followupVisits: { orderBy: { visitDate: "desc" }, take: 1 }
      },
      orderBy: { bookingDate: "desc" }
    });
    res.json(bookings);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch active bookings" });
  }
});

router.get("/bookings/patient/:patientId", async (req, res) => {
  try {
    const bookings = await prisma.ancBooking.findMany({
      where: { patientId: req.params.patientId },
      orderBy: { bookingDate: "desc" }
    });
    res.json(bookings);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch patient bookings" });
  }
});

router.get("/bookings/:id", async (req, res) => {
  try {
    const booking = await prisma.ancBooking.findUnique({
      where: { id: req.params.id },
      include: {
        patient: true,
        medicalHistory: true,
        previousPregnancies: { orderBy: { orderNumber: "asc" } },
        primaryAssessment: true,
        followupVisits: { orderBy: { visitDate: "asc" } },
        pelvicAssessment: true
      }
    });
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    res.json(booking);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch booking details" });
  }
});

router.put("/bookings/:id", async (req, res) => {
  try {
    const lockError = await getAncEditLockError(req.params.id as string);
    if (lockError) return res.status(403).json({ error: lockError });

    const { lmp, husbandName, husbandOccupation, husbandAddress, husbandPhone, gravida, para, miscarriages, livingChildren, billingPlan } = req.body;

    const data: any = {
      husbandName,
      husbandOccupation,
      husbandAddress,
      husbandPhone,
      gravida: Number(gravida) || 1,
      para: Number(para) || 0,
      miscarriages: Number(miscarriages) || 0,
      livingChildren: Number(livingChildren) || 0,
    };

    if (billingPlan === "ALL_INCLUSIVE" || billingPlan === "PAY_AS_YOU_GO") {
      data.billingPlan = billingPlan;
    }

    // edd/egaAtBooking are always derived server-side from lmp (never trust client-sent
    // values) so correcting the LMP later actually updates them instead of leaving them
    // frozen at whatever was computed at booking time.
    if (lmp !== undefined) {
      const parsedLmp = parseDate(lmp);
      data.lmp = parsedLmp;
      data.edd = parsedLmp ? calculateEDD(parsedLmp) : null;
      // "EGA at booking" is the gestational age ON THE BOOKING DATE — not today's,
      // which is what it became when an LMP was corrected weeks after booking.
      const existing = await prisma.ancBooking.findUnique({ where: { id: req.params.id }, select: { bookingDate: true } });
      data.egaAtBooking = parsedLmp ? calculateEGA(parsedLmp, existing?.bookingDate ?? new Date()) : null;
    }

    const booking = await prisma.ancBooking.update({
      where: { id: req.params.id },
      data
    });
    res.json(booking);
  } catch (error: any) {
    console.error("Error updating booking:", error);
    res.status(500).json({ error: error.message || "Failed to update ANC booking" });
  }
});

// 2. Medical History
router.post("/medical-history", async (req, res) => {
  try {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: "bookingId is required" });

    const lockError = await getAncEditLockError(bookingId);
    if (lockError) return res.status(403).json({ error: lockError });

    const cleanData = buildCleanMedicalHistory(req.body);

    const history = await prisma.ancMedicalHistory.upsert({
      where: { bookingId },
      create: { bookingId, ...cleanData },
      update: cleanData
    });
    res.json(history);
  } catch (error: any) {
    console.error("Error saving medical history:", error);
    res.status(500).json({ error: error.message || "Failed to save medical history" });
  }
});

// 3. Previous Pregnancies
router.post("/previous-pregnancies", async (req, res) => {
  try {
    const { bookingId, orderNumber, outcomeType, dateOfBirth, durationOfPregnancy, pregnancyLabourPuerperium, modeOfDelivery, placeOfBirth, birthWeight, sex, statusOfChild, babies, managementDetails } = req.body;

    const lockError = await getAncEditLockError(bookingId);
    if (lockError) return res.status(403).json({ error: lockError });

    const prev = await prisma.ancPreviousPregnancy.create({
      data: {
        bookingId,
        orderNumber: Number(orderNumber),
        outcomeType: outcomeType || "LIVE_BIRTH",
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        durationOfPregnancy,
        pregnancyLabourPuerperium,
        modeOfDelivery,
        placeOfBirth,
        birthWeight,
        sex,
        statusOfChild,
        // Set only for a multiple pregnancy (twins+) — one entry per baby, birthWeight/sex/statusOfChild above stay as baby #1's for anything that only reads the singular fields.
        babies: Array.isArray(babies) && babies.length > 1 ? babies : undefined,
        managementDetails
      }
    });
    res.status(201).json(prev);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to add previous pregnancy" });
  }
});

router.put("/previous-pregnancies/:id", async (req, res) => {
  try {
    const existing = await prisma.ancPreviousPregnancy.findUnique({ where: { id: req.params.id as string }, select: { bookingId: true } });
    if (!existing) return res.status(404).json({ error: "Previous pregnancy record not found" });

    const lockError = await getAncEditLockError(existing.bookingId);
    if (lockError) return res.status(403).json({ error: lockError });

    const { orderNumber, outcomeType, dateOfBirth, durationOfPregnancy, pregnancyLabourPuerperium, modeOfDelivery, placeOfBirth, birthWeight, sex, statusOfChild, babies, managementDetails } = req.body;

    const updated = await prisma.ancPreviousPregnancy.update({
      where: { id: req.params.id as string },
      data: {
        orderNumber: Number(orderNumber),
        outcomeType: outcomeType || "LIVE_BIRTH",
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        durationOfPregnancy,
        pregnancyLabourPuerperium,
        modeOfDelivery,
        placeOfBirth,
        birthWeight,
        sex,
        statusOfChild,
        // Same convention as create: only set for an actual multiple pregnancy, and
        // explicitly cleared (Prisma.JsonNull, not plain null, since this is a JSON
        // column) when an edit turns a multiple back into a singleton — Prisma leaves
        // the field untouched on `undefined`.
        babies: Array.isArray(babies) && babies.length > 1 ? babies : Prisma.JsonNull,
        managementDetails
      }
    });
    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to update previous pregnancy" });
  }
});

router.delete("/previous-pregnancies/:id", async (req, res) => {
  try {
    const existing = await prisma.ancPreviousPregnancy.findUnique({ where: { id: req.params.id as string }, select: { bookingId: true } });
    if (!existing) return res.status(404).json({ error: "Previous pregnancy record not found" });

    const lockError = await getAncEditLockError(existing.bookingId);
    if (lockError) return res.status(403).json({ error: lockError });

    await prisma.ancPreviousPregnancy.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to delete previous pregnancy" });
  }
});

// 4. Primary Assessment
router.post("/primary-assessment", async (req, res) => {
  try {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: "bookingId is required" });

    // Only guard edits to an already-saved assessment — the very first save is what
    // starts the 24h edit window, so it must always be allowed through.
    const lockError = await getAncEditLockError(bookingId);
    if (lockError) return res.status(403).json({ error: lockError });

    const data = sanitizePayload(req.body);
    delete data.bookingId;

    data.heightCm = data.heightCm ? parseFloat(data.heightCm) : null;
    data.weightKg = data.weightKg ? parseFloat(data.weightKg) : null;
    data.bmi = data.bmi ? parseFloat(data.bmi) : null;
    data.fundalHeightCm = data.fundalHeightCm ? parseFloat(data.fundalHeightCm) : null;
    data.noOfFetuses = data.noOfFetuses ? parseInt(data.noOfFetuses) : 1;

    const assessment = await prisma.ancPrimaryAssessment.upsert({
      where: { bookingId },
      create: { bookingId, assessedById: (req as any).user?.id, ...data },
      update: { assessedById: (req as any).user?.id, ...data }
    });
    
    res.json(assessment);
  } catch (error: any) {
    console.error("Error saving primary assessment:", error);
    res.status(500).json({ error: error.message || "Failed to save primary assessment" });
  }
});

// 5. Follow-up Visits
router.post("/visits", async (req, res) => {
  try {
    const { bookingId, visitDate, ...data } = req.body;
    
    const booking = await prisma.ancBooking.findUnique({ where: { id: bookingId } });
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    // Calculate GA Days
    let gaDays = null;
    if (booking.lmp) {
      gaDays = calculateGestationalAgeDays(booking.lmp, visitDate || new Date());
    }

    const count = await prisma.ancFollowupVisit.count({ where: { bookingId } });
    
    data.fundalHeightCm = data.fundalHeightCm ? parseFloat(data.fundalHeightCm) : null;
    data.weightKg = data.weightKg ? parseFloat(data.weightKg) : null;
    if (data.gestationalAgeByScanDays !== undefined && data.gestationalAgeByScanDays !== "") {
      data.gestationalAgeByScanDays = parseInt(data.gestationalAgeByScanDays);
    } else {
      data.gestationalAgeByScanDays = null;
    }

    const visit = await prisma.ancFollowupVisit.create({
      data: {
        bookingId,
        visitNumber: count + 1,
        visitDate: visitDate ? new Date(visitDate) : new Date(),
        gestationalAgeDays: gaDays,
        seenById: (req as any).user?.id,
        ...data
      }
    });

    res.status(201).json(visit);
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: "Failed to save follow-up visit" });
  }
});

// 6. Pelvic Assessment / Postnatal
router.post("/pelvic-assessment", async (req, res) => {
  try {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: "bookingId is required" });

    const data = sanitizePayload(req.body);
    delete data.bookingId;

    const postnatalDate = parseDate(data.postnatalDate);
    const babyWeight = data.babyWeight ? parseFloat(data.babyWeight) : null;
    delete data.postnatalDate;
    delete data.babyWeight;
    
    const assessment = await prisma.ancPelvicAssessment.upsert({
      where: { bookingId },
      create: { 
        bookingId, 
        postnatalDate,
        babyWeight,
        ...data 
      },
      update: { 
        postnatalDate,
        babyWeight,
        ...data 
      }
    });

    // If Postnatal data is entered, auto-close the pregnancy profile
    if (postnatalDate) {
      await prisma.ancBooking.update({
        where: { id: bookingId },
        data: { status: "DELIVERED" }
      });
      const delivered = await prisma.ancBooking.findUnique({ where: { id: bookingId }, select: { patientId: true } });
      if (delivered) await closeFertilityRecordsFor(delivered.patientId, "Delivered");
    }

    res.json(assessment);
  } catch (error: any) {
    console.error("Error saving pelvic assessment:", error);
    res.status(500).json({ error: error.message || "Failed to save pelvic assessment" });
  }
});

export default router;
