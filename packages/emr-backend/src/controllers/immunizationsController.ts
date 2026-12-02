import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { NPI_SCHEDULE, PAEDIATRIC_AGE_LIMIT_YEARS, UserRole, formatAge, immunisationSchedule } from "@emr/shared";
import { sendWhatsappMessage } from "../services/whatsappService";

// Immunisation (Nigerian NPI schedule) for children: each child's schedule with due
// dates and status, recording doses, the "vaccines due" list for nurses, and
// WhatsApp reminders to the parent.

const router = Router();
router.use(authenticate);

const CLINICAL = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN] as const;

// Express 4 doesn't pass rejected async handlers to the error middleware (the request
// would hang), so each handler here goes through this wrapper.
const safe = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (err: any) {
    if (res.headersSent) return;
    if (err?.code === "P2002") return res.status(409).json({ error: "This vaccine dose is already recorded for this child." });
    if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
    console.error("Immunisations error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const patientSelect = {
  id: true, firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true, gender: true,
  phone: true, nextOfKinFirstName: true, nextOfKinLastName: true, nextOfKinPhone: true, nextOfKinRelationship: true,
} as const;

// GET /api/immunizations/patient/:patientId — schedule + records
router.get("/patient/:patientId", authorize(...CLINICAL, UserRole.RECEPTIONIST), safe(async (req: AuthRequest, res: Response) => {
  const patient = await prisma.patient.findUnique({ where: { id: req.params.patientId as string }, select: patientSelect });
  if (!patient) return res.status(404).json({ error: "Patient not found" });
  const records = await prisma.immunization.findMany({
    where: { patientId: patient.id },
    orderBy: { givenAt: "asc" },
    include: { givenBy: { select: { firstName: true, lastName: true } } },
  });
  const schedule = immunisationSchedule(patient.dob, patient.gender, records.map((r) => ({ code: r.code, givenAt: r.givenAt })));
  return res.json({ patient, schedule, records });
}));

// POST /api/immunizations/patient/:patientId — record a dose
router.post("/patient/:patientId", authorize(...CLINICAL), safe(async (req: AuthRequest, res: Response) => {
  const patientId = req.params.patientId as string;
  const { code, givenAt, batchNo, site, notes, givenElsewhere } = req.body || {};
  const entry = NPI_SCHEDULE.find((d) => d.code === code);
  if (!entry) return res.status(400).json({ error: "Unknown vaccine" });
  const when = givenAt ? new Date(givenAt) : new Date();
  if (isNaN(when.getTime()) || when.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: "Enter a valid date given (not in the future)" });
  }
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { dob: true } });
  if (!patient) return res.status(404).json({ error: "Patient not found" });
  if (patient.dob && when.getTime() < new Date(patient.dob).getTime() - 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: "The date given can't be before the date of birth" });
  }
  // Given here: the batch number is needed for traceability.
  if (!givenElsewhere && !(typeof batchNo === "string" && batchNo.trim())) {
    return res.status(400).json({ error: "Enter the vaccine batch number" });
  }
  const record = await prisma.immunization.create({
    data: {
      patientId, code, vaccine: entry.vaccine, dose: entry.dose, givenAt: when,
      batchNo: batchNo?.trim() || null, site: site?.trim() || entry.route || null, notes: notes?.trim() || null,
      givenElsewhere: !!givenElsewhere, givenById: req.user!.id,
    },
  });
  return res.status(201).json(record);
}));

// DELETE /api/immunizations/:id — remove a record entered by mistake
router.delete("/:id", authorize(...CLINICAL), safe(async (req: AuthRequest, res: Response) => {
  await prisma.immunization.delete({ where: { id: req.params.id as string } });
  return res.json({ ok: true });
}));

// GET /api/immunizations/due?within=7 — children with doses due now, overdue, or due
// within the next `within` days (default 7).
router.get("/due", authorize(...CLINICAL, UserRole.RECEPTIONIST), safe(async (req: AuthRequest, res: Response) => {
  const within = Math.min(60, Math.max(0, parseInt(String(req.query.within ?? "7"), 10) || 0));
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - PAEDIATRIC_AGE_LIMIT_YEARS);
  const children = await prisma.patient.findMany({
    where: { dob: { gte: cutoff } },
    select: { ...patientSelect, immunizations: { select: { code: true, givenAt: true } } },
  });
  const horizon = new Date(Date.now() + within * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = children
    .map((c) => {
      const schedule = immunisationSchedule(c.dob, c.gender, c.immunizations);
      const due = schedule.filter((e) => e.status === "DUE" || e.status === "OVERDUE" || (e.status === "UPCOMING" && e.dueDate <= horizon));
      if (due.length === 0) return null;
      const { immunizations, ...patient } = c;
      return {
        patient,
        age: formatAge(c.dob, { estimated: c.dobEstimated }),
        overdue: due.filter((e) => e.status === "OVERDUE").length,
        earliestDue: due[0].dueDate,
        due: due.map((e) => ({ code: e.code, vaccine: e.vaccine, dose: e.dose, dueDate: e.dueDate, status: e.status })),
      };
    })
    .filter(Boolean) as any[];
  rows.sort((a, b) => (a.earliestDue < b.earliestDue ? -1 : a.earliestDue > b.earliestDue ? 1 : 0));
  return res.json(rows);
}));

// POST /api/immunizations/patient/:patientId/remind — WhatsApp the parent the doses due
router.post("/patient/:patientId/remind", authorize(...CLINICAL, UserRole.RECEPTIONIST), safe(async (req: AuthRequest, res: Response) => {
  const patient = await prisma.patient.findUnique({
    where: { id: req.params.patientId as string },
    select: { ...patientSelect, immunizations: { select: { code: true, givenAt: true } } },
  });
  if (!patient) return res.status(404).json({ error: "Patient not found" });
  const phone = patient.nextOfKinPhone || patient.phone;
  if (!phone) return res.status(400).json({ error: "No phone number for this child's parent/guardian" });
  const due = immunisationSchedule(patient.dob, patient.gender, patient.immunizations).filter(
    (e) => e.status === "DUE" || e.status === "OVERDUE" || (e.status === "UPCOMING" && e.dueDate <= new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10))
  );
  if (due.length === 0) return res.status(400).json({ error: "No vaccines due for this child" });
  const parent = patient.nextOfKinFirstName ? `${patient.nextOfKinFirstName}` : "Parent/Guardian";
  const list = due.map((e) => `• ${e.vaccine} (${e.dose}) — ${e.status === "OVERDUE" ? "overdue since" : "due"} ${new Date(e.dueDate).toLocaleDateString("en-GB", { timeZone: "UTC" })}`).join("\n");
  const msg = `Hello ${parent}, this is a reminder that ${patient.firstName} ${patient.lastName} (${patient.hospitalNumber}) is due for these vaccines:\n\n${list}\n\nPlease bring the child and the immunisation card to the hospital. Thank you.`;
  try {
    await sendWhatsappMessage(phone, msg);
  } catch (e: any) {
    return res.status(502).json({ error: `WhatsApp message could not be sent: ${e?.message || "unknown error"}` });
  }
  return res.json({ ok: true, sentTo: phone, vaccines: due.length });
}));

export default router;
