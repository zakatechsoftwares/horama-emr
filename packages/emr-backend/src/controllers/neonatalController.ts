import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import {
  BILIRUBIN_MGDL_TO_UMOL, NotificationType, UserRole, bilirubinLevel, bilirubinThresholds, neonatalMlPerKgPerDay,
  newbornAlerts, weightChangePercent,
} from "@emr/shared";
import { notifyRoles } from "../lib/notify";
import { calculateGestationalAgeDays } from "../utils/ancCalculators";

// Newborn (SCBU / NICU) chart for admitted babies: observations, feeds, weight and
// jaundice (bilirubin against NICE thresholds), plus a board of all admitted
// newborns with their alerts. A baby is admitted the usual way (consultation →
// admit to the SCBU ward); this adds the newborn-specific charting.

const router = Router();
router.use(authenticate);

const CLINICAL = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN] as const;
/** Babies are charted here up to 3 months old. */
const NEWBORN_MAX_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

// Express 4 doesn't pass rejected async handlers to the error middleware.
const safe = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (err: any) {
    if (res.headersSent) return;
    if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
    console.error("Neonatal error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
const bool = (v: unknown) => (v === true || v === "true" ? true : v === false || v === "false" ? false : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Birth details: weight (delivery record) and gestation (recorded, else from the mother's LMP). */
async function birthInfo(patientId: string) {
  const p = await prisma.patient.findUniqueOrThrow({
    where: { id: patientId },
    select: {
      id: true, firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true, gender: true,
      gestationAtBirthWeeks: true, guardianPatientId: true, nextOfKinFirstName: true, nextOfKinLastName: true, nextOfKinPhone: true,
      bornInDeliveries: { select: { babyBirthWeightG: true, deliveryDatetime: true, babyApgar1Min: true, babyApgar5Min: true, labourRecord: { select: { ancBooking: { select: { lmp: true } } } } } },
    },
  });
  const delivery = p.bornInDeliveries[0];
  let gestationWeeks = p.gestationAtBirthWeeks;
  let gestationSource: "RECORDED" | "LMP" | null = gestationWeeks != null ? "RECORDED" : null;
  if (gestationWeeks == null && delivery?.labourRecord?.ancBooking?.lmp) {
    const days = calculateGestationalAgeDays(delivery.labourRecord.ancBooking.lmp, delivery.deliveryDatetime);
    if (days > 150 && days < 320) {
      gestationWeeks = Math.floor(days / 7) + (days % 7) / 10; // 36.3 = 36 weeks + 3 days
      gestationSource = "LMP";
    }
  }
  const { bornInDeliveries, ...patient } = p;
  return {
    patient,
    birthWeightG: delivery?.babyBirthWeightG != null ? Math.round(Number(delivery.babyBirthWeightG)) : null,
    apgar: delivery ? { oneMin: delivery.babyApgar1Min, fiveMin: delivery.babyApgar5Min } : null,
    gestationWeeks,
    gestationSource,
  };
}

const ageHours = (dob: Date | null, at: Date) => (dob ? (at.getTime() - new Date(dob).getTime()) / 3600000 : null);

/** The most recent value of each observation within the last `hours`. */
function latestReadings(obs: any[], hours: number) {
  const since = Date.now() - hours * 3600000;
  const recent = obs.filter((o) => new Date(o.recordedAt).getTime() >= since);
  const pick = (k: string) => { for (let i = recent.length - 1; i >= 0; i--) if (recent[i][k] != null) return recent[i][k]; return null; };
  return {
    temperature: pick("temperature"), heartRate: pick("heartRate"), respiratoryRate: pick("respiratoryRate"),
    spo2: pick("spo2"), bloodGlucose: pick("bloodGlucose"), apnoea: recent.some((o) => o.apnoea === true),
  };
}

function summarise(info: Awaited<ReturnType<typeof birthInfo>>, obs: any[], bili: any[]) {
  const now = new Date();
  const dob = info.patient.dob;
  const ageDays = dob ? Math.floor((now.getTime() - new Date(dob).getTime()) / DAY) : null;
  const weights = obs.filter((o) => o.weightG != null);
  const latestWeightG = weights.length ? weights[weights.length - 1].weightG : null;
  const refWeightG = latestWeightG ?? info.birthWeightG;
  const since = new Date(now.getTime() - DAY);
  const last24 = obs.filter((o) => new Date(o.recordedAt) >= since);
  const intakeMl = last24.reduce((s, o) => s + (o.feedVolumeMl || 0) + (o.ivFluidMl || 0), 0);
  const latest = obs.length ? obs[obs.length - 1] : null;
  const latestBili = bili.length ? bili[bili.length - 1] : null;
  const biliHours = latestBili && dob ? ageHours(dob, new Date(latestBili.measuredAt)) : null;
  return {
    ageDays,
    ageHours: dob ? Math.floor(ageHours(dob, now)!) : null,
    latestWeightG,
    weightChangePercent: info.birthWeightG && latestWeightG ? weightChangePercent(info.birthWeightG, latestWeightG) : null,
    intakeLast24hMl: Math.round(intakeMl),
    intakeMlPerKgPerDay: refWeightG ? Math.round((intakeMl / (refWeightG / 1000)) * 10) / 10 : null,
    targetMlPerKgPerDay: ageDays != null ? neonatalMlPerKgPerDay(ageDays + 1) : null,
    // Alerts from the latest value of each reading in the last 12 hours, so a later
    // feed-only entry doesn't hide an earlier low glucose or temperature.
    alerts: newbornAlerts(latestReadings(obs, 12)),
    latestObservationAt: latest?.recordedAt ?? null,
    bilirubin: latestBili && biliHours != null
      ? { value: latestBili.valueUmolL, measuredAt: latestBili.measuredAt, ageHours: Math.round(biliHours), level: bilirubinLevel(latestBili.valueUmolL, biliHours, info.gestationWeeks), thresholds: bilirubinThresholds(biliHours, info.gestationWeeks) }
      : null,
    phototherapy: latest?.phototherapy ?? null,
  };
}

// GET /api/neonatal/board — admitted newborns (under 3 months) with alerts
router.get("/board", authorize(...CLINICAL), safe(async (_req, res) => {
  const cutoff = new Date(Date.now() - NEWBORN_MAX_DAYS * DAY);
  const admissions = await prisma.admission.findMany({
    where: { status: { in: ["ACTIVE", "PENDING_BED_ASSIGNMENT", "PENDING_PAYMENT"] }, patient: { dob: { gte: cutoff } } },
    select: {
      id: true, status: true, admissionDate: true, admissionDiagnosis: true, patientId: true,
      ward: { select: { name: true } }, bed: { select: { bedNo: true } },
      neonatalObservations: { orderBy: { recordedAt: "asc" } },
    },
    orderBy: { admissionDate: "desc" },
  });
  const rows = [];
  for (const a of admissions) {
    const info = await birthInfo(a.patientId);
    const bili = await prisma.bilirubinMeasurement.findMany({ where: { patientId: a.patientId }, orderBy: { measuredAt: "asc" } });
    const { neonatalObservations, ...admission } = a;
    rows.push({ admission, ...info, summary: summarise(info, neonatalObservations, bili) });
  }
  return res.json(rows);
}));

// GET /api/neonatal/admissions/:admissionId — the newborn chart
router.get("/admissions/:admissionId", authorize(...CLINICAL), safe(async (req, res) => {
  const admission = await prisma.admission.findUniqueOrThrow({
    where: { id: req.params.admissionId as string },
    select: { id: true, status: true, admissionDate: true, dischargeDate: true, admissionDiagnosis: true, patientId: true, ward: { select: { name: true } }, bed: { select: { bedNo: true } } },
  });
  const info = await birthInfo(admission.patientId);
  const observations = await prisma.neonatalObservation.findMany({
    where: { admissionId: admission.id },
    orderBy: { recordedAt: "asc" },
    include: { recordedBy: { select: { firstName: true, lastName: true } } },
  });
  const bilirubin = await prisma.bilirubinMeasurement.findMany({
    where: { patientId: admission.patientId },
    orderBy: { measuredAt: "asc" },
    include: { recordedBy: { select: { firstName: true, lastName: true } } },
  });
  return res.json({ admission, ...info, observations, bilirubin, summary: summarise(info, observations, bilirubin) });
}));

// POST /api/neonatal/admissions/:admissionId/observations
router.post("/admissions/:admissionId/observations", authorize(...CLINICAL), safe(async (req, res) => {
  const admissionId = req.params.admissionId as string;
  const admission = await prisma.admission.findUniqueOrThrow({
    where: { id: admissionId },
    select: { id: true, patient: { select: { firstName: true, lastName: true, hospitalNumber: true } }, ward: { select: { name: true } }, bed: { select: { bedNo: true } } },
  });
  const b = req.body || {};
  const recordedAt = b.recordedAt ? new Date(b.recordedAt) : new Date();
  if (isNaN(recordedAt.getTime()) || recordedAt.getTime() > Date.now() + 10 * 60 * 1000) return res.status(400).json({ error: "Enter a valid time (not in the future)" });
  const data = {
    temperature: num(b.temperature), heartRate: num(b.heartRate), respiratoryRate: num(b.respiratoryRate), spo2: num(b.spo2),
    oxygen: str(b.oxygen), bloodGlucose: num(b.bloodGlucose), weightG: num(b.weightG) != null ? Math.round(num(b.weightG)!) : null,
    feedType: str(b.feedType), feedVolumeMl: num(b.feedVolumeMl), ivFluidMl: num(b.ivFluidMl), vomitAspirate: str(b.vomitAspirate),
    urine: bool(b.urine), stool: str(b.stool), jaundice: str(b.jaundice), apnoea: bool(b.apnoea), phototherapy: bool(b.phototherapy),
    cotOrIncubator: str(b.cotOrIncubator), notes: str(b.notes),
  };
  if (Object.values(data).every((v) => v === null)) return res.status(400).json({ error: "Enter at least one observation" });
  if (data.weightG != null && (data.weightG < 300 || data.weightG > 8000)) return res.status(400).json({ error: "Weight should be in grams (e.g. 2850)" });
  const obs = await prisma.neonatalObservation.create({
    data: { admissionId, recordedById: req.user!.id, recordedAt, heartRate: data.heartRate != null ? Math.round(data.heartRate) : null, respiratoryRate: data.respiratoryRate != null ? Math.round(data.respiratoryRate) : null, ...Object.fromEntries(Object.entries(data).filter(([k]) => k !== "heartRate" && k !== "respiratoryRate")) },
  });
  const alerts = newbornAlerts(data);
  const urgent = alerts.filter((a) => a.level === "URGENT");
  if (urgent.length > 0) {
    const p = admission.patient;
    const where = [admission.ward?.name, admission.bed ? `bed ${admission.bed.bedNo}` : null].filter(Boolean).join(", ");
    try {
      await notifyRoles([UserRole.DOCTOR], NotificationType.GENERAL, `URGENT newborn: ${p.firstName} ${p.lastName}`,
        `${p.firstName} ${p.lastName} (${p.hospitalNumber})${where ? `, ${where}` : ""}: ${urgent.map((a) => a.text).join("; ")}. Review now.`,
        { admissionId, type: "NEWBORN_ALERT" });
    } catch (e) { console.error("Newborn alert failed:", e); }
  }
  return res.status(201).json({ observation: obs, alerts });
}));

// POST /api/neonatal/patients/:patientId/bilirubin — value in µmol/L or mg/dL
router.post("/patients/:patientId/bilirubin", authorize(...CLINICAL), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  const { value, unit, measuredAt, method, notes, admissionId } = req.body || {};
  const v = num(value);
  if (v == null || v <= 0) return res.status(400).json({ error: "Enter the bilirubin value" });
  const umol = unit === "MGDL" ? Math.round(v * BILIRUBIN_MGDL_TO_UMOL) : Math.round(v);
  if (umol > 1000) return res.status(400).json({ error: "That bilirubin value looks too high — check the unit (µmol/L vs mg/dL)" });
  const at = measuredAt ? new Date(measuredAt) : new Date();
  if (isNaN(at.getTime()) || at.getTime() > Date.now() + 10 * 60 * 1000) return res.status(400).json({ error: "Enter a valid time (not in the future)" });
  const info = await birthInfo(patientId);
  if (info.patient.dob && at.getTime() < new Date(info.patient.dob).getTime()) return res.status(400).json({ error: "The time can't be before birth" });
  const rec = await prisma.bilirubinMeasurement.create({
    data: { patientId, admissionId: admissionId || null, recordedById: req.user!.id, measuredAt: at, valueUmolL: umol, method: method === "TRANSCUTANEOUS" ? "TRANSCUTANEOUS" : "SERUM", notes: str(notes) },
  });
  const hours = ageHours(info.patient.dob, at);
  const level = hours != null ? bilirubinLevel(umol, hours, info.gestationWeeks) : null;
  if (level === "PHOTOTHERAPY" || level === "EXCHANGE") {
    const p = info.patient;
    const t = bilirubinThresholds(hours!, info.gestationWeeks);
    try {
      await notifyRoles([UserRole.DOCTOR], NotificationType.GENERAL,
        `${level === "EXCHANGE" ? "URGENT: bilirubin at exchange level" : "Bilirubin above phototherapy line"} — ${p.firstName} ${p.lastName}`,
        `${p.firstName} ${p.lastName} (${p.hospitalNumber}): bilirubin ${umol} µmol/L at ${Math.round(hours!)} h (phototherapy ${t.phototherapy}, exchange ${t.exchange}).`,
        { patientId, admissionId: admissionId || null, type: "BILIRUBIN_ALERT" });
    } catch (e) { console.error("Bilirubin alert failed:", e); }
  }
  return res.status(201).json({ measurement: rec, level });
}));

// PATCH /api/neonatal/patients/:patientId/birth — gestation at birth (weeks.days, e.g. 36.3)
router.patch("/patients/:patientId/birth", authorize(...CLINICAL), safe(async (req, res) => {
  const g = num(req.body?.gestationAtBirthWeeks);
  if (g != null && (g < 22 || g > 44 || Math.round((g % 1) * 10) > 6)) return res.status(400).json({ error: "Enter gestation as weeks.days between 22.0 and 44.0 (e.g. 36.3 for 36+3)" });
  const p = await prisma.patient.update({ where: { id: req.params.patientId as string }, data: { gestationAtBirthWeeks: g }, select: { id: true, gestationAtBirthWeeks: true } });
  return res.json(p);
}));

export default router;
