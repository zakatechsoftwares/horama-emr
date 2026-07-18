import { Router, Response } from "express";
import { AuthRequest, authorize, authenticate } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";

const router = Router();

// ---------------------------------------------------------------------------
// GET /api/archives/deliveries
// ---------------------------------------------------------------------------
router.get("/deliveries", authenticate, authorize(UserRole.RECEPTIONIST, UserRole.PROPRIETOR, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  try {
    const deliveries = await prisma.labourDeliveryOutcome.findMany({
      include: {
        labourRecord: {
          include: {
            patient: true,
          }
        },
        deliveredBy: {
          select: { id: true, firstName: true, lastName: true }
        }
      },
      orderBy: { deliveryDatetime: 'desc' }
    });
    return res.json(deliveries);
  } catch (error) {
    console.error("Error fetching deliveries archive:", error);
    return res.status(500).json({ error: "Failed to fetch deliveries archive" });
  }
});

// ---------------------------------------------------------------------------
// GET /api/archives/surgeries
// ---------------------------------------------------------------------------
router.get("/surgeries", authenticate, authorize(UserRole.RECEPTIONIST, UserRole.PROPRIETOR, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  try {
    const surgeries = await prisma.operationNote.findMany({
      include: {
        patient: true,
        createdBy: { select: { id: true, firstName: true, lastName: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.json(surgeries);
  } catch (error) {
    console.error("Error fetching surgeries archive:", error);
    return res.status(500).json({ error: "Failed to fetch surgeries archive" });
  }
});

// ---------------------------------------------------------------------------
// GET /api/archives/admissions
// ---------------------------------------------------------------------------
router.get("/admissions", authenticate, authorize(UserRole.RECEPTIONIST, UserRole.PROPRIETOR, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  try {
    const admissions = await prisma.admission.findMany({
      where: {
        status: "DISCHARGED"
      },
      include: {
        patient: true,
        ward: true,
        bed: true
      },
      orderBy: { dischargeDate: 'desc' }
    });
    return res.json(admissions);
  } catch (error) {
    console.error("Error fetching admissions archive:", error);
    return res.status(500).json({ error: "Failed to fetch admissions archive" });
  }
});

// ---------------------------------------------------------------------------
// GET /api/archives/mortality
// ---------------------------------------------------------------------------
router.get("/mortality", authenticate, authorize(UserRole.RECEPTIONIST, UserRole.PROPRIETOR, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  try {
    const mortalities = await prisma.mortalityRecord.findMany({
      include: {
        patient: true,
        recordedBy: { select: { id: true, firstName: true, lastName: true } }
      },
      orderBy: { dateOfDeath: 'desc' }
    });
    return res.json(mortalities);
  } catch (error) {
    console.error("Error fetching mortality archive:", error);
    return res.status(500).json({ error: "Failed to fetch mortality archive" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/archives/mortality
// ---------------------------------------------------------------------------
router.post("/mortality", authorize(UserRole.RECEPTIONIST, UserRole.PROPRIETOR, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  try {
    const { patientId, dateOfDeath, timeOfDeath, primaryCause, secondaryCause, notes } = req.body;
    
    if (!patientId || !dateOfDeath || !primaryCause) {
      return res.status(400).json({ error: "Patient ID, Date of Death, and Primary Cause are required" });
    }

    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (!patient) return res.status(404).json({ error: "Patient not found" });

    const existing = await prisma.mortalityRecord.findUnique({ where: { patientId } });
    if (existing) {
      return res.status(400).json({ error: "Patient already has a mortality record" });
    }

    const mortality = await prisma.mortalityRecord.create({
      data: {
        patientId,
        dateOfDeath: new Date(dateOfDeath),
        timeOfDeath,
        primaryCause,
        secondaryCause,
        notes,
        recordedById: req.user!.id
      }
    });
    return res.status(201).json(mortality);
  } catch (error) {
    console.error("Error creating mortality record:", error);
    return res.status(500).json({ error: "Failed to create mortality record" });
  }
});

export default router;
