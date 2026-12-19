import { Router, Request, Response } from "express";
import prisma from "../lib/prisma";
import { hospitalBrand } from "../lib/hospitalBrand";

const router = Router();

// No `router.use(authenticate)` here on purpose — this endpoint is scanned from a
// printed document's QR code by whoever is holding the paper (an employer checking a
// sick note, a registry checking a birth/death certificate, etc.), who has no EMR
// login. Every branch below returns only the small set of fields already printed on
// the physical document itself — this confirms the paper matches a genuine hospital
// record, it doesn't expose anything the holder couldn't already see on it.

const TYPES = ["MEDICAL_REPORT", "BIRTH_CERTIFICATE", "DEATH_CERTIFICATE", "INVOICE", "RECEIPT", "INVESTIGATION", "LAB_REPORT", "CONSENT", "DISCHARGE_SUMMARY"] as const;
type VerifyType = (typeof TYPES)[number];

router.get("/:type/:id", async (req: Request, res: Response) => {
  const type = (req.params.type as string || "").toUpperCase() as VerifyType;
  const id = req.params.id as string;

  if (!TYPES.includes(type)) {
    return res.status(400).json({ valid: false, error: "Unknown document type" });
  }

  try {
    const hospitalSetting = await prisma.appSetting.findUnique({ where: { key: "HOSPITAL_NAME" } });
    const hospitalName = hospitalSetting?.value || (await hospitalBrand("Horama Specialist Hospital"));

    if (type === "MEDICAL_REPORT") {
      const doc = await prisma.medicalReport.findUnique({
        where: { id },
        select: {
          certificateNo: true, reportType: true, createdAt: true, status: true,
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
          doctor: { select: { firstName: true, lastName: true } },
        },
      });
      if (!doc) return res.status(404).json({ valid: false });
      return res.json({
        valid: true,
        hospitalName,
        documentType: "Medical Report / Certificate",
        referenceNo: doc.certificateNo,
        issuedAt: doc.createdAt,
        status: doc.status,
        patientName: `${doc.patient.firstName} ${doc.patient.lastName}`,
        hospitalNumber: doc.patient.hospitalNumber,
        issuedBy: `Dr. ${doc.doctor.firstName} ${doc.doctor.lastName}`,
        detail: doc.reportType.replace(/_/g, " "),
      });
    }

    if (type === "BIRTH_CERTIFICATE") {
      const doc = await prisma.birthCertificate.findUnique({
        where: { id },
        select: {
          certificateNo: true, childName: true, dateOfBirth: true, createdAt: true, status: true,
          motherName: true,
          attendingDoctor: { select: { firstName: true, lastName: true } },
        },
      });
      if (!doc) return res.status(404).json({ valid: false });
      return res.json({
        valid: true,
        hospitalName,
        documentType: "Certificate of Birth",
        referenceNo: doc.certificateNo,
        issuedAt: doc.createdAt,
        status: doc.status,
        patientName: doc.childName,
        issuedBy: doc.attendingDoctor ? `Dr. ${doc.attendingDoctor.firstName} ${doc.attendingDoctor.lastName}` : undefined,
        detail: `Born ${new Date(doc.dateOfBirth).toLocaleDateString("en-GB")} to ${doc.motherName}`,
      });
    }

    if (type === "DEATH_CERTIFICATE") {
      const doc = await prisma.deathCertificate.findUnique({
        where: { id },
        select: {
          certificateNo: true, dateOfDeath: true, createdAt: true, status: true,
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
          certifyingDoctor: { select: { firstName: true, lastName: true } },
        },
      });
      if (!doc) return res.status(404).json({ valid: false });
      return res.json({
        valid: true,
        hospitalName,
        documentType: "Medical Certificate of Cause of Death",
        referenceNo: doc.certificateNo,
        issuedAt: doc.createdAt,
        status: doc.status,
        patientName: `${doc.patient.firstName} ${doc.patient.lastName}`,
        hospitalNumber: doc.patient.hospitalNumber,
        issuedBy: `Dr. ${doc.certifyingDoctor.firstName} ${doc.certifyingDoctor.lastName}`,
        detail: `Date of death: ${new Date(doc.dateOfDeath).toLocaleDateString("en-GB")}`,
      });
    }

    if (type === "INVOICE") {
      const doc = await prisma.invoice.findUnique({
        where: { id },
        select: {
          invoiceNo: true, status: true, netAmount: true, createdAt: true, paymentType: true,
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
        },
      });
      if (!doc) return res.status(404).json({ valid: false });
      return res.json({
        valid: true,
        hospitalName,
        documentType: "Invoice",
        referenceNo: doc.invoiceNo,
        issuedAt: doc.createdAt,
        status: doc.status,
        patientName: `${doc.patient.firstName} ${doc.patient.lastName}`,
        hospitalNumber: doc.patient.hospitalNumber,
        detail: `₦${Number(doc.netAmount).toLocaleString("en-NG", { minimumFractionDigits: 2 })} · ${doc.paymentType.replace(/_/g, " ")}`,
      });
    }

    if (type === "RECEIPT") {
      const doc = await prisma.payment.findUnique({
        where: { id },
        select: {
          receiptNo: true, amount: true, method: true, paidAt: true,
          invoice: { select: { invoiceNo: true, patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
          processedBy: { select: { firstName: true, lastName: true } },
        },
      });
      if (!doc) return res.status(404).json({ valid: false });
      return res.json({
        valid: true,
        hospitalName,
        documentType: "Payment Receipt",
        referenceNo: doc.receiptNo,
        issuedAt: doc.paidAt,
        status: "PAID",
        patientName: doc.invoice?.patient ? `${doc.invoice.patient.firstName} ${doc.invoice.patient.lastName}` : undefined,
        hospitalNumber: doc.invoice?.patient?.hospitalNumber,
        issuedBy: doc.processedBy ? `${doc.processedBy.firstName} ${doc.processedBy.lastName}` : undefined,
        detail: `₦${Number(doc.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 })} via ${doc.method.replace(/_/g, " ")}${doc.invoice ? ` · Invoice #${doc.invoice.invoiceNo}` : ""}`,
      });
    }

    // INVESTIGATION — covers both the Lab Report and Radiology Report print flows,
    // which share this one underlying model.
    if (type === "INVESTIGATION") {
      const doc = await prisma.investigation.findUnique({
        where: { id },
        select: {
          status: true, resultedAt: true, createdAt: true, labResultNo: true,
          service: { select: { name: true, category: true } },
          encounter: { select: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
          tech: { select: { firstName: true, lastName: true } },
        },
      });
      if (!doc) return res.status(404).json({ valid: false });
      return res.json({
        valid: true,
        hospitalName,
        documentType: doc.service.category === "RADIOLOGY" ? "Radiology Report" : "Lab Report",
        referenceNo: doc.labResultNo || id.slice(0, 8).toUpperCase(),
        issuedAt: doc.resultedAt || doc.createdAt,
        status: doc.status,
        patientName: `${doc.encounter.patient.firstName} ${doc.encounter.patient.lastName}`,
        hospitalNumber: doc.encounter.patient.hospitalNumber,
        issuedBy: doc.tech ? `${doc.tech.firstName} ${doc.tech.lastName}` : undefined,
        detail: doc.service.name,
      });
    }

    // LAB_REPORT — a printed multi-result lab report (see POST
    // /investigations/report-prints). Lists the tests and lab numbers it was printed
    // with so the paper can be checked against the record; result values are not
    // shown on this public page.
    if (type === "LAB_REPORT") {
      const report = await prisma.labReportPrint.findUnique({ where: { id } });
      if (!report) return res.status(404).json({ valid: false });
      const [patient, printedBy, invs] = await Promise.all([
        prisma.patient.findUnique({ where: { id: report.patientId }, select: { firstName: true, lastName: true, hospitalNumber: true } }),
        report.printedById ? prisma.user.findUnique({ where: { id: report.printedById }, select: { firstName: true, lastName: true } }) : null,
        prisma.investigation.findMany({
          where: { id: { in: report.investigationIds } },
          select: { labResultNo: true, status: true, service: { select: { name: true } } },
          orderBy: { labResultNo: "asc" },
        }),
      ]);
      const numbers = invs.map((i) => i.labResultNo).filter(Boolean) as string[];
      return res.json({
        valid: true,
        hospitalName,
        documentType: `Lab Report (${invs.length} result${invs.length === 1 ? "" : "s"})`,
        referenceNo: numbers.length > 1 ? `${numbers[0]} – ${numbers[numbers.length - 1]}` : numbers[0] || id.slice(0, 8).toUpperCase(),
        issuedAt: report.createdAt,
        patientName: patient ? `${patient.firstName} ${patient.lastName}` : undefined,
        hospitalNumber: patient?.hospitalNumber,
        issuedBy: printedBy ? `${printedBy.firstName} ${printedBy.lastName}` : undefined,
        detail: invs.map((i) => `${i.service.name}${i.labResultNo ? ` (${i.labResultNo})` : ""}`).join(", "),
        status: invs.every((i) => i.status === "COMPLETED") ? "COMPLETED" : "AMENDED",
      });
    }

    if (type === "DISCHARGE_SUMMARY") {
      // Proof the printed discharge summary is genuine: who, when and who discharged.
      // No diagnosis, findings or medicines on this public page.
      const doc = await prisma.admission.findUnique({
        where: { id },
        select: {
          status: true, admissionDate: true, dischargeDate: true, dischargeSummary: true,
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
          ward: { select: { name: true } },
        },
      });
      if (!doc || doc.status !== "DISCHARGED" || !doc.dischargeSummary) return res.status(404).json({ valid: false });
      let issuedBy: string | undefined;
      try {
        const by = JSON.parse(doc.dischargeSummary)?.dischargedBy;
        if (by?.name) issuedBy = `${by.role === "DOCTOR" ? "Dr. " : ""}${by.name}`;
      } catch { /* summaries written as plain text carry no discharging clinician */ }
      const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
      return res.json({
        valid: true,
        hospitalName,
        documentType: "Discharge Summary",
        referenceNo: `ADM-${id.slice(0, 8).toUpperCase()}`,
        issuedAt: doc.dischargeDate,
        status: "DISCHARGED",
        patientName: `${doc.patient.firstName} ${doc.patient.lastName}`,
        hospitalNumber: doc.patient.hospitalNumber,
        issuedBy,
        detail: `Admitted ${day(doc.admissionDate)}${doc.ward?.name ? ` (${doc.ward.name})` : ""} · Discharged ${day(doc.dischargeDate)}`,
      });
    }

    // CONSENT
    const doc = await prisma.procedureConsent.findUnique({
      where: { id },
      select: {
        procedureName: true, consentDate: true, consentGiven: true, patientName: true,
        patient: { select: { hospitalNumber: true } },
        createdBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (!doc) return res.status(404).json({ valid: false });
    return res.json({
      valid: true,
      hospitalName,
      documentType: "Procedure Consent Form",
      referenceNo: `CNS-${id.slice(-8).toUpperCase()}`,
      issuedAt: doc.consentDate,
      status: doc.consentGiven ? "CONSENT GIVEN" : "PENDING",
      patientName: doc.patientName,
      hospitalNumber: doc.patient?.hospitalNumber,
      issuedBy: doc.createdBy ? `Dr. ${doc.createdBy.firstName} ${doc.createdBy.lastName}` : undefined,
      detail: doc.procedureName,
    });
  } catch {
    return res.status(500).json({ valid: false, error: "Verification failed" });
  }
});

export default router;
