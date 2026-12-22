import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { listCurrentPatients } from "../lib/currentPatients";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { FERTILITY_CYCLE_TYPES, FERTILITY_DIAGNOSES, FERTILITY_OUTCOMES, UserRole, classifySemen, follicleSummary, isIvfCycle, parseFollicles } from "@emr/shared";
import { searchWhere } from "../lib/search";

// Fertility clinic: a doctor opens a couple record (the woman, and her partner as a
// registered patient or by name), records the work-up and diagnosis, and runs
// treatment cycles — ovulation induction, IUI, IVF / ICSI, frozen embryo transfer —
// with follicle-tracking scans, trigger, procedure, transfer, βhCG and outcome.
// Semen analyses are scored against the WHO 2021 reference limits.

const router = Router();
router.use(authenticate);

const CLINICAL = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN] as const;
const PRESCRIBER = [UserRole.DOCTOR, UserRole.ADMIN] as const;
const SEMEN = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN, UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN] as const;
const OPEN_CYCLE = ["ACTIVE", "TRIGGERED", "PROCEDURE_DONE"];
const COUPLE_STATUS = ["ACTIVE", "PREGNANT", "CLOSED"];

const safe = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (err: any) {
    if (res.headersSent) return;
    if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
    console.error("Fertility error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.round(n); };
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const inRange = (v: number | null, lo: number, hi: number) => v == null || (v >= lo && v <= hi);
function when(v: unknown, required = false): Date | null | undefined {
  if (!v) return required ? undefined : null;
  const d = new Date(v as string);
  if (isNaN(d.getTime()) || d.getTime() > Date.now() + 10 * 60 * 1000) return undefined;
  return d;
}
const person = { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true, phone: true } };
const by = { select: { firstName: true, lastName: true } };
const follicles = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((x) => !isNaN(x) && x > 0 && x < 60) : parseFollicles(typeof v === "string" ? v : null));

// GET /api/fertility/couples?status=ACTIVE
router.get("/couples", authorize(...CLINICAL), safe(async (req, res) => {
  const status = COUPLE_STATUS.includes(String(req.query.status)) ? String(req.query.status) : undefined;
  const couples = await prisma.fertilityCouple.findMany({
    where: status ? { status } : {},
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      female: person, male: person,
      cycles: { orderBy: { cycleStartDate: "desc" }, take: 1, select: { id: true, type: true, status: true, cycleStartDate: true, outcome: true } },
      semenAnalyses: { orderBy: { collectedAt: "desc" }, take: 1, select: { diagnosis: true, collectedAt: true } },
    },
  });
  return res.json(couples);
}));

// GET /api/fertility/current-patients — patients on admission or on today's triage queue, for the dropdown
router.get("/current-patients", authorize(...CLINICAL), safe(async (req, res) => {
  const gender = req.query.gender === "MALE" || req.query.gender === "FEMALE" ? (req.query.gender as "MALE" | "FEMALE") : undefined;
  return res.json(await listCurrentPatients({ gender }));
}));

// GET /api/fertility/patient-search?q=&gender=FEMALE
router.get("/patient-search", authorize(...CLINICAL), safe(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json([]);
  const gender = req.query.gender === "MALE" || req.query.gender === "FEMALE" ? req.query.gender : undefined;
  const where: any = searchWhere(q, (w) => [
    { firstName: { contains: w, mode: "insensitive" as const } },
    { lastName: { contains: w, mode: "insensitive" as const } },
    { hospitalNumber: { contains: w, mode: "insensitive" as const } },
    { phone: { contains: w } },
  ]);
  if (gender) where.gender = gender;
  return res.json(await prisma.patient.findMany({ where, take: 15, orderBy: { lastName: "asc" }, select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true } }));
}));

// POST /api/fertility/couples — open a couple record (doctor)
router.post("/couples", authorize(...PRESCRIBER), safe(async (req, res) => {
  const b = req.body || {};
  if (!b.femalePatientId) return res.status(400).json({ error: "Choose the woman" });
  const female = await prisma.patient.findUnique({ where: { id: b.femalePatientId }, select: { gender: true } });
  if (!female) return res.status(404).json({ error: "Patient not found" });
  if (female.gender !== "FEMALE") return res.status(400).json({ error: "The first partner should be the woman (a female patient)" });
  if (b.malePatientId) {
    const male = await prisma.patient.findUnique({ where: { id: b.malePatientId }, select: { gender: true } });
    if (!male || male.gender !== "MALE") return res.status(400).json({ error: "The partner should be a male patient, or enter his name" });
  }
  const open = await prisma.fertilityCouple.findFirst({ where: { femalePatientId: b.femalePatientId, status: "ACTIVE" }, select: { id: true } });
  if (open) return res.status(409).json({ error: "This woman already has an open fertility record", coupleId: open.id });
  const couple = await prisma.fertilityCouple.create({
    data: {
      femalePatientId: b.femalePatientId, malePatientId: b.malePatientId || null, partnerName: b.malePatientId ? null : str(b.partnerName),
      infertilityType: b.infertilityType === "Primary" || b.infertilityType === "Secondary" ? b.infertilityType : null,
      durationYears: num(b.durationYears), createdById: req.user!.id,
    },
  });
  return res.status(201).json(couple);
}));

// GET /api/fertility/couples/:id
router.get("/couples/:id", authorize(...CLINICAL), safe(async (req, res) => {
  const couple = await prisma.fertilityCouple.findUniqueOrThrow({
    where: { id: req.params.id as string },
    include: {
      female: person, male: person, createdBy: by,
      semenAnalyses: { orderBy: { collectedAt: "desc" }, include: { reportedBy: by } },
      cycles: { orderBy: { cycleStartDate: "desc" }, include: { createdBy: by, _count: { select: { scans: true } } } },
    },
  });
  return res.json(couple);
}));

// PATCH /api/fertility/couples/:id — history, work-up, diagnosis, status (doctor)
router.patch("/couples/:id", authorize(...PRESCRIBER), safe(async (req, res) => {
  const b = req.body || {};
  const data: Record<string, unknown> = {};
  if (b.diagnoses !== undefined) {
    if (!Array.isArray(b.diagnoses) || b.diagnoses.some((d: string) => !(FERTILITY_DIAGNOSES as readonly string[]).includes(d))) return res.status(400).json({ error: "Choose diagnoses from the list" });
    data.diagnoses = b.diagnoses;
  }
  if (b.status !== undefined) {
    if (!COUPLE_STATUS.includes(b.status)) return res.status(400).json({ error: "Status: ACTIVE, PREGNANT or CLOSED" });
    data.status = b.status;
    if (b.status === "CLOSED") { data.closedAt = new Date(); data.closeReason = "Closed by doctor"; }
    else { data.closedAt = null; data.closeReason = null; }
  }
  if (b.infertilityType !== undefined) data.infertilityType = b.infertilityType === "Primary" || b.infertilityType === "Secondary" ? b.infertilityType : null;
  if (b.durationYears !== undefined) data.durationYears = num(b.durationYears);
  for (const k of ["femaleHistory", "maleHistory", "notes"]) if (b[k] !== undefined) data[k] = str(b[k]);
  if (b.partnerName !== undefined) data.partnerName = str(b.partnerName);
  if (b.malePatientId !== undefined) {
    if (b.malePatientId) {
      const male = await prisma.patient.findUnique({ where: { id: b.malePatientId }, select: { gender: true } });
      if (!male || male.gender !== "MALE") return res.status(400).json({ error: "The partner should be a male patient" });
    }
    data.malePatientId = b.malePatientId || null;
  }
  if (b.workup !== undefined) {
    if (typeof b.workup !== "object" || Array.isArray(b.workup)) return res.status(400).json({ error: "Invalid work-up" });
    data.workup = Object.fromEntries(Object.entries(b.workup).map(([k, v]) => [k, typeof v === "string" ? v.trim().slice(0, 500) : v]).filter(([, v]) => v !== "" && v != null));
  }
  return res.json(await prisma.fertilityCouple.update({ where: { id: req.params.id as string }, data }));
}));

// POST /api/fertility/couples/:id/semen — semen analysis, scored on the server
router.post("/couples/:id/semen", authorize(...SEMEN), safe(async (req, res) => {
  const couple = await prisma.fertilityCouple.findUniqueOrThrow({ where: { id: req.params.id as string }, select: { id: true, malePatientId: true } });
  const b = req.body || {};
  const input = {
    volumeMl: num(b.volumeMl), concentrationMPerMl: num(b.concentrationMPerMl), totalMotilityPct: num(b.totalMotilityPct), progressivePct: num(b.progressivePct),
    morphologyNormalPct: num(b.morphologyNormalPct), vitalityPct: num(b.vitalityPct), ph: num(b.ph), wbcMPerMl: num(b.wbcMPerMl),
  };
  if (input.concentrationMPerMl == null) return res.status(400).json({ error: "Enter the sperm concentration (million per ml; 0 if none seen)" });
  for (const k of ["totalMotilityPct", "progressivePct", "morphologyNormalPct", "vitalityPct"] as const) if (!inRange(input[k], 0, 100)) return res.status(400).json({ error: "Percentages should be 0–100" });
  if (input.progressivePct != null && input.totalMotilityPct != null && input.progressivePct > input.totalMotilityPct) return res.status(400).json({ error: "Progressive motility can't exceed total motility" });
  if (!inRange(input.volumeMl, 0, 15) || !inRange(input.concentrationMPerMl, 0, 500) || !inRange(input.ph, 5, 10)) return res.status(400).json({ error: "Check the volume, concentration and pH" });
  const collectedAt = when(b.collectedAt);
  if (collectedAt === undefined) return res.status(400).json({ error: "Enter a valid collection time (not in the future)" });
  const result = classifySemen(input);
  const rec = await prisma.semenAnalysis.create({
    data: {
      coupleId: couple.id, patientId: couple.malePatientId, collectedAt: collectedAt ?? new Date(), abstinenceDays: num(b.abstinenceDays), ...input,
      totalCount: result.totalCount, diagnosis: result.diagnosis, findings: result.findings, notes: str(b.notes), reportedById: req.user!.id,
    },
  });
  return res.status(201).json({ analysis: rec, result });
}));

// POST /api/fertility/couples/:id/cycles — start a treatment cycle (doctor)
router.post("/couples/:id/cycles", authorize(...PRESCRIBER), safe(async (req, res) => {
  const couple = await prisma.fertilityCouple.findUniqueOrThrow({ where: { id: req.params.id as string }, select: { id: true, status: true } });
  if (couple.status === "CLOSED") return res.status(400).json({ error: "This fertility record is closed" });
  const b = req.body || {};
  if (!(FERTILITY_CYCLE_TYPES as readonly string[]).includes(b.type)) return res.status(400).json({ error: "Choose the cycle type" });
  const start = when(b.cycleStartDate, true);
  if (!start) return res.status(400).json({ error: "Enter day 1 of the cycle (not in the future)" });
  if (Date.now() - start.getTime() > 60 * 86400000) return res.status(400).json({ error: "Day 1 is more than 60 days ago" });
  if (await prisma.fertilityCycle.findFirst({ where: { coupleId: couple.id, status: { in: OPEN_CYCLE } } })) return res.status(409).json({ error: "Finish or cancel the open cycle first" });
  const cycle = await prisma.fertilityCycle.create({
    data: { coupleId: couple.id, type: b.type, cycleStartDate: start, protocol: str(b.protocol), medications: str(b.medications), notes: str(b.notes), createdById: req.user!.id },
  });
  return res.status(201).json(cycle);
}));

// GET /api/fertility/cycles/:id — cycle with scans and their summaries
router.get("/cycles/:id", authorize(...CLINICAL), safe(async (req, res) => {
  const cycle = await prisma.fertilityCycle.findUniqueOrThrow({
    where: { id: req.params.id as string },
    include: {
      couple: { include: { female: person, male: person } }, createdBy: by,
      scans: { orderBy: { scannedAt: "asc" }, include: { recordedBy: by } },
    },
  });
  const scans = cycle.scans.map((s) => ({
    ...s,
    cycleDay: Math.floor((new Date(s.scannedAt).getTime() - new Date(cycle.cycleStartDate).getTime()) / 86400000) + 1,
    summary: follicleSummary(s.rightFollicles as number[] | null, s.leftFollicles as number[] | null, cycle.type, s.endometriumMm),
  }));
  return res.json({ ...cycle, scans });
}));

// POST /api/fertility/cycles/:id/scans — follicle-tracking scan
router.post("/cycles/:id/scans", authorize(...CLINICAL), safe(async (req, res) => {
  const cycle = await prisma.fertilityCycle.findUniqueOrThrow({ where: { id: req.params.id as string }, select: { id: true, type: true, status: true, cycleStartDate: true } });
  if (!OPEN_CYCLE.includes(cycle.status)) return res.status(400).json({ error: "This cycle is closed" });
  const b = req.body || {};
  const right = follicles(b.rightFollicles), left = follicles(b.leftFollicles);
  const endometriumMm = num(b.endometriumMm);
  if (!inRange(endometriumMm, 0, 30)) return res.status(400).json({ error: "Endometrium should be 0–30 mm" });
  if (right.length + left.length > 60) return res.status(400).json({ error: "Too many follicles listed" });
  const scannedAt = when(b.scannedAt);
  if (scannedAt === undefined) return res.status(400).json({ error: "Enter a valid scan time (not in the future)" });
  if (scannedAt && scannedAt < new Date(cycle.cycleStartDate)) return res.status(400).json({ error: "The scan can't be before day 1 of the cycle" });
  if (endometriumMm == null && right.length + left.length === 0 && !str(b.notes)) return res.status(400).json({ error: "Enter follicle sizes, endometrium or a note" });
  const scan = await prisma.follicleScan.create({
    data: { cycleId: cycle.id, scannedAt: scannedAt ?? new Date(), endometriumMm, rightFollicles: right, leftFollicles: left, oestradiol: num(b.oestradiol), notes: str(b.notes), recordedById: req.user!.id },
  });
  return res.status(201).json({ scan, summary: follicleSummary(right, left, cycle.type, endometriumMm) });
}));

// POST /api/fertility/cycles/:id/hcg — βhCG result (nurse or doctor)
router.post("/cycles/:id/hcg", authorize(...CLINICAL), safe(async (req, res) => {
  const cycle = await prisma.fertilityCycle.findUniqueOrThrow({ where: { id: req.params.id as string }, select: { id: true, status: true } });
  if (cycle.status === "CANCELLED") return res.status(400).json({ error: "This cycle was cancelled" });
  const v = num(req.body?.betaHcg);
  if (v == null || v < 0 || v > 500000) return res.status(400).json({ error: "Enter the βhCG in IU/L" });
  const at = when(req.body?.betaHcgAt);
  if (at === undefined) return res.status(400).json({ error: "Enter a valid date (not in the future)" });
  return res.json(await prisma.fertilityCycle.update({ where: { id: cycle.id }, data: { betaHcg: v, betaHcgAt: at ?? new Date() } }));
}));

// PATCH /api/fertility/cycles/:id — { action: trigger | procedure | transfer | outcome | cancel | update } (doctor)
router.patch("/cycles/:id", authorize(...PRESCRIBER), safe(async (req, res) => {
  const cycle = await prisma.fertilityCycle.findUniqueOrThrow({ where: { id: req.params.id as string } });
  const b = req.body || {};
  const ivf = isIvfCycle(cycle.type);
  const closed = !OPEN_CYCLE.includes(cycle.status);
  if (closed && b.action !== "outcome") return res.status(400).json({ error: "This cycle is closed" });
  let data: Record<string, unknown> = {};
  switch (b.action) {
    case "update":
      data = { protocol: str(b.protocol), medications: str(b.medications), notes: str(b.notes) };
      break;
    case "trigger": {
      const at = when(b.triggerAt);
      if (at === undefined) return res.status(400).json({ error: "Enter a valid trigger time" });
      if (!str(b.triggerDrug)) return res.status(400).json({ error: "Enter the trigger drug (e.g. hCG 5000 IU, or agonist)" });
      data = { triggerAt: at ?? new Date(), triggerDrug: str(b.triggerDrug), status: "TRIGGERED" };
      break;
    }
    case "procedure": {
      if (cycle.type === "Natural / timed intercourse" || cycle.type === "Ovulation induction" || cycle.type === "Frozen embryo transfer") return res.status(400).json({ error: "No IUI or egg collection in this cycle type" });
      const at = when(b.procedureAt);
      if (at === undefined) return res.status(400).json({ error: "Enter a valid date" });
      const retrieved = int(b.oocytesRetrieved), mature = int(b.matureOocytes), fert = int(b.fertilised);
      if (ivf) {
        if (retrieved == null) return res.status(400).json({ error: "Enter the number of eggs collected" });
        if (!inRange(retrieved, 0, 80) || (mature != null && mature > retrieved) || (fert != null && fert > retrieved)) return res.status(400).json({ error: "Mature and fertilised eggs can't exceed the number collected" });
      }
      data = { procedureAt: at ?? new Date(), oocytesRetrieved: ivf ? retrieved : null, matureOocytes: ivf ? mature : null, fertilised: ivf ? fert : null, status: "PROCEDURE_DONE" };
      break;
    }
    case "transfer": {
      if (!ivf && cycle.type !== "Frozen embryo transfer") return res.status(400).json({ error: "Embryo transfer is for IVF, ICSI or FET cycles" });
      const at = when(b.transferAt);
      if (at === undefined) return res.status(400).json({ error: "Enter a valid date" });
      const et = int(b.embryosTransferred), frozen = int(b.embryosFrozen);
      if (et == null || et < 0 || et > 4) return res.status(400).json({ error: "Embryos transferred: 0–4" });
      if (!inRange(frozen, 0, 60)) return res.status(400).json({ error: "Check the number frozen" });
      if (cycle.fertilised != null && et + (frozen ?? 0) > cycle.fertilised) return res.status(400).json({ error: `Transferred plus frozen can't exceed the ${cycle.fertilised} fertilised` });
      data = { transferAt: at ?? new Date(), embryosTransferred: et, embryosFrozen: frozen, status: "PROCEDURE_DONE" };
      break;
    }
    case "outcome": {
      if (!(FERTILITY_OUTCOMES as readonly string[]).includes(b.outcome) || b.outcome === "Cycle cancelled") return res.status(400).json({ error: "Choose the outcome" });
      data = { outcome: b.outcome, status: "COMPLETED" };
      break;
    }
    case "cancel": {
      const reason = str(b.cancelReason);
      if (!reason) return res.status(400).json({ error: "Give the reason for cancelling" });
      data = { status: "CANCELLED", outcome: "Cycle cancelled", cancelReason: reason };
      break;
    }
    default:
      return res.status(400).json({ error: "Unknown action" });
  }
  const updated = await prisma.fertilityCycle.update({ where: { id: cycle.id }, data });
  if (b.action === "outcome" && b.outcome === "Clinical pregnancy") await prisma.fertilityCouple.update({ where: { id: cycle.coupleId }, data: { status: "PREGNANT" } });
  return res.json(updated);
}));

export default router;
