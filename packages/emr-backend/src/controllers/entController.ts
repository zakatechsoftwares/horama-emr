import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { listCurrentPatients } from "../lib/currentPatients";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { AUDIO_FREQUENCIES, ENT_PROCEDURES, TYMPANOGRAM_TYPES, UserRole, analyseAudiogram } from "@emr/shared";
import { searchWhere } from "../lib/search";
import { addServiceCharge } from "../lib/serviceCharge";

// ENT clinic: structured examination (doctor), pure-tone audiograms with
// tympanometry (doctor or nurse) graded by the WHO 2021 scale, and clinic
// procedures (doctor), optionally billed to the admission or today's visit.

const router = Router();
router.use(authenticate);

const CLINICAL = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN] as const;
const PRESCRIBER = [UserRole.DOCTOR, UserRole.ADMIN] as const;
const BILLABLE = ["PROCEDURE", "SURGICAL_PROCEDURE", "OTHER"] as const;
const SIDES = ["Right", "Left", "Bilateral"];
const ANAESTHESIA = ["None", "Topical", "Local", "General"];

const safe = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (err: any) {
    if (res.headersSent) return;
    if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
    console.error("ENT error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const str = (v: unknown, max = 4000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
function when(v: unknown): Date | null | undefined {
  if (!v) return null;
  const d = new Date(v as string);
  if (isNaN(d.getTime()) || d.getTime() > Date.now() + 10 * 60 * 1000) return undefined;
  return d;
}
/** A free-text exam section: an object of short strings, blanks dropped. */
function section(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (val && typeof val === "object" && !Array.isArray(val)) { const inner = section(val); if (inner) out[k] = inner; }
    else if (typeof val === "string" && val.trim()) out[k] = val.trim().slice(0, 500);
  }
  return Object.keys(out).length ? out : null;
}
/** Thresholds keyed by frequency, −10 to 120 dB HL in 5 dB steps; null if none. */
function thresholds(v: unknown): Record<string, number> | null | "bad" {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, number> = {};
  for (const f of AUDIO_FREQUENCIES) {
    const raw = (v as any)[f] ?? (v as any)[String(f)];
    if (raw === undefined || raw === null || raw === "") continue;
    const n = Number(raw);
    if (isNaN(n) || n < -10 || n > 120) return "bad";
    out[String(f)] = n;
  }
  return Object.keys(out).length ? out : null;
}
const person = { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true } };
const by = { select: { firstName: true, lastName: true } };

// GET /api/ent/recent — patients seen in the ENT clinic lately
router.get("/recent", authorize(...CLINICAL), safe(async (_req, res) => {
  const since = new Date(Date.now() - 30 * 86400000);
  const [assessments, audiograms, procedures] = await Promise.all([
    prisma.entAssessment.findMany({ where: { assessedAt: { gte: since } }, orderBy: { assessedAt: "desc" }, take: 100, select: { id: true, assessedAt: true, diagnosis: true, complaint: true, patient: person } }),
    prisma.audiogram.findMany({ where: { testedAt: { gte: since } }, orderBy: { testedAt: "desc" }, take: 100, select: { id: true, testedAt: true, betterEarGrade: true, patient: person } }),
    prisma.entProcedure.findMany({ where: { performedAt: { gte: since } }, orderBy: { performedAt: "desc" }, take: 100, select: { id: true, performedAt: true, procedure: true, patient: person } }),
  ]);
  const rows = [
    ...assessments.map((a) => ({ kind: "Assessment", at: a.assessedAt, text: a.diagnosis || a.complaint || "", patient: a.patient })),
    ...audiograms.map((a) => ({ kind: "Audiogram", at: a.testedAt, text: a.betterEarGrade ? `Better ear: ${a.betterEarGrade}` : "", patient: a.patient })),
    ...procedures.map((p) => ({ kind: "Procedure", at: p.performedAt, text: p.procedure, patient: p.patient })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 100);
  return res.json(rows);
}));

// GET /api/ent/current-patients — patients on admission or on today's triage queue, for the dropdown
router.get("/current-patients", authorize(...CLINICAL), safe(async (_req, res) => {
  return res.json(await listCurrentPatients());
}));

// GET /api/ent/patient-search?q=
router.get("/patient-search", authorize(...CLINICAL), safe(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json([]);
  const where = searchWhere(q, (w) => [
    { firstName: { contains: w, mode: "insensitive" as const } },
    { lastName: { contains: w, mode: "insensitive" as const } },
    { hospitalNumber: { contains: w, mode: "insensitive" as const } },
    { phone: { contains: w } },
  ]);
  return res.json(await prisma.patient.findMany({ where, take: 15, orderBy: { lastName: "asc" }, select: person.select }));
}));

// GET /api/ent/services — what a procedure can be billed as
router.get("/services", authorize(...CLINICAL), safe(async (_req, res) => {
  return res.json(await prisma.service.findMany({ where: { isActive: true, category: { in: [...BILLABLE] } }, select: { id: true, name: true, price: true }, orderBy: { name: "asc" } }));
}));

// GET /api/ent/patients/:patientId — the patient's ENT record
router.get("/patients/:patientId", authorize(...CLINICAL), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  const [patient, assessments, audiograms, procedures] = await Promise.all([
    prisma.patient.findUniqueOrThrow({ where: { id: patientId }, select: person.select }),
    prisma.entAssessment.findMany({ where: { patientId }, orderBy: { assessedAt: "desc" }, include: { recordedBy: by } }),
    prisma.audiogram.findMany({ where: { patientId }, orderBy: { testedAt: "desc" }, include: { recordedBy: by } }),
    prisma.entProcedure.findMany({ where: { patientId }, orderBy: { performedAt: "desc" }, include: { performedBy: by } }),
  ]);
  return res.json({ patient, assessments, audiograms, procedures });
}));

// POST /api/ent/patients/:patientId/assessments — structured ENT examination (doctor)
router.post("/patients/:patientId/assessments", authorize(...PRESCRIBER), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  await prisma.patient.findUniqueOrThrow({ where: { id: patientId }, select: { id: true } });
  const b = req.body || {};
  const assessedAt = when(b.assessedAt);
  if (assessedAt === undefined) return res.status(400).json({ error: "Enter a valid date (not in the future)" });
  const data = {
    complaint: str(b.complaint), history: str(b.history), ears: section(b.ears), nose: section(b.nose), throat: section(b.throat), neck: section(b.neck),
    diagnosis: str(b.diagnosis, 1000), plan: str(b.plan),
  };
  if (!data.complaint && !data.diagnosis && !data.ears && !data.nose && !data.throat && !data.neck) return res.status(400).json({ error: "Enter the complaint, findings or diagnosis" });
  const rec = await prisma.entAssessment.create({
    data: { patientId, recordedById: req.user!.id, assessedAt: assessedAt ?? new Date(), ...data, ears: (data.ears ?? undefined) as any, nose: (data.nose ?? undefined) as any, throat: (data.throat ?? undefined) as any, neck: (data.neck ?? undefined) as any },
  });
  return res.status(201).json(rec);
}));

// POST /api/ent/patients/:patientId/audiograms — pure-tone audiogram and tympanometry
router.post("/patients/:patientId/audiograms", authorize(...CLINICAL), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  await prisma.patient.findUniqueOrThrow({ where: { id: patientId }, select: { id: true } });
  const b = req.body || {};
  const t = { rightAir: thresholds(b.rightAir), rightBone: thresholds(b.rightBone), leftAir: thresholds(b.leftAir), leftBone: thresholds(b.leftBone) };
  if (Object.values(t).includes("bad")) return res.status(400).json({ error: "Thresholds should be −10 to 120 dB HL" });
  const tympRight = b.tympRight ? String(b.tympRight) : null, tympLeft = b.tympLeft ? String(b.tympLeft) : null;
  for (const v of [tympRight, tympLeft]) if (v && !(TYMPANOGRAM_TYPES as readonly string[]).includes(v)) return res.status(400).json({ error: "Tympanogram type: A, As, Ad, B or C" });
  if (!t.rightAir && !t.leftAir && !tympRight && !tympLeft) return res.status(400).json({ error: "Enter air-conduction thresholds or tympanometry" });
  const testedAt = when(b.testedAt);
  if (testedAt === undefined) return res.status(400).json({ error: "Enter a valid date (not in the future)" });
  const clean = t as Record<string, Record<string, number> | null>;
  const summary = analyseAudiogram(clean);
  const rec = await prisma.audiogram.create({
    data: {
      patientId, recordedById: req.user!.id, testedAt: testedAt ?? new Date(),
      rightAir: clean.rightAir ?? undefined, rightBone: clean.rightBone ?? undefined, leftAir: clean.leftAir ?? undefined, leftBone: clean.leftBone ?? undefined,
      tympRight, tympLeft, rightPta: summary.right.pta, leftPta: summary.left.pta, betterEarGrade: summary.betterEarGrade, summary: summary as any, notes: str(b.notes),
    },
  });
  return res.status(201).json({ audiogram: rec, summary });
}));

// POST /api/ent/patients/:patientId/procedures — clinic procedure (doctor)
router.post("/patients/:patientId/procedures", authorize(...PRESCRIBER), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  await prisma.patient.findUniqueOrThrow({ where: { id: patientId }, select: { id: true } });
  const b = req.body || {};
  if (!(ENT_PROCEDURES as readonly string[]).includes(b.procedure)) return res.status(400).json({ error: "Choose the procedure" });
  if (b.procedure === "Other" && !str(b.notes)) return res.status(400).json({ error: "Describe the procedure in the notes" });
  if (b.side && !SIDES.includes(b.side)) return res.status(400).json({ error: "Side: Right, Left or Bilateral" });
  if (b.anaesthesia && !ANAESTHESIA.includes(b.anaesthesia)) return res.status(400).json({ error: "Anaesthesia: None, Topical, Local or General" });
  const performedAt = when(b.performedAt);
  if (performedAt === undefined) return res.status(400).json({ error: "Enter a valid date (not in the future)" });
  let billing: { invoiceLineId: string | null; note: string } | null = null;
  if (b.serviceId) {
    const admission = await prisma.admission.findFirst({ where: { patientId, status: { in: ["ACTIVE", "PENDING_BED_ASSIGNMENT"] } }, select: { id: true } });
    billing = await addServiceCharge(patientId, admission?.id ?? null, b.serviceId, BILLABLE);
  }
  const rec = await prisma.entProcedure.create({
    data: {
      patientId, performedById: req.user!.id, performedAt: performedAt ?? new Date(), procedure: b.procedure, side: b.side || null, anaesthesia: b.anaesthesia || null,
      findings: str(b.findings), complications: str(b.complications), notes: str(b.notes),
      serviceId: b.serviceId || null, invoiceLineId: billing?.invoiceLineId ?? null, billingNote: billing?.note ?? null,
    },
  });
  return res.status(201).json({ procedure: rec, billing: billing?.note ?? null });
}));

export default router;
