import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);
const db = prisma as any;

// Auto-generate reference numbers
const generateCertNumber = async (prefix: string) => {
  const year = new Date().getFullYear();
  const randomHex = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}/${year}/${randomHex}`;
};

// ----------------------------------------------------
// 1. MEDICAL REPORTS / FITNESS / SICK LEAVE
// ----------------------------------------------------

// POST /api/certificates/medical-reports
router.post(
  "/medical-reports",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        patientId,
        reportType,
        clinicalSummary,
        diagnosis,
        recommendations,
        sickLeaveDays,
        startDate,
        endDate,
      } = req.body;

      if (!patientId || !clinicalSummary) {
        return res.status(400).json({ error: "patientId and clinicalSummary are required" });
      }

      const certificateNo = await generateCertNumber("MR");

      const report = await db.medicalReport.create({
        data: {
          certificateNo,
          patientId,
          doctorId: req.user!.id,
          reportType: reportType || "GENERAL",
          clinicalSummary,
          diagnosis: diagnosis || null,
          recommendations: recommendations || null,
          sickLeaveDays: sickLeaveDays ? parseInt(sickLeaveDays) : null,
          startDate: startDate ? new Date(startDate) : null,
          endDate: endDate ? new Date(endDate) : null,
          status: "ISSUED",
        },
        include: {
          patient: true,
          doctor: { select: { firstName: true, lastName: true, role: true } },
        },
      });

      return res.status(201).json(report);
    } catch (error: any) {
      console.error("Error creating medical report:", error);
      return res.status(500).json({ error: error.message || "Failed to create medical report" });
    }
  }
);

// GET /api/certificates/medical-reports
router.get(
  "/medical-reports",
  async (req: AuthRequest, res: Response) => {
    try {
      const { q, patientId } = req.query as Record<string, string>;

      const where: any = {};
      if (patientId) where.patientId = patientId;
      if (q) {
        where.OR = [
          { certificateNo: { contains: q, mode: "insensitive" } },
          { patient: { firstName: { contains: q, mode: "insensitive" } } },
          { patient: { lastName: { contains: q, mode: "insensitive" } } },
          { patient: { hospitalNumber: { contains: q, mode: "insensitive" } } },
        ];
      }

      const reports = await db.medicalReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, gender: true, phone: true } },
          doctor: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      return res.json(reports);
    } catch (error: any) {
      console.error("Error fetching medical reports:", error);
      return res.status(500).json({ error: "Failed to fetch medical reports" });
    }
  }
);

// GET /api/certificates/medical-reports/:id
router.get("/medical-reports/:id", async (req: AuthRequest, res: Response) => {
  try {
    const report = await db.medicalReport.findUnique({
      where: { id: (req.params.id as string) },
      include: {
        patient: true,
        doctor: { select: { id: true, firstName: true, lastName: true, role: true } },
      },
    });
    if (!report) return res.status(404).json({ error: "Medical report not found" });
    return res.json(report);
  } catch (error: any) {
    return res.status(500).json({ error: "Failed to fetch medical report" });
  }
});

// ----------------------------------------------------
// 2. BIRTH CERTIFICATES
// ----------------------------------------------------

// POST /api/certificates/birth-certificates
router.post(
  "/birth-certificates",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.RECEPTIONIST, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        motherPatientId,
        childName,
        dateOfBirth,
        timeOfBirth,
        sex,
        birthWeightKg,
        fatherName,
        motherName,
        deliveryMode,
        placeOfBirth,
        attendingDoctorId,
      } = req.body;

      if (!childName || !dateOfBirth || !sex || !motherName) {
        return res.status(400).json({ error: "childName, dateOfBirth, sex, and motherName are required" });
      }

      const certificateNo = await generateCertNumber("BC");

      const birthCert = await db.birthCertificate.create({
        data: {
          certificateNo,
          motherPatientId: motherPatientId || null,
          childName,
          dateOfBirth: new Date(dateOfBirth),
          timeOfBirth: timeOfBirth || null,
          sex,
          birthWeightKg: birthWeightKg ? parseFloat(birthWeightKg) : null,
          fatherName: fatherName || null,
          motherName,
          deliveryMode: deliveryMode || null,
          placeOfBirth: placeOfBirth || "Main Hospital Ward",
          attendingDoctorId: attendingDoctorId || req.user!.id,
          issuedById: req.user!.id,
        },
        include: {
          motherPatient: true,
          attendingDoctor: { select: { firstName: true, lastName: true } },
        },
      });

      return res.status(201).json(birthCert);
    } catch (error: any) {
      console.error("Error creating birth certificate:", error);
      return res.status(500).json({ error: error.message || "Failed to create birth certificate" });
    }
  }
);

// GET /api/certificates/birth-certificates
router.get(
  "/birth-certificates",
  async (req: AuthRequest, res: Response) => {
    try {
      const { q } = req.query as Record<string, string>;

      const where: any = {};
      if (q) {
        where.OR = [
          { certificateNo: { contains: q, mode: "insensitive" } },
          { childName: { contains: q, mode: "insensitive" } },
          { motherName: { contains: q, mode: "insensitive" } },
          { fatherName: { contains: q, mode: "insensitive" } },
        ];
      }

      const certs = await db.birthCertificate.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          motherPatient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true } },
          attendingDoctor: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      return res.json(certs);
    } catch (error: any) {
      console.error("Error fetching birth certificates:", error);
      return res.status(500).json({ error: "Failed to fetch birth certificates" });
    }
  }
);

// GET /api/certificates/birth-certificates/:id
router.get("/birth-certificates/:id", async (req: AuthRequest, res: Response) => {
  try {
    const cert = await db.birthCertificate.findUnique({
      where: { id: (req.params.id as string) },
      include: {
        motherPatient: true,
        attendingDoctor: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!cert) return res.status(404).json({ error: "Birth certificate not found" });
    return res.json(cert);
  } catch (error: any) {
    return res.status(500).json({ error: "Failed to fetch birth certificate" });
  }
});

// ----------------------------------------------------
// 3. DEATH CERTIFICATES
// ----------------------------------------------------

// POST /api/certificates/death-certificates
router.post(
  "/death-certificates",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        patientId,
        dateOfDeath,
        timeOfDeath,
        immediateCause,
        antecedentCauses,
        underlyingCauses,
        mannerOfDeath,
        certifyingDoctorId,
      } = req.body;

      if (!patientId || !dateOfDeath || !immediateCause) {
        return res.status(400).json({ error: "patientId, dateOfDeath, and immediateCause are required" });
      }

      const certificateNo = await generateCertNumber("DC");

      const deathCert = await db.deathCertificate.create({
        data: {
          certificateNo,
          patientId,
          dateOfDeath: new Date(dateOfDeath),
          timeOfDeath: timeOfDeath || null,
          immediateCause,
          antecedentCauses: antecedentCauses || null,
          underlyingCauses: underlyingCauses || null,
          mannerOfDeath: mannerOfDeath || "NATURAL",
          certifyingDoctorId: certifyingDoctorId || req.user!.id,
          issuedById: req.user!.id,
        },
        include: {
          patient: true,
          certifyingDoctor: { select: { firstName: true, lastName: true } },
        },
      });

      return res.status(201).json(deathCert);
    } catch (error: any) {
      console.error("Error creating death certificate:", error);
      return res.status(500).json({ error: error.message || "Failed to create death certificate" });
    }
  }
);

// GET /api/certificates/death-certificates
router.get(
  "/death-certificates",
  async (req: AuthRequest, res: Response) => {
    try {
      const { q } = req.query as Record<string, string>;

      const where: any = {};
      if (q) {
        where.OR = [
          { certificateNo: { contains: q, mode: "insensitive" } },
          { patient: { firstName: { contains: q, mode: "insensitive" } } },
          { patient: { lastName: { contains: q, mode: "insensitive" } } },
          { patient: { hospitalNumber: { contains: q, mode: "insensitive" } } },
        ];
      }

      const certs = await db.deathCertificate.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, gender: true } },
          certifyingDoctor: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      return res.json(certs);
    } catch (error: any) {
      console.error("Error fetching death certificates:", error);
      return res.status(500).json({ error: "Failed to fetch death certificates" });
    }
  }
);

// GET /api/certificates/death-certificates/:id
router.get("/death-certificates/:id", async (req: AuthRequest, res: Response) => {
  try {
    const cert = await db.deathCertificate.findUnique({
      where: { id: (req.params.id as string) },
      include: {
        patient: true,
        certifyingDoctor: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!cert) return res.status(404).json({ error: "Death certificate not found" });
    return res.json(cert);
  } catch (error: any) {
    return res.status(500).json({ error: "Failed to fetch death certificate" });
  }
});

export default router;
