import { Router, Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "../lib/prisma";
import { listCurrentPatients } from "../lib/currentPatients";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import {
  NotificationType, UserRole, calculateSofa, fluidBalance, gcsTotal, icuAlerts, isIcuLevel, meanArterialPressure,
} from "@emr/shared";
import { notifyRoles } from "../lib/notify";

// ICU / HDU: a doctor moves an admitted patient into critical care (an IcuStay on the
// admission). Nurses then keep the hourly chart (vitals, GCS, ventilation, fluid
// balance), running infusions and a daily SOFA score. The ward, bed and bed charge
// are unchanged — transfer the patient to the ICU ward the usual way if needed.

const router = Router();
router.use(authenticate);

const CLINICAL = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN] as const;
const PRESCRIBER = [UserRole.DOCTOR, UserRole.ADMIN] as const;
const DAY = 24 * 60 * 60 * 1000;
const STAY_OUTCOMES = ["Stepped down to ward", "Transferred out", "Discharged", "Died"];

// Express 4 doesn't pass rejected async handlers to the error middleware.
const safe = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (err: any) {
    if (res.headersSent) return;
    if (err?.code === "P2034") return res.status(409).json({ error: "Another staff member updated this chart. Refresh and review before retrying." });
    if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
    console.error("ICU error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.round(n); };
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const bool = (v: unknown) => (v === true || v === "true" ? true : v === false || v === "false" ? false : null);
const inRange = (v: number | null, lo: number, hi: number) => v == null || (v >= lo && v <= hi);

function when(v: unknown): Date | null {
  const d = v ? new Date(v as string) : new Date();
  if (isNaN(d.getTime()) || d.getTime() > Date.now() + 10 * 60 * 1000) return null;
  return d;
}

const activeStay = (admissionId: string, db: Prisma.TransactionClient = prisma) =>
  db.icuStay.findFirst({ where: { admissionId, endedAt: null }, orderBy: { startedAt: "desc" } });

// Serialize stay and infusion mutations, including the reads used to build audit rows.
// A conflicting write is rejected; never send a success response before commit.
type ChartResult = { status: number; body: unknown };
const chartResult = (status: number, body: unknown): ChartResult => ({ status, body });
async function chartWrite(res: Response, work: (tx: Prisma.TransactionClient) => Promise<ChartResult>) {
  const result = await prisma.$transaction(work, { isolationLevel: "Serializable" });
  return res.status(result.status).json(result.body);
}

/** Latest reading of each vital in the last `hours`, so a fluids-only entry doesn't hide them. */
function latest(obs: any[], hours: number) {
  const since = Date.now() - hours * 3600000;
  const recent = obs.filter((o) => new Date(o.recordedAt).getTime() >= since);
  const pick = (k: string) => { for (let i = recent.length - 1; i >= 0; i--) if (recent[i][k] != null) return recent[i][k]; return null; };
  const gcsRows = obs.filter((o) => o.gcsTotal != null);
  return {
    heartRate: pick("heartRate"), bloodPressureSystolic: pick("bloodPressureSystolic"), bloodPressureDiastolic: pick("bloodPressureDiastolic"),
    respiratoryRate: pick("respiratoryRate"), spo2: pick("spo2"), temperature: pick("temperature"), bloodGlucose: pick("bloodGlucose"),
    gcs: gcsRows.length ? gcsRows[gcsRows.length - 1].gcsTotal : null,
    previousGcs: gcsRows.length > 1 ? gcsRows[gcsRows.length - 2].gcsTotal : null,
    oxygenDevice: pick("oxygenDevice"), fio2: pick("fio2"), ventMode: pick("ventMode"),
  };
}

function summarise(obs: any[], infusions: any[], sofa: any[]) {
  const since = new Date(Date.now() - DAY);
  const last24 = obs.filter((o) => new Date(o.recordedAt) >= since);
  const reading = latest(obs, 6);
  const lastSofa = sofa.length ? sofa[sofa.length - 1] : null;
  return {
    latest: { ...reading, map: meanArterialPressure(reading.bloodPressureSystolic, reading.bloodPressureDiastolic) },
    balance24h: fluidBalance(last24),
    balanceTotal: fluidBalance(obs),
    alerts: icuAlerts(reading),
    latestObservationAt: obs.length ? obs[obs.length - 1].recordedAt : null,
    runningInfusions: infusions.filter((i) => !i.stoppedAt).length,
    sofa: lastSofa ? { total: lastSofa.total, assessedAt: lastSofa.assessedAt, previous: sofa.length > 1 ? sofa[sofa.length - 2].total : null } : null,
  };
}

// GET /api/icu/board — patients currently in ICU or HDU
// GET /api/icu/current-patients — patients on admission (ICU/HDU needs an admission), for the dropdown
router.get("/current-patients", authorize(...CLINICAL), safe(async (_req, res) => {
  return res.json(await listCurrentPatients({ admittedOnly: true }));
}));

router.get("/board", authorize(...CLINICAL), safe(async (_req, res) => {
  const stays = await prisma.icuStay.findMany({
    where: { endedAt: null },
    orderBy: { startedAt: "asc" },
    include: {
      admission: {
        select: {
          id: true, status: true, admissionDiagnosis: true,
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true } },
          ward: { select: { name: true } }, bed: { select: { bedNo: true } },
        },
      },
    },
  });
  const rows = [];
  for (const stay of stays) {
    const since = new Date(Math.max(new Date(stay.startedAt).getTime(), Date.now() - 2 * DAY));
    const [obs, infusions, sofa] = await Promise.all([
      prisma.icuObservation.findMany({ where: { admissionId: stay.admissionId, recordedAt: { gte: since } }, orderBy: { recordedAt: "asc" } }),
      prisma.icuInfusion.findMany({ where: { admissionId: stay.admissionId, stoppedAt: null } }),
      prisma.icuSofaScore.findMany({ where: { admissionId: stay.admissionId }, orderBy: { assessedAt: "asc" } }),
    ]);
    const { admission, ...s } = stay;
    rows.push({ stay: s, admission, summary: summarise(obs, infusions, sofa) });
  }
  return res.json(rows);
}));

// GET /api/icu/admissions/:admissionId — the ICU chart
router.get("/admissions/:admissionId", authorize(...CLINICAL), safe(async (req, res) => {
  const admission = await prisma.admission.findUniqueOrThrow({
    where: { id: req.params.admissionId as string },
    select: {
      id: true, status: true, admissionDate: true, dischargeDate: true, admissionDiagnosis: true,
      patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true } },
      ward: { select: { name: true } }, bed: { select: { bedNo: true } },
    },
  });
  const by = { select: { firstName: true, lastName: true } };
  const [stays, observations, infusions, sofa] = await Promise.all([
    prisma.icuStay.findMany({ where: { admissionId: admission.id }, orderBy: { startedAt: "asc" }, include: { startedBy: by, endedBy: by } }),
    prisma.icuObservation.findMany({ where: { admissionId: admission.id }, orderBy: { recordedAt: "asc" }, include: { recordedBy: by } }),
    prisma.icuInfusion.findMany({ where: { admissionId: admission.id }, orderBy: { startedAt: "asc" }, include: { startedBy: by, stoppedBy: by, changes: { orderBy: { changedAt: "asc" }, include: { changedBy: by } } } }),
    prisma.icuSofaScore.findMany({ where: { admissionId: admission.id }, orderBy: { assessedAt: "asc" }, include: { recordedBy: by } }),
  ]);
  const current = stays.find((s) => !s.endedAt) ?? null;
  return res.json({ admission, stays, currentStay: current, observations, infusions, sofa, summary: summarise(observations, infusions, sofa) });
}));

// POST /api/icu/admissions/:admissionId/stays — move into ICU / HDU (doctor)
router.post("/admissions/:admissionId/stays", authorize(...PRESCRIBER), safe(async (req, res) => {
  const admissionId = req.params.admissionId as string;
  const { level, reason } = req.body || {};
  if (!isIcuLevel(level)) return res.status(400).json({ error: "Choose ICU or HDU" });
  return chartWrite(res, async (tx) => {
    const admission = await tx.admission.findUniqueOrThrow({ where: { id: admissionId }, select: { status: true } });
    if (admission.status === "DISCHARGED") return chartResult(400, { error: "This patient has been discharged" });
    if (await activeStay(admissionId, tx)) return chartResult(409, { error: "This patient is already in ICU / HDU" });
    const stay = await tx.icuStay.create({ data: { admissionId, level, reason: str(reason), startedById: req.user!.id } });
    return chartResult(201, stay);
  });
}));

// PATCH /api/icu/stays/:id — change level (ICU ⇄ HDU) or end the stay (doctor)
router.patch("/stays/:id", authorize(...PRESCRIBER), safe(async (req, res) => {
  const { level, end, outcome } = req.body || {};
  return chartWrite(res, async (tx) => {
    const stay = await tx.icuStay.findUniqueOrThrow({ where: { id: req.params.id as string } });
    if (stay.endedAt) return chartResult(400, { error: "This ICU / HDU stay has already ended" });
    if (end) {
      if (!STAY_OUTCOMES.includes(outcome)) return chartResult(400, { error: `Choose an outcome: ${STAY_OUTCOMES.join(", ")}` });
      const now = new Date();
      const running = await tx.icuInfusion.findMany({ where: { admissionId: stay.admissionId, stoppedAt: null }, select: { id: true, rateMlHr: true, dose: true } });
      if (running.length) {
        await tx.icuInfusion.updateMany({ where: { id: { in: running.map((i) => i.id) }, stoppedAt: null }, data: { stoppedAt: now, stoppedById: req.user!.id } });
        await tx.icuInfusionChange.createMany({ data: running.map((i) => ({ infusionId: i.id, action: "STOP", fromRateMlHr: i.rateMlHr, toRateMlHr: 0, fromDose: i.dose, reason: `ICU / HDU stay ended (${outcome})`, changedAt: now, changedById: req.user!.id })) });
      }
      return chartResult(200, await tx.icuStay.update({ where: { id: stay.id }, data: { endedAt: now, endedById: req.user!.id, outcome } }));
    }
    if (!isIcuLevel(level)) return chartResult(400, { error: "Choose ICU or HDU" });
    return chartResult(200, await tx.icuStay.update({ where: { id: stay.id }, data: { level } }));
  });
}));

// POST /api/icu/admissions/:admissionId/observations — one line of the hourly chart
router.post("/admissions/:admissionId/observations", authorize(...CLINICAL), safe(async (req, res) => {
  const admissionId = req.params.admissionId as string;
  if (!(await activeStay(admissionId))) return res.status(400).json({ error: "Move the patient into ICU / HDU before charting here" });
  const b = req.body || {};
  const recordedAt = when(b.recordedAt);
  if (!recordedAt) return res.status(400).json({ error: "Enter a valid time (not in the future)" });
  const gcs = gcsTotal(num(b.gcsEye), b.gcsVerbal === "T" ? "T" : num(b.gcsVerbal), num(b.gcsMotor));
  const data = {
    heartRate: int(b.heartRate), bloodPressureSystolic: int(b.bloodPressureSystolic), bloodPressureDiastolic: int(b.bloodPressureDiastolic),
    respiratoryRate: int(b.respiratoryRate), spo2: num(b.spo2), temperature: num(b.temperature), cvp: num(b.cvp),
    gcsEye: int(b.gcsEye), gcsVerbal: b.gcsVerbal === "T" ? "T" : int(b.gcsVerbal)?.toString() ?? null, gcsMotor: int(b.gcsMotor), gcsTotal: gcs.total,
    pupils: str(b.pupils), rass: int(b.rass), painScore: int(b.painScore),
    oxygenDevice: str(b.oxygenDevice), fio2: int(b.fio2), oxygenFlowLMin: num(b.oxygenFlowLMin),
    ventMode: str(b.ventMode), peep: num(b.peep), tidalVolumeMl: int(b.tidalVolumeMl), setRate: int(b.setRate), peakPressure: num(b.peakPressure),
    ivIntakeMl: num(b.ivIntakeMl), enteralIntakeMl: num(b.enteralIntakeMl), oralIntakeMl: num(b.oralIntakeMl),
    urineMl: num(b.urineMl), drainMl: num(b.drainMl), ngMl: num(b.ngMl), otherOutputMl: num(b.otherOutputMl),
    bloodGlucose: num(b.bloodGlucose), notes: str(b.notes),
  };
  if (Object.entries(data).every(([k, v]) => k === "gcsTotal" || v === null)) return res.status(400).json({ error: "Enter at least one observation" });
  const checks: [number | null, number, number, string][] = [
    [data.heartRate, 20, 250, "Heart rate"], [data.bloodPressureSystolic, 30, 300, "Systolic BP"], [data.bloodPressureDiastolic, 10, 200, "Diastolic BP"],
    [data.respiratoryRate, 0, 80, "Respiratory rate"], [data.spo2, 30, 100, "SpO₂"], [data.temperature, 25, 45, "Temperature (°C)"],
    [data.fio2, 21, 100, "FiO₂ (%)"], [data.rass, -5, 4, "RASS"], [data.painScore, 0, 10, "Pain score"], [data.bloodGlucose, 0.5, 60, "Blood glucose (mmol/L)"],
  ];
  for (const [v, lo, hi, name] of checks) if (!inRange(v, lo, hi)) return res.status(400).json({ error: `${name} should be between ${lo} and ${hi}` });
  if ((data.gcsEye != null || data.gcsMotor != null || data.gcsVerbal != null) && gcs.total == null)
    return res.status(400).json({ error: "Enter all three GCS parts: eyes 1–4, verbal 1–5 (or T if intubated), motor 1–6" });

  // Previous readings, for a GCS drop and urine per hour.
  const [prevGcs, prevUrine] = await Promise.all([
    prisma.icuObservation.findFirst({ where: { admissionId, gcsTotal: { not: null }, recordedAt: { lt: recordedAt } }, orderBy: { recordedAt: "desc" }, select: { gcsTotal: true } }),
    prisma.icuObservation.findFirst({ where: { admissionId, urineMl: { not: null }, recordedAt: { lt: recordedAt } }, orderBy: { recordedAt: "desc" }, select: { recordedAt: true } }),
  ]);
  let urineMlPerHour: number | null = null;
  if (data.urineMl != null && prevUrine) {
    const hours = (recordedAt.getTime() - new Date(prevUrine.recordedAt).getTime()) / 3600000;
    if (hours >= 0.5 && hours <= 4) urineMlPerHour = Math.round(data.urineMl / hours);
  }
  const obs = await prisma.icuObservation.create({ data: { admissionId, recordedById: req.user!.id, recordedAt, ...data } });
  const alerts = icuAlerts({ ...data, gcs: gcs.total, previousGcs: prevGcs?.gcsTotal ?? null, urineMlPerHour });
  const urgent = alerts.filter((a) => a.level === "URGENT");
  if (urgent.length) {
    const a = await prisma.admission.findUnique({
      where: { id: admissionId },
      select: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } }, ward: { select: { name: true } }, bed: { select: { bedNo: true } } },
    });
    if (a) {
      const p = a.patient;
      const where = [a.ward?.name, a.bed ? `bed ${a.bed.bedNo}` : null].filter(Boolean).join(", ");
      try {
        await notifyRoles([UserRole.DOCTOR], NotificationType.GENERAL, `URGENT ICU: ${p.firstName} ${p.lastName}`,
          `${p.firstName} ${p.lastName} (${p.hospitalNumber})${where ? `, ${where}` : ""}: ${urgent.map((x) => x.text).join("; ")}. Review now.`,
          { admissionId, type: "ICU_ALERT" });
      } catch (e) { console.error("ICU alert failed:", e); }
    }
  }
  return res.status(201).json({ observation: obs, alerts, gcs: gcs.text, urineMlPerHour });
}));

// POST /api/icu/admissions/:admissionId/infusions — start an infusion
router.post("/admissions/:admissionId/infusions", authorize(...CLINICAL), safe(async (req, res) => {
  const admissionId = req.params.admissionId as string;
  const b = req.body || {};
  const drug = str(b.drug);
  if (!drug) return res.status(400).json({ error: "Enter the drug" });
  const rate = num(b.rateMlHr);
  if ((b.rateMlHr != null && b.rateMlHr !== "" && rate == null) || !inRange(rate, 0, 1000)) return res.status(400).json({ error: "Enter a valid rate (0–1000 ml/h)" });
  const startedAt = when(b.startedAt);
  if (!startedAt) return res.status(400).json({ error: "Enter a valid start time (not in the future)" });
  return chartWrite(res, async (tx) => {
    if (!(await activeStay(admissionId, tx))) return chartResult(400, { error: "Move the patient into ICU / HDU first" });
    const inf = await tx.icuInfusion.create({
      data: {
        admissionId, drug, concentration: str(b.concentration), rateMlHr: rate, dose: str(b.dose), notes: str(b.notes), startedAt, startedById: req.user!.id,
        changes: { create: { action: "START", toRateMlHr: rate, toDose: str(b.dose), changedAt: startedAt, changedById: req.user!.id } },
      },
    });
    return chartResult(201, inf);
  });
}));

// PATCH /api/icu/infusions/:id — change the rate / dose, or stop it
router.patch("/infusions/:id", authorize(...CLINICAL), safe(async (req, res) => {
  const b = req.body || {};
  return chartWrite(res, async (tx) => {
    const inf = await tx.icuInfusion.findUniqueOrThrow({ where: { id: req.params.id as string } });
    if (inf.stoppedAt) return chartResult(400, { error: "This infusion has already been stopped" });
    const now = new Date();
    const userId = req.user!.id;
    const reason = str(b.reason);
    const fromRateMlHr = inf.rateMlHr, fromDose = inf.dose;
    if (b.stop) {
      const updated = await tx.icuInfusion.update({ where: { id: inf.id }, data: { stoppedAt: now, stoppedById: userId } });
      await tx.icuInfusionChange.create({ data: { infusionId: inf.id, action: "STOP", fromRateMlHr, toRateMlHr: 0, fromDose, reason, changedAt: now, changedById: userId } });
      return chartResult(200, updated);
    }
    const rate = num(b.rateMlHr);
    if ((b.rateMlHr != null && b.rateMlHr !== "" && rate == null) || !inRange(rate, 0, 1000)) return chartResult(400, { error: "Enter a valid rate (0–1000 ml/h)" });
    const newRate = rate ?? inf.rateMlHr;
    const newDose = str(b.dose) ?? inf.dose;
    if (newRate === inf.rateMlHr && newDose === inf.dose) return chartResult(400, { error: "Enter a new rate or dose" });
    const updated = await tx.icuInfusion.update({ where: { id: inf.id }, data: { rateMlHr: newRate, dose: newDose } });
    await tx.icuInfusionChange.create({ data: { infusionId: inf.id, action: "CHANGE", fromRateMlHr, toRateMlHr: newRate, fromDose, toDose: newDose, reason, changedAt: now, changedById: userId } });
    return chartResult(200, updated);
  });
}));

// POST /api/icu/admissions/:admissionId/sofa — daily SOFA score (doctor)
router.post("/admissions/:admissionId/sofa", authorize(...PRESCRIBER), safe(async (req, res) => {
  const admissionId = req.params.admissionId as string;
  if (!(await activeStay(admissionId))) return res.status(400).json({ error: "Move the patient into ICU / HDU first" });
  const b = req.body || {};
  const input = {
    pao2Fio2: num(b.pao2Fio2), respiratorySupport: bool(b.respiratorySupport), plateletsK: num(b.plateletsK),
    bilirubinUmolL: num(b.bilirubinUmolL), cardiovascular: int(b.cardiovascular), gcs: int(b.gcs),
    creatinineUmolL: num(b.creatinineUmolL), urineMl24h: num(b.urineMl24h),
  };
  if (!inRange(input.gcs, 3, 15)) return res.status(400).json({ error: "GCS should be 3–15" });
  if (!inRange(input.cardiovascular, 0, 4)) return res.status(400).json({ error: "Choose the cardiovascular support" });
  if (!inRange(input.pao2Fio2, 20, 700)) return res.status(400).json({ error: "PaO₂/FiO₂ should be 20–700 (e.g. PaO₂ 80 mmHg on FiO₂ 0.4 = 200)" });
  if (Object.values(input).every((v) => v == null)) return res.status(400).json({ error: "Enter at least one SOFA component" });
  const result = calculateSofa(input);
  const assessedAt = when(b.assessedAt);
  if (!assessedAt) return res.status(400).json({ error: "Enter a valid time (not in the future)" });
  const rec = await prisma.icuSofaScore.create({
    data: { admissionId, recordedById: req.user!.id, assessedAt, ...input, total: result.total, breakdown: result as any },
  });
  return res.status(201).json({ score: rec, result });
}));

export default router;
