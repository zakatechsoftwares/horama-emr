import { Router } from "express";
import { authenticate } from "../middleware/authMiddleware";
import prisma from "../prisma";

const router = Router();

router.use(authenticate);

// 1. Create a new Pregnancy Profile for a patient
router.post("/profiles", async (req, res) => {
  try {
    const { patientId, gravida, para, abortions, living, lmp, edd, bloodGroup, rhesus, genotype, hivStatus, notes } = req.body;

    // Check if an active profile already exists
    const activeProfile = await prisma.pregnancyProfile.findFirst({
      where: { patientId, status: "ACTIVE" }
    });

    if (activeProfile) {
      return res.status(400).json({ error: "Patient already has an active pregnancy profile" });
    }

    const profile = await prisma.pregnancyProfile.create({
      data: {
        patientId,
        gravida,
        para,
        abortions,
        living,
        lmp: lmp ? new Date(lmp) : null,
        edd: edd ? new Date(edd) : null,
        bloodGroup,
        rhesus,
        genotype,
        hivStatus,
        notes,
        status: "ACTIVE"
      },
      include: {
        patient: true
      }
    });

    res.status(201).json(profile);
  } catch (error: any) {
    console.error("Error creating pregnancy profile:", error);
    res.status(500).json({ error: "Failed to create pregnancy profile" });
  }
});

// 2. Get all pregnancy profiles for a specific patient
router.get("/profiles/:patientId", async (req, res) => {
  try {
    const { patientId } = req.params;
    const profiles = await prisma.pregnancyProfile.findMany({
      where: { patientId },
      include: {
        antenatalVisits: { orderBy: { date: 'desc' } },
        deliveryRecord: true,
        postpartumVisits: { orderBy: { date: 'desc' } },
        patient: true
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json(profiles);
  } catch (error: any) {
    console.error("Error fetching pregnancy profiles:", error);
    res.status(500).json({ error: "Failed to fetch pregnancy profiles" });
  }
});

// 3. Log a routine ANC visit
router.post("/profiles/:id/anc", async (req, res) => {
  try {
    const { id } = req.params;
    const {
      date, gestationalAgeWeeks, weight, bloodPressure, fundalHeight,
      fetalHeartRate, presentation, lie, urinalysis, hemoglobin, notes, nextAppointmentDate
    } = req.body;
    
    // Validate profile exists
    const profile = await prisma.pregnancyProfile.findUnique({ where: { id } });
    if (!profile) return res.status(404).json({ error: "Profile not found" });

    const visit = await prisma.antenatalVisit.create({
      data: {
        pregnancyProfileId: id,
        date: date ? new Date(date) : new Date(),
        gestationalAgeWeeks: gestationalAgeWeeks ? parseFloat(gestationalAgeWeeks) : null,
        weight: weight ? parseFloat(weight) : null,
        bloodPressure,
        fundalHeight: fundalHeight ? parseFloat(fundalHeight) : null,
        fetalHeartRate: fetalHeartRate ? parseInt(fetalHeartRate, 10) : null,
        presentation,
        lie,
        urinalysis,
        hemoglobin: hemoglobin ? parseFloat(hemoglobin) : null,
        notes,
        nextAppointmentDate: nextAppointmentDate ? new Date(nextAppointmentDate) : null,
        seenById: (req as any).user?.id
      }
    });

    res.status(201).json(visit);
  } catch (error: any) {
    console.error("Error logging ANC visit:", error);
    res.status(500).json({ error: "Failed to log ANC visit" });
  }
});

// 4. Log Intrapartum / Delivery Record
router.post("/profiles/:id/delivery", async (req, res) => {
  try {
    const { id } = req.params;
    const {
      laborOnset, membraneRuptureTime, deliveryDate, modeOfDelivery,
      babySex, birthWeight, apgar1, apgar5, resuscitationNeeded,
      maternalComplications, notes
    } = req.body;

    // Check if delivery record already exists
    const existing = await prisma.deliveryRecord.findUnique({ where: { pregnancyProfileId: id } });
    if (existing) {
      return res.status(400).json({ error: "Delivery record already exists for this pregnancy" });
    }

    const record = await prisma.deliveryRecord.create({
      data: {
        pregnancyProfileId: id,
        laborOnset: laborOnset ? new Date(laborOnset) : null,
        membraneRuptureTime: membraneRuptureTime ? new Date(membraneRuptureTime) : null,
        deliveryDate: deliveryDate ? new Date(deliveryDate) : null,
        modeOfDelivery,
        babySex,
        birthWeight: birthWeight ? parseFloat(birthWeight) : null,
        apgar1: apgar1 ? parseInt(apgar1, 10) : null,
        apgar5: apgar5 ? parseInt(apgar5, 10) : null,
        resuscitationNeeded: Boolean(resuscitationNeeded),
        maternalComplications,
        notes
      }
    });

    // Auto-update pregnancy status to DELIVERED
    await prisma.pregnancyProfile.update({
      where: { id },
      data: { status: "DELIVERED" }
    });

    res.status(201).json(record);
  } catch (error: any) {
    console.error("Error logging delivery record:", error);
    res.status(500).json({ error: "Failed to log delivery record" });
  }
});

// 5. Log Postpartum Visit
router.post("/profiles/:id/postpartum", async (req, res) => {
  try {
    const { id } = req.params;
    const {
      date, fundus, lochia, breastfeedingStatus, familyPlanningDiscussed, notes
    } = req.body;

    const visit = await prisma.postpartumVisit.create({
      data: {
        pregnancyProfileId: id,
        date: date ? new Date(date) : new Date(),
        fundus,
        lochia,
        breastfeedingStatus,
        familyPlanningDiscussed: Boolean(familyPlanningDiscussed),
        notes
      }
    });

    res.status(201).json(visit);
  } catch (error: any) {
    console.error("Error logging postpartum visit:", error);
    res.status(500).json({ error: "Failed to log postpartum visit" });
  }
});

// 6. Close Pregnancy Profile (Discharge)
router.patch("/profiles/:id/close", async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body; // e.g. "DISCHARGED" or "ABORTED"

    const validStatuses = ["DISCHARGED", "ABORTED", "DELIVERED"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const updated = await prisma.pregnancyProfile.update({
      where: { id },
      data: { status }
    });

    res.json(updated);
  } catch (error: any) {
    console.error("Error closing pregnancy profile:", error);
    res.status(500).json({ error: "Failed to close pregnancy profile" });
  }
});

// 7. Get ALL active pregnancy profiles (for Maternity Dashboard)
router.get("/active", async (req, res) => {
  try {
    const profiles = await prisma.pregnancyProfile.findMany({
      where: { status: "ACTIVE" },
      include: {
        patient: true,
        antenatalVisits: {
          orderBy: { date: 'desc' },
          take: 1
        }
      },
      orderBy: { updatedAt: 'desc' }
    });

    res.json(profiles);
  } catch (error: any) {
    console.error("Error fetching active profiles:", error);
    res.status(500).json({ error: "Failed to fetch active pregnancy profiles" });
  }
});

export default router;
