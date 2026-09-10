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

import { generateInvoiceNumber } from "../services/numberService";
import { notifyRoles } from "../lib/notify";
import { NotificationType } from "@emr/shared";
import { chargeDeferredAccount } from "../services/invoiceService";

// POST /api/certificates/apply-report
router.post(
  "/apply-report",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN, UserRole.DOCTOR),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientId, doctorId, reportType, notes } = req.body;
      if (!patientId) {
        return res.status(400).json({ error: "patientId is required" });
      }

      // Create a Visit for medical report application. queueNumber/status/type
      // mirror how every other Visit-creation path in visitsController.ts works —
      // WAITING_DOCTOR is what makes it actually show up in the doctor's queue.
      const startOfDay = new Date(new Date().toDateString());
      const endOfDay = new Date(startOfDay);
      endOfDay.setDate(endOfDay.getDate() + 1);
      const todayCount = await db.visit.count({ where: { visitDate: { gte: startOfDay, lt: endOfDay } } });

      const visit = await db.visit.create({
        data: {
          patientId,
          type: "MEDICAL_REPORT",
          doctorId: doctorId || null,
          notes: `Medical Report Application (${reportType || 'GENERAL'}) - ${notes || ''}`,
          status: "WAITING_DOCTOR",
          queueNumber: todayCount + 1,
        }
      });

      const certificateNo = await generateCertNumber("MR");
      const report = await db.medicalReport.create({
        data: {
          certificateNo,
          patientId,
          doctorId: doctorId || req.user!.id,
          reportType: reportType || "GENERAL",
          clinicalSummary: notes || "Application submitted by Receptionist.",
          status: "DRAFT",
          paymentStatus: "PENDING_PAYMENT",
          visitId: visit.id,
        }
      });

      return res.status(201).json({ message: "Medical report application created", visit, report });
    } catch (error: any) {
      console.error("Error applying for medical report:", error);
      return res.status(500).json({ error: error.message || "Failed to apply for medical report" });
    }
  }
);

// POST /api/certificates/apply-death-cert
router.post(
  "/apply-death-cert",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN, UserRole.DOCTOR),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientId, doctorId, notes } = req.body;
      if (!patientId) {
        return res.status(400).json({ error: "patientId is required" });
      }

      // Create a Visit for death certificate application — see /apply-report above
      // for why queueNumber/status/type must be computed this way.
      const startOfDay = new Date(new Date().toDateString());
      const endOfDay = new Date(startOfDay);
      endOfDay.setDate(endOfDay.getDate() + 1);
      const todayCount = await db.visit.count({ where: { visitDate: { gte: startOfDay, lt: endOfDay } } });

      const visit = await db.visit.create({
        data: {
          patientId,
          type: "DEATH_CERTIFICATE",
          doctorId: doctorId || null,
          notes: `Death Certificate Application - ${notes || ''}`,
          status: "WAITING_DOCTOR",
          queueNumber: todayCount + 1,
        }
      });

      return res.status(201).json({ message: "Death certificate application created", visit });
    } catch (error: any) {
      console.error("Error applying for death certificate:", error);
      return res.status(500).json({ error: error.message || "Failed to apply for death certificate" });
    }
  }
);

// POST /api/certificates/apply-birth-cert
router.post(
  "/apply-birth-cert",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    try {
      const { motherPatientId, childName, dateOfBirth, sex, motherName, fatherName, deliveryMode, attendingDoctorId } = req.body;
      if (!childName || !motherName) {
        return res.status(400).json({ error: "childName and motherName are required" });
      }

      const certificateNo = await generateCertNumber("BC");
      const cert = await db.birthCertificate.create({
        data: {
          certificateNo,
          motherPatientId: motherPatientId || null,
          childName,
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : new Date(),
          sex: sex || "UNKNOWN",
          fatherName: fatherName || null,
          motherName,
          deliveryMode: deliveryMode || null,
          attendingDoctorId: attendingDoctorId || null,
          issuedById: req.user!.id,
          status: "DRAFT",
          paymentStatus: "PAID",
        }
      });

      return res.status(201).json({ message: "Birth certificate application submitted", cert });
    } catch (error: any) {
      console.error("Error applying for birth certificate:", error);
      return res.status(500).json({ error: error.message || "Failed to apply for birth certificate" });
    }
  }
);

// POST /api/certificates/apply-death-cert
router.post(
  "/apply-death-cert",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN, UserRole.DOCTOR, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientId, dateOfDeath, timeOfDeath, immediateCause, certifyingDoctorId } = req.body;
      if (!patientId || !immediateCause) {
        return res.status(400).json({ error: "patientId and immediateCause are required" });
      }

      const certificateNo = await generateCertNumber("DC");
      const cert = await db.deathCertificate.create({
        data: {
          certificateNo,
          patientId,
          dateOfDeath: dateOfDeath ? new Date(dateOfDeath) : new Date(),
          timeOfDeath: timeOfDeath || null,
          immediateCause,
          certifyingDoctorId: certifyingDoctorId || req.user!.id,
          issuedById: req.user!.id,
          status: "DRAFT",
          paymentStatus: "PAID",
        }
      });

      return res.status(201).json({ message: "Death certificate application submitted", cert });
    } catch (error: any) {
      console.error("Error applying for death certificate:", error);
      return res.status(500).json({ error: error.message || "Failed to apply for death certificate" });
    }
  }
);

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
        feeAmount,
      } = req.body;

      if (!patientId || !clinicalSummary) {
        return res.status(400).json({ error: "patientId and clinicalSummary are required" });
      }

      const patient = await prisma.patient.findUnique({ where: { id: patientId } });
      if (!patient) return res.status(404).json({ error: "Patient not found" });

      const price = feeAmount ? parseFloat(feeAmount) : 5000;
      const invoiceNo = await generateInvoiceNumber();

      // See invoiceService.ts's generateInvoiceForEncounter for why FAMILY_DEFERRED
      // (but not CORPORATE_DEFERRED) auto-clears, and chargeDeferredAccount for how
      // both pool spending onto the family/org's shared balance, not the patient's.
      const isFamilyDeferred = patient.paymentType === "FAMILY_DEFERRED";
      const isDeferredType = isFamilyDeferred || patient.paymentType === "CORPORATE_DEFERRED";

      const newInvoice = await prisma.invoice.create({
        data: {
          invoiceNo,
          patientId: patient.id,
          // ISSUED, not DRAFT: this invoice is complete and ready for payment the
          // moment it's created (there's no separate edit/finalize step for a
          // medical report fee). The cashier queue only ever shows
          // status=ISSUED,PARTIAL, so a DRAFT invoice here silently never
          // appeared there - the patient would look like they'd vanished.
          status: "ISSUED",
          paymentType: patient.paymentType,
          totalAmount: price,
          netAmount: price,
          balanceDue: price,
          isClearedToQueue: isFamilyDeferred,
          isClearedForInpatient: isFamilyDeferred,
          lines: {
            create: [
              {
                description: `Medical Report Fee (${reportType || 'GENERAL'})`,
                quantity: 1,
                unitPrice: price,
                totalPrice: price,
                approvalStatus: patient.paymentType === "INSURANCE" ? "PENDING" : "APPROVED"
              }
            ]
          }
        }
      });

      if (isDeferredType) {
        await chargeDeferredAccount(patient, price, {
          invoiceId: newInvoice.id,
          processedById: req.user!.id,
          notes: `Invoice ${newInvoice.invoiceNo}`,
        });
      }

      // Previously broadcast with no targetRoles at all — despite the comment's
      // intent, that meant it went to every connected socket regardless of role
      // (pharmacy, lab, nurses...), not just billing staff, and (being WS-only)
      // was lost entirely for anyone not connected at that instant. Targeting
      // matches invoiceService.ts's generateInvoiceForEncounter convention:
      // INSURANCE/CORPORATE_DEFERRED clear at the HMO desk, everyone else at Cashier.
      const targetRoles = (patient.paymentType === "INSURANCE" || patient.paymentType === "CORPORATE_DEFERRED")
        ? [UserRole.RECEPTIONIST, UserRole.ACCOUNTANT]
        : [UserRole.CASHIER, UserRole.ACCOUNTANT];
      await notifyRoles(
        targetRoles,
        NotificationType.INVOICE_GENERATED,
        "Medical Report Fee Invoice",
        `Medical Report Fee generated for ${patient.firstName} ${patient.lastName}`,
        { invoiceId: newInvoice.id }
      );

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
          // FAMILY_DEFERRED skips the cashier-payment gate the same way the invoice
          // above does — the report must be printable immediately, not held pending
          // a payment that won't come until the family settles their running balance.
          status: isFamilyDeferred ? "ISSUED" : "PENDING_PAYMENT",
          paymentStatus: isFamilyDeferred ? "PAID" : "PENDING_PAYMENT",
          billId: newInvoice.id,
        },
        include: {
          patient: true,
          doctor: { select: { firstName: true, lastName: true, role: true } },
        },
      });

      return res.status(201).json({ report, invoice: newInvoice });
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
