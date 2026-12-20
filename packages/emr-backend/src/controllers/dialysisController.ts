import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import {
  DIALYSIS_COMPLICATIONS, NotificationType, UserRole, dialysisAdequacy, dialysisAlerts, interdialyticWeightGain, ktvDaugirdas, ureaReductionRatio,
} from "@emr/shared";
import { notifyRoles } from "../lib/notify";
import { statusAfterCharge } from "../lib/invoiceStatus";
import { searchWhere } from "../lib/search";

// Dialysis unit: a doctor sets up the patient's dialysis profile (indication, dry
// weight, access, virology, standing prescription). Nurses run sessions on the
// unit's machines — pre-dialysis checks, intradialytic observations, post weight
// and urea — and the session's adequacy (URR, Kt/V) is worked out on completion.
// A session can be billed to the patient's admission or today's visit invoice.

const router = Router();
router.use(authenticate);

const CLINICAL = [UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN] as const;
const PRESCRIBER = [UserRole.DOCTOR, UserRole.ADMIN] as const;
const VIRAL = ["Negative", "Positive", "Unknown"];
const ISOLATION = ["None", "Hepatitis B", "Hepatitis C"];
const BILLABLE = ["PROCEDURE", "NURSING", "OTHER"] as const;

const safe = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (err: any) {
    if (res.headersSent) return;
    if (err?.code === "P2025") return res.status(404).json({ error: "Record not found" });
    if (err?.code === "P2002") return res.status(409).json({ error: "That name is already in use" });
    console.error("Dialysis error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.round(n); };
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const date = (v: unknown) => { if (!v) return null; const d = new Date(v as string); return isNaN(d.getTime()) ? null : d; };
const inRange = (v: number | null, lo: number, hi: number) => v == null || (v >= lo && v <= hi);
const by = { select: { firstName: true, lastName: true } };

/** Machine allocation by hepatitis status: B-positive only on a B machine and vice versa; C is a warning. */
export function machineCheck(profile: { hbsAg: string; hcv: string }, machine: { isolation: string; name: string }): { block?: string; warn?: string } {
  if (profile.hbsAg === "Positive" && machine.isolation !== "Hepatitis B") return { block: `HBsAg-positive patient: use a Hepatitis B machine, not ${machine.name}` };
  if (profile.hbsAg !== "Positive" && machine.isolation === "Hepatitis B") return { block: `${machine.name} is a Hepatitis B machine; this patient is HBsAg ${profile.hbsAg.toLowerCase()}` };
  if (profile.hcv === "Positive" && machine.isolation !== "Hepatitis C") return { warn: `HCV-positive patient on ${machine.name} (not a Hepatitis C machine)` };
  if (profile.hcv !== "Positive" && machine.isolation === "Hepatitis C") return { warn: `${machine.name} is kept for Hepatitis C patients` };
  if (profile.hbsAg === "Unknown") return { warn: "Hepatitis B status unknown — check HBsAg" };
  return {};
}

/** Adds the session charge to the admission's invoice, or today's visit invoice. */
async function chargeSession(patientId: string, admissionId: string | null, serviceId: string): Promise<{ invoiceLineId: string | null; note: string }> {
  const service = await prisma.service.findFirst({ where: { id: serviceId, isActive: true, category: { in: [...BILLABLE] } } });
  if (!service) return { invoiceLineId: null, note: "Not billed: service not found" };
  let invoice = null;
  if (admissionId) {
    const a = await prisma.admission.findUnique({ where: { id: admissionId }, select: { encounterId: true } });
    if (a?.encounterId) invoice = await prisma.invoice.findUnique({ where: { encounterId: a.encounterId } });
  }
  if (!invoice) {
    const today = new Date(new Date().toDateString());
    invoice = await prisma.invoice.findFirst({ where: { patientId, encounterId: { not: null }, createdAt: { gte: today }, status: { not: "WAIVED" } }, orderBy: { createdAt: "desc" } });
  }
  if (!invoice) return { invoiceLineId: null, note: "Not billed: no admission or visit today — bill at the cashier" };
  const price = Number(service.price);
  const line = await prisma.invoiceLine.create({
    data: { invoiceId: invoice.id, serviceId: service.id, description: service.name, quantity: 1, unitPrice: service.price, totalPrice: price },
  });
  if (invoice.paymentType === "INSURANCE") {
    const { recalculateInsuranceInvoice } = await import("../services/invoiceService");
    await recalculateInsuranceInvoice(invoice.id);
  } else {
    const total = Number(invoice.totalAmount) + price;
    const net = Math.max(0, total - Number(invoice.discount));
    const balance = Math.max(0, net - Number(invoice.paidAmount));
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        totalAmount: total, netAmount: net, balanceDue: balance,
        status: statusAfterCharge(balance, Number(invoice.paidAmount), invoice.status),
        hasUnclearedAddition: (invoice.isClearedToQueue || invoice.isClearedForInpatient) && balance > 0 && invoice.paymentType !== "FAMILY_DEFERRED",
      },
    });
  }
  return { invoiceLineId: line.id, note: `Billed ${service.name} to ${invoice.invoiceNo}` };
}

async function page(admissionId: string | null, patientId: string, title: string, body: string) {
  try {
    await notifyRoles([UserRole.DOCTOR], NotificationType.GENERAL, title, body, { patientId, admissionId, type: "DIALYSIS_ALERT" });
  } catch (e) { console.error("Dialysis alert failed:", e); }
}

// GET /api/dialysis/board — sessions running or done today, and the unit's patients
router.get("/board", authorize(...CLINICAL), safe(async (_req, res) => {
  const today = new Date(new Date().toDateString());
  const [sessions, profiles, machines] = await Promise.all([
    prisma.dialysisSession.findMany({
      where: { OR: [{ status: "IN_PROGRESS" }, { startedAt: { gte: today } }] },
      orderBy: { startedAt: "desc" },
      include: { patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } }, machine: true, observations: { orderBy: { recordedAt: "desc" }, take: 1 } },
    }),
    prisma.dialysisProfile.findMany({
      where: { active: true },
      include: {
        patient: {
          select: {
            id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true,
            dialysisSessions: { where: { status: "COMPLETED" }, orderBy: { startedAt: "desc" }, take: 1, select: { startedAt: true, urr: true, ktv: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.dialysisMachine.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const busy = new Set(sessions.filter((s) => s.status === "IN_PROGRESS" && s.machineId).map((s) => s.machineId));
  return res.json({ sessions, profiles, machines: machines.map((m) => ({ ...m, inUse: busy.has(m.id) })) });
}));

// GET /api/dialysis/patient-search?q= — find a registered patient to add to the unit
router.get("/patient-search", authorize(...CLINICAL), safe(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json([]);
  const where = searchWhere(q, (w) => [
    { firstName: { contains: w, mode: "insensitive" as const } },
    { lastName: { contains: w, mode: "insensitive" as const } },
    { hospitalNumber: { contains: w, mode: "insensitive" as const } },
    { phone: { contains: w } },
  ]);
  const rows = await prisma.patient.findMany({
    where, take: 15, orderBy: { lastName: "asc" },
    select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true, dialysisProfile: { select: { active: true } } },
  });
  return res.json(rows);
}));

// Machines
router.get("/machines", authorize(...CLINICAL), safe(async (_req, res) => {
  return res.json(await prisma.dialysisMachine.findMany({ orderBy: { name: "asc" } }));
}));
router.post("/machines", authorize(...CLINICAL), safe(async (req, res) => {
  const name = str(req.body?.name);
  const isolation = req.body?.isolation || "None";
  if (!name) return res.status(400).json({ error: "Enter the machine name or number" });
  if (!ISOLATION.includes(isolation)) return res.status(400).json({ error: "Isolation: None, Hepatitis B or Hepatitis C" });
  return res.status(201).json(await prisma.dialysisMachine.create({ data: { name, isolation } }));
}));
router.patch("/machines/:id", authorize(...CLINICAL), safe(async (req, res) => {
  const b = req.body || {};
  if (b.isolation !== undefined && !ISOLATION.includes(b.isolation)) return res.status(400).json({ error: "Isolation: None, Hepatitis B or Hepatitis C" });
  const running = await prisma.dialysisSession.findFirst({ where: { machineId: req.params.id as string, status: "IN_PROGRESS" } });
  if (running && (b.isolation !== undefined || b.active === false)) return res.status(409).json({ error: "A session is running on this machine" });
  return res.json(await prisma.dialysisMachine.update({
    where: { id: req.params.id as string },
    data: { ...(str(b.name) ? { name: str(b.name)! } : {}), ...(b.isolation !== undefined ? { isolation: b.isolation } : {}), ...(typeof b.active === "boolean" ? { active: b.active } : {}) },
  }));
}));

// GET /api/dialysis/services — services a session can be billed as
router.get("/services", authorize(...CLINICAL), safe(async (_req, res) => {
  return res.json(await prisma.service.findMany({ where: { isActive: true, category: { in: [...BILLABLE] } }, select: { id: true, name: true, price: true, category: true }, orderBy: { name: "asc" } }));
}));

// GET /api/dialysis/patients/:patientId — profile and sessions
router.get("/patients/:patientId", authorize(...CLINICAL), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  const [patient, profile, sessions, admission] = await Promise.all([
    prisma.patient.findUniqueOrThrow({ where: { id: patientId }, select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true } }),
    prisma.dialysisProfile.findUnique({ where: { patientId }, include: { updatedBy: by } }),
    prisma.dialysisSession.findMany({ where: { patientId }, orderBy: { startedAt: "desc" }, take: 60, include: { machine: true, startedBy: by } }),
    prisma.admission.findFirst({ where: { patientId, status: { in: ["ACTIVE", "PENDING_BED_ASSIGNMENT"] } }, select: { id: true, ward: { select: { name: true } } } }),
  ]);
  const lastDone = sessions.find((s) => s.status === "COMPLETED" && s.postWeightKg != null);
  return res.json({ patient, profile, sessions, admission, lastPostWeightKg: lastDone?.postWeightKg ?? null });
}));

// PUT /api/dialysis/patients/:patientId/profile — doctor sets up or updates the profile
router.put("/patients/:patientId/profile", authorize(...PRESCRIBER), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  await prisma.patient.findUniqueOrThrow({ where: { id: patientId }, select: { id: true } });
  const b = req.body || {};
  for (const k of ["hbsAg", "hcv", "hiv"]) if (b[k] !== undefined && !VIRAL.includes(b[k])) return res.status(400).json({ error: `${k}: Negative, Positive or Unknown` });
  const data = {
    modality: str(b.modality) ?? "Haemodialysis", indication: str(b.indication), dryWeightKg: num(b.dryWeightKg),
    accessType: str(b.accessType), accessSite: str(b.accessSite), accessCreatedAt: date(b.accessCreatedAt),
    hbsAg: b.hbsAg ?? "Unknown", hcv: b.hcv ?? "Unknown", hiv: b.hiv ?? "Unknown", virologyDate: date(b.virologyDate),
    sessionsPerWeek: int(b.sessionsPerWeek), durationHours: num(b.durationHours), bloodFlow: int(b.bloodFlow), dialysateFlow: int(b.dialysateFlow),
    dialyser: str(b.dialyser), anticoagulation: str(b.anticoagulation), heparinDose: str(b.heparinDose), notes: str(b.notes),
    active: b.active === false ? false : true, updatedById: req.user!.id,
  };
  if (!inRange(data.dryWeightKg, 20, 250)) return res.status(400).json({ error: "Dry weight should be in kg (20–250)" });
  if (!inRange(data.durationHours, 1, 12)) return res.status(400).json({ error: "Session length should be 1–12 hours" });
  if (!inRange(data.bloodFlow, 50, 600)) return res.status(400).json({ error: "Blood flow should be 50–600 ml/min" });
  if (!inRange(data.sessionsPerWeek, 1, 7)) return res.status(400).json({ error: "Sessions per week: 1–7" });
  const profile = await prisma.dialysisProfile.upsert({ where: { patientId }, create: { patientId, ...data }, update: data });
  return res.json(profile);
}));

// POST /api/dialysis/patients/:patientId/sessions — start a session with the pre-dialysis checks
router.post("/patients/:patientId/sessions", authorize(...CLINICAL), safe(async (req, res) => {
  const patientId = req.params.patientId as string;
  const profile = await prisma.dialysisProfile.findUnique({ where: { patientId } });
  if (!profile || !profile.active) return res.status(400).json({ error: "A doctor needs to set up this patient's dialysis profile first" });
  if (await prisma.dialysisSession.findFirst({ where: { patientId, status: "IN_PROGRESS" } })) return res.status(409).json({ error: "This patient already has a session running" });
  const b = req.body || {};
  let warning: string | null = null;
  if (b.machineId) {
    const machine = await prisma.dialysisMachine.findUnique({ where: { id: b.machineId } });
    if (!machine || !machine.active) return res.status(400).json({ error: "Choose an active machine" });
    if (await prisma.dialysisSession.findFirst({ where: { machineId: machine.id, status: "IN_PROGRESS" } })) return res.status(409).json({ error: `${machine.name} is in use` });
    const check = machineCheck(profile, machine);
    if (check.block) return res.status(400).json({ error: check.block });
    warning = check.warn ?? null;
  }
  const data = {
    preWeightKg: num(b.preWeightKg), preSystolic: int(b.preSystolic), preDiastolic: int(b.preDiastolic), prePulse: int(b.prePulse),
    preTemperature: num(b.preTemperature), accessCheck: str(b.accessCheck), ufGoalMl: int(b.ufGoalMl),
    durationHours: num(b.durationHours) ?? profile.durationHours, bloodFlow: int(b.bloodFlow) ?? profile.bloodFlow,
    dialysateFlow: int(b.dialysateFlow) ?? profile.dialysateFlow, dialyser: str(b.dialyser) ?? profile.dialyser,
    anticoagulation: str(b.anticoagulation) ?? profile.anticoagulation,
  };
  if (data.preWeightKg == null || data.preSystolic == null) return res.status(400).json({ error: "Enter the pre-dialysis weight and blood pressure" });
  if (!inRange(data.preWeightKg, 20, 250)) return res.status(400).json({ error: "Weight should be in kg" });
  if (!inRange(data.ufGoalMl, 0, 6000)) return res.status(400).json({ error: "UF goal should be 0–6000 ml" });
  const admission = await prisma.admission.findFirst({ where: { patientId, status: { in: ["ACTIVE", "PENDING_BED_ASSIGNMENT"] } }, select: { id: true } });
  let billing: { invoiceLineId: string | null; note: string } = { invoiceLineId: null, note: "Not billed" };
  if (b.serviceId) billing = await chargeSession(patientId, admission?.id ?? null, b.serviceId);
  const session = await prisma.dialysisSession.create({
    data: {
      patientId, admissionId: admission?.id ?? null, machineId: b.machineId || null, startedById: req.user!.id, ...data,
      serviceId: b.serviceId || null, invoiceLineId: billing.invoiceLineId, billingNote: b.serviceId ? billing.note : null,
    },
  });
  const lastDone = await prisma.dialysisSession.findFirst({ where: { patientId, status: "COMPLETED", postWeightKg: { not: null } }, orderBy: { startedAt: "desc" }, select: { postWeightKg: true } });
  const gain = interdialyticWeightGain(data.preWeightKg, lastDone?.postWeightKg ?? null, profile.dryWeightKg);
  return res.status(201).json({ session, warning, weightGain: gain, billing: b.serviceId ? billing.note : null });
}));

// GET /api/dialysis/sessions/:id
router.get("/sessions/:id", authorize(...CLINICAL), safe(async (req, res) => {
  const session = await prisma.dialysisSession.findUniqueOrThrow({
    where: { id: req.params.id as string },
    include: {
      patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true, dialysisProfile: true } },
      machine: true, startedBy: by, endedBy: by,
      observations: { orderBy: { recordedAt: "asc" }, include: { recordedBy: by } },
    },
  });
  const lastDone = await prisma.dialysisSession.findFirst({
    where: { patientId: session.patientId, status: "COMPLETED", postWeightKg: { not: null }, startedAt: { lt: session.startedAt } },
    orderBy: { startedAt: "desc" }, select: { postWeightKg: true },
  });
  const weightGain = interdialyticWeightGain(session.preWeightKg, lastDone?.postWeightKg ?? null, session.patient.dialysisProfile?.dryWeightKg ?? null);
  return res.json({ session, weightGain, adequacy: dialysisAdequacy(session.urr, session.ktv) });
}));

// POST /api/dialysis/sessions/:id/observations — intradialytic check
router.post("/sessions/:id/observations", authorize(...CLINICAL), safe(async (req, res) => {
  const session = await prisma.dialysisSession.findUniqueOrThrow({ where: { id: req.params.id as string }, include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } });
  if (session.status !== "IN_PROGRESS") return res.status(400).json({ error: "This session has ended" });
  const b = req.body || {};
  const symptoms = Array.isArray(b.symptoms) ? b.symptoms.filter((s: string) => (DIALYSIS_COMPLICATIONS as readonly string[]).includes(s)) : [];
  const data = {
    systolic: int(b.systolic), diastolic: int(b.diastolic), pulse: int(b.pulse), temperature: num(b.temperature), bloodFlow: int(b.bloodFlow),
    venousPressure: int(b.venousPressure), arterialPressure: int(b.arterialPressure), tmp: int(b.tmp), ufRemovedMl: int(b.ufRemovedMl), notes: str(b.notes),
  };
  if (Object.values(data).every((v) => v == null) && symptoms.length === 0) return res.status(400).json({ error: "Enter at least one observation" });
  if (!inRange(data.systolic, 30, 300) || !inRange(data.pulse, 20, 250)) return res.status(400).json({ error: "Check the blood pressure and pulse" });
  const at = b.recordedAt ? new Date(b.recordedAt) : new Date();
  if (isNaN(at.getTime()) || at.getTime() > Date.now() + 10 * 60 * 1000) return res.status(400).json({ error: "Enter a valid time (not in the future)" });
  const obs = await prisma.dialysisObservation.create({
    data: { sessionId: session.id, recordedById: req.user!.id, recordedAt: at, ...data, symptoms: symptoms.length ? symptoms : undefined },
  });
  const alerts = dialysisAlerts({ systolic: data.systolic, preSystolic: session.preSystolic, pulse: data.pulse, temperature: data.temperature, symptoms });
  const urgent = alerts.filter((a) => a.level === "URGENT");
  if (urgent.length) {
    const p = session.patient;
    await page(session.admissionId, session.patientId, `URGENT dialysis: ${p.firstName} ${p.lastName}`, `${p.firstName} ${p.lastName} (${p.hospitalNumber}) on dialysis: ${urgent.map((a) => a.text).join("; ")}. Review now.`);
  }
  return res.status(201).json({ observation: obs, alerts });
}));

// POST /api/dialysis/sessions/:id/complete — post-dialysis values; or { abandon: true, reason }
router.post("/sessions/:id/complete", authorize(...CLINICAL), safe(async (req, res) => {
  const session = await prisma.dialysisSession.findUniqueOrThrow({ where: { id: req.params.id as string } });
  if (session.status !== "IN_PROGRESS") return res.status(400).json({ error: "This session has already ended" });
  const b = req.body || {};
  const complications = Array.isArray(b.complications) ? b.complications.filter((s: string) => (DIALYSIS_COMPLICATIONS as readonly string[]).includes(s)) : [];
  if (b.abandon) {
    const reason = str(b.reason);
    if (!reason) return res.status(400).json({ error: "Give the reason the session was stopped early" });
    const ended = await prisma.dialysisSession.update({
      where: { id: session.id },
      data: { status: "ABANDONED", endedAt: new Date(), endedById: req.user!.id, notes: [session.notes, `Stopped early: ${reason}`].filter(Boolean).join("\n"), complications: complications.length ? complications : undefined, postWeightKg: num(b.postWeightKg), ufAchievedMl: int(b.ufAchievedMl) },
    });
    return res.json({ session: ended });
  }
  const post = {
    postWeightKg: num(b.postWeightKg), postSystolic: int(b.postSystolic), postDiastolic: int(b.postDiastolic), postPulse: int(b.postPulse),
    ufAchievedMl: int(b.ufAchievedMl), preUrea: num(b.preUrea), postUrea: num(b.postUrea),
  };
  if (post.postWeightKg == null || post.postSystolic == null) return res.status(400).json({ error: "Enter the post-dialysis weight and blood pressure" });
  if (!inRange(post.postWeightKg, 20, 250)) return res.status(400).json({ error: "Weight should be in kg" });
  if (post.preUrea != null && post.postUrea != null && post.postUrea >= post.preUrea) return res.status(400).json({ error: "Post-dialysis urea should be lower than pre-dialysis" });
  const endedAt = new Date();
  const hours = session.durationHours ?? (endedAt.getTime() - new Date(session.startedAt).getTime()) / 3600000;
  const ufL = post.ufAchievedMl != null ? post.ufAchievedMl / 1000 : session.preWeightKg != null ? Math.max(0, session.preWeightKg - post.postWeightKg) : 0;
  const urr = ureaReductionRatio(post.preUrea, post.postUrea);
  const ktv = ktvDaugirdas(post.preUrea, post.postUrea, hours, ufL, post.postWeightKg);
  const ended = await prisma.dialysisSession.update({
    where: { id: session.id },
    data: { ...post, urr, ktv, status: "COMPLETED", endedAt, endedById: req.user!.id, complications: complications.length ? complications : undefined, notes: str(b.notes) ?? session.notes },
  });
  return res.json({ session: ended, urr, ktv, adequacy: dialysisAdequacy(urr, ktv) });
}));

export default router;
