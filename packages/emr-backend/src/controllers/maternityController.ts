import { Router } from "express";
import { authenticate } from "../middleware/authMiddleware";
import prisma from "../lib/prisma";
import { calculateEDD, calculateEGA, calculateGestationalAgeDays } from "../utils/ancCalculators";

const router = Router();
router.use(authenticate);

// 1. ANC Bookings
router.post("/bookings", async (req, res) => {
  try {
    const { patientId, lmp, husbandName, husbandOccupation, husbandAddress, husbandPhone, gravida, para, miscarriages, livingChildren } = req.body;
    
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
        status: "ACTIVE"
      }
    });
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
    const { lmp, edd, egaAtBooking, husbandName, husbandOccupation, husbandAddress, husbandPhone, gravida, para, miscarriages, livingChildren } = req.body;
    const booking = await prisma.ancBooking.update({
      where: { id: req.params.id },
      data: {
        lmp: lmp ? new Date(lmp) : null,
        edd: edd ? new Date(edd) : null,
        egaAtBooking,
        husbandName,
        husbandOccupation,
        husbandAddress,
        husbandPhone,
        gravida: Number(gravida) || 1,
        para: Number(para) || 0,
        miscarriages: Number(miscarriages) || 0,
        livingChildren: Number(livingChildren) || 0,
      }
    });
    res.json(booking);
  } catch (error: any) {
    console.error("Error updating booking:", error);
    res.status(500).json({ error: "Failed to update ANC booking" });
  }
});

// 2. Medical History
router.post("/medical-history", async (req, res) => {
  try {
    const { bookingId, ...data } = req.body;
    const history = await prisma.ancMedicalHistory.upsert({
      where: { bookingId },
      create: { bookingId, ...data },
      update: data
    });
    res.json(history);
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: "Failed to save medical history" });
  }
});

// 3. Previous Pregnancies
router.post("/previous-pregnancies", async (req, res) => {
  try {
    const { bookingId, orderNumber, dateOfBirth, durationOfPregnancy, pregnancyLabourPuerperium, modeOfDelivery, placeOfBirth, birthWeight, sex, statusOfChild } = req.body;
    const prev = await prisma.ancPreviousPregnancy.create({
      data: {
        bookingId,
        orderNumber: Number(orderNumber),
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        durationOfPregnancy,
        pregnancyLabourPuerperium,
        modeOfDelivery,
        placeOfBirth,
        birthWeight,
        sex,
        statusOfChild
      }
    });
    res.status(201).json(prev);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to add previous pregnancy" });
  }
});

router.delete("/previous-pregnancies/:id", async (req, res) => {
  try {
    await prisma.ancPreviousPregnancy.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to delete previous pregnancy" });
  }
});

// 4. Primary Assessment
router.post("/primary-assessment", async (req, res) => {
  try {
    const { bookingId, ...data } = req.body;
    data.heightCm = data.heightCm ? parseFloat(data.heightCm) : null;
    data.weightKg = data.weightKg ? parseFloat(data.weightKg) : null;
    data.bmi = data.bmi ? parseFloat(data.bmi) : null;
    data.fundalHeightCm = data.fundalHeightCm ? parseFloat(data.fundalHeightCm) : null;
    data.noOfFetuses = data.noOfFetuses ? parseInt(data.noOfFetuses) : 1;

    // As per user request, investigations follow standard consultation flow
    // and vitals are pulled from nurse triage, so we just save this form.
    
    const assessment = await prisma.ancPrimaryAssessment.upsert({
      where: { bookingId },
      create: { bookingId, assessedById: (req as any).user?.id, ...data },
      update: { assessedById: (req as any).user?.id, ...data }
    });
    
    res.json(assessment);
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: "Failed to save primary assessment" });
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
    const { bookingId, postnatalDate, babyWeight, ...data } = req.body;
    
    const assessment = await prisma.ancPelvicAssessment.upsert({
      where: { bookingId },
      create: { 
        bookingId, 
        postnatalDate: postnatalDate ? new Date(postnatalDate) : null,
        babyWeight: babyWeight ? parseFloat(babyWeight) : null,
        ...data 
      },
      update: { 
        postnatalDate: postnatalDate ? new Date(postnatalDate) : null,
        babyWeight: babyWeight ? parseFloat(babyWeight) : null,
        ...data 
      }
    });

    // If Postnatal data is entered, auto-close the pregnancy profile
    if (postnatalDate) {
      await prisma.ancBooking.update({
        where: { id: bookingId },
        data: { status: "DELIVERED" }
      });
    }

    res.json(assessment);
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: "Failed to save pelvic assessment" });
  }
});

export default router;
