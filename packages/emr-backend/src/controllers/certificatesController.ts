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
import { chargeDeferredAccount, autoDeductFamilyAccountBalance, withBillingPaymentType } from "../services/invoiceService";
import { searchWhere } from "../lib/search";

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

      // Deliberately no MedicalReport row here — only the queue Visit. The doctor's
      // "Issue Medical Report" action (POST /medical-reports, below) is what actually
      // creates the MedicalReport + its invoice; creating one here too used to leave
      // a permanently orphaned DRAFT/PENDING_PAYMENT row behind (no invoice, never
      // completed) for every single application, cluttering the certificates registry.
      return res.status(201).json({ message: "Medical report application created", visit });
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
      const { patientId, doctorId, notes, dateOfDeath, timeOfDeath, immediateCause } = req.body;
      if (!patientId) {
        return res.status(400).json({ error: "patientId is required" });
      }

      // Create a Visit for death certificate application — see /apply-report above
      // for why queueNumber/status/type must be computed this way.
      const startOfDay = new Date(new Date().toDateString());
      const endOfDay = new Date(startOfDay);
      endOfDay.setDate(endOfDay.getDate() + 1);
      const todayCount = await db.visit.count({ where: { visitDate: { gte: startOfDay, lt: endOfDay } } });

      // Whoever applies (e.g. reception, from the mortality register) may already know
      // the date/time/cause of death — carry it in `notes` as a trailing JSON tag so the
      // doctor's "Issue Death Certificate" modal can prefill it instead of forcing a
      // re-type of information that was already captured. Visit has no structured JSON
      // field, and this tag is always the last thing appended, so it can be recovered
      // losslessly by taking everything after the marker. See doctor/queue/page.tsx's
      // parseDeathInfo, which mirrors this format.
      const deathInfo = (dateOfDeath || timeOfDeath || immediateCause)
        ? `\n[DEATH_INFO]${JSON.stringify({ dateOfDeath: dateOfDeath || null, timeOfDeath: timeOfDeath || null, immediateCause: immediateCause || null })}`
        : "";

      const visit = await db.visit.create({
        data: {
          patientId,
          type: "DEATH_CERTIFICATE",
          doctorId: doctorId || null,
          notes: `Death Certificate Application - ${notes || ''}${deathInfo}`,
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

      const rawPatient = await prisma.patient.findUnique({ where: { id: patientId } });
      if (!rawPatient) return res.status(404).json({ error: "Patient not found" });
      // Bill under the family-resolved type (see getBillingPaymentType).
      const patient = await withBillingPaymentType(rawPatient);

      const price = feeAmount ? parseFloat(feeAmount) : 5000;
      const invoiceNo = await generateInvoiceNumber();

      // Unlike a clinical encounter's itemized invoice (see invoiceService.ts's
      // generateInvoiceForEncounter — CORPORATE_DEFERRED deliberately stays
      // desk-approved there, mirroring INSURANCE's per-line authorization), a
      // medical report fee is a single flat line with no itemized approval
      // worth gating on: its line is created APPROVED (not PENDING) below for
      // every non-INSURANCE type, and chargeDeferredAccount already debits the
      // org's balance unconditionally the moment this report is created. So
      // both FAMILY_DEFERRED and CORPORATE_DEFERRED auto-clear here — leaving
      // CORPORATE_DEFERRED gated on a desk approval that changes nothing left
      // to approve just stranded it showing "Awaiting Payment" forever despite
      // the organization having already been charged.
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
          isClearedToQueue: isDeferredType,
          isClearedForInpatient: isDeferredType,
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
      await autoDeductFamilyAccountBalance(patient, price, {
        invoiceId: newInvoice.id,
        processedById: req.user!.id,
        notes: `Invoice ${newInvoice.invoiceNo}`,
      });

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
          // FAMILY_DEFERRED and CORPORATE_DEFERRED both skip the cashier-payment
          // gate the same way the invoice above does — the report must be
          // printable immediately, not held pending a payment that won't come
          // until the family/organization settles their running balance.
          status: isDeferredType ? "ISSUED" : "PENDING_PAYMENT",
          paymentStatus: isDeferredType ? "PAID" : "PENDING_PAYMENT",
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
      Object.assign(where, searchWhere(q, (w) => [
        { certificateNo: { contains: w, mode: "insensitive" } },
        { patient: { firstName: { contains: w, mode: "insensitive" } } },
        { patient: { lastName: { contains: w, mode: "insensitive" } } },
        { patient: { hospitalNumber: { contains: w, mode: "insensitive" } } },
      ]));

      const reports = await db.medicalReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true, phone: true } },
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
      Object.assign(where, searchWhere(q, (w) => [
        { certificateNo: { contains: w, mode: "insensitive" } },
        { childName: { contains: w, mode: "insensitive" } },
        { motherName: { contains: w, mode: "insensitive" } },
        { fatherName: { contains: w, mode: "insensitive" } },
      ]));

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
      Object.assign(where, searchWhere(q, (w) => [
        { certificateNo: { contains: w, mode: "insensitive" } },
        { patient: { firstName: { contains: w, mode: "insensitive" } } },
        { patient: { lastName: { contains: w, mode: "insensitive" } } },
        { patient: { hospitalNumber: { contains: w, mode: "insensitive" } } },
      ]));

      const certs = await db.deathCertificate.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true } },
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
