import express from "express";
import http from "http";
import cors from "cors";
import dotenv from "dotenv";
import { WebSocketServer } from "ws";
import { wsManager } from "./lib/wsManager";
import { cloudFilePolicy } from "./lib/cloudFiles";
import { errorHandler } from "./middleware/errorHandler";
import { subscriptionGate } from "./lib/subscriptionGate";
import { planGate, currentPlan } from "./lib/planGate";
import { cloudMode, hospitalByCode, runInHospital, tenantMiddleware } from "./lib/tenant";
import prisma, { forEachHospital, verifyTenantConnections } from "./lib/prisma";
import { authenticate, authorize, type AuthRequest } from "./middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import cloudAdminSetupRoutes from "./controllers/cloudAdminSetupController";
import cloudMerchantRoutes from "./controllers/cloudMerchantController";
import cloudMerchantWebhookRoutes from "./controllers/cloudMerchantWebhookController";
import cron from "node-cron";

// Routes
import authRoutes from "./controllers/authController";
import usersRoutes from "./controllers/usersController";
import patientsRoutes from "./controllers/patientsController";
import visitsRoutes from "./controllers/visitsController";
import vitalsRoutes from "./controllers/vitalsController";
import immunizationsRoutes from "./controllers/immunizationsController";
import neonatalRoutes from "./controllers/neonatalController";
import encountersRoutes from "./controllers/encountersController";
import prescriptionsRoutes from "./controllers/prescriptionsController";
import investigationsRoutes from "./controllers/investigationsController";
import admissionsRoutes from "./controllers/admissionsController";
import wardRoutes from "./controllers/wardController";
import pharmacyRoutes from "./controllers/pharmacyController";
import pharmacyProcurementRoutes from "./controllers/pharmacyProcurementController";
import billingRoutes from "./controllers/billingController";
import paymentsRoutes from "./controllers/paymentsController";
import servicesRoutes from "./controllers/servicesController";
import reportsRoutes from "./controllers/reportsController";
import notificationsRoutes from "./controllers/notificationsController";
import inpatientRoutes from "./controllers/inpatientController";
import hmoRoutes from "./controllers/hmoController";
import claimsRoutes from "./controllers/claimsController";
import familyRoutes from "./controllers/familyController";
import corporateRoutes from "./controllers/corporateController";
import auditLogsRoutes from "./controllers/auditLogsController";
import requisitionsRoutes from "./controllers/requisitionsController";
import operationNotesRoutes from "./controllers/operationNotesController";
import theaterRoutes from "./controllers/theaterController";
import appointmentsRoutes from "./controllers/appointmentsController";
import financeRoutes from "./controllers/financeController";
import consentRoutes from "./controllers/consentController";
import patientDocumentsRoutes from "./controllers/patientDocumentsController";
import patientWalletRoutes from "./controllers/patientWalletController";
import archivesRoutes from "./controllers/archivesController";
import handoversRoutes from "./controllers/handoversController";
import incidentsRoutes from "./controllers/incidentsController";
import { startStockAlertCron, runStockAlerts } from "./services/stockAlertService";
import { startDraftCleanupCron, runDraftCleanup } from "./services/draftCleanupService";
import { startNotificationCleanupCron, runNotificationCleanup } from "./services/notificationCleanupService";
import { backfillLabResultNumbers } from "./services/labResultNumberBackfill";
import { startAppointmentRemindersCron } from "./services/appointmentReminderService";
import { startGmailListener } from "./services/gmailListener";

dotenv.config();

// Express 4 route handlers here are plain `async (req, res) => {...}` with no
// try/catch and no async-error wrapper, so a rejected promise (e.g. a Prisma
// FK-constraint error) never reaches errorHandler.ts — it becomes a Node
// unhandled rejection, which crashes the whole process by default since
// Node 15. That took the entire backend down for every user for several
// seconds on 2026-09-21 (a single admission request hit a FK constraint).
// This keeps one route's bug from taking down every other in-flight request.
process.on("unhandledRejection", (reason) => {
  console.error("⚠️  Unhandled promise rejection (server kept running):", reason);
});

const PORT = Number(process.env.PORT || 4001);
import maternityRoutes from "./controllers/maternityController";
import labourRoutes from "./controllers/labourController";
import settingsRoutes from "./controllers/settingsController";

const app = express();
const server = http.createServer(app);

// ── WebSocket ───────────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server, path: "/ws" });
wsManager.init(wss);

// ── Middleware ──────────────────────────────────────────────────────────────
const getCorsOrigin = () => {
  if (process.env.NODE_ENV !== "production") return true;
  if (!process.env.CORS_ORIGIN) return "http://localhost:3000";
  const origins = process.env.CORS_ORIGIN.split(",").map(o => o.trim());
  return origins.length === 1 ? origins[0] : origins;
};

app.use(cors({
  origin: getCorsOrigin(),
  credentials: true,
}));
// Isolated pilot build only. The private Railway owner opens the supervised window.
if(process.env.RAILWAY_SERVICE_ID==="5d6502df-281d-489d-b7df-7694a252d3c1"){
  const started=Date.now();
  app.get("/pilot-edge-check",(req,res)=>{
    res.set("Cache-Control","no-store");
    if(Date.now()-started>30*60*1000)return res.sendStatus(404);
    const ip=req.get("x-real-ip")||"";
    if(!require("node:net").isIP(ip))return res.sendStatus(400);
    return res.json({digest:require("node:crypto").createHash("sha256").update(ip).digest("hex")});
  });
  const pilotUntil=require("/app/pilot/window.cjs").install(app,express,{
    pending:()=>runInHospital("92000000-0000-4000-8000-000000000001",async()=>{
      const [row]=await prisma.$queryRaw<{pending:boolean}[]>`SELECT EXISTS(
        SELECT 1 FROM cloud_core.horama_pilot_orders o
        JOIN cloud_core.horama_merchant_sandbox_intents i ON i.hospital_id=o.hospital_id AND i.id=o.intent_id
        WHERE o.payment_id IS NULL AND o.resolution IS NULL AND
          (i.status IN ('INITIALIZING','PENDING','VERIFIED','REVIEW') OR o.review_required)
      ) AS pending`;
      return row.pending;
    })
  });
  app.use("/api",(req,res,next)=>{
    if(!pilotUntil())return res.status(403).json({error:"Supervised pilot closed"});
    if(/^\/cloud\/(admin-setup|administration|hospital\/payment)(\/|$)/i.test(req.path))return res.sendStatus(403);
    next();
  });
}
app.use("/api", cloudFilePolicy);
// Dedicated raw notification route precedes JSON parsing and generic tenant middleware.
// It accepts only signed fictional test events and selects hospital by verified endpoint routing.
if (cloudMode && process.env.CLOUD_MANUAL_PILOT==="on") {
  app.use(["/api/cloud/merchant-webhooks","/api/cloud/merchant-connections","/api/payments/pilot-checkout","/api/payments/pilot-finance"], (_req,res)=>{res.sendStatus(404);});
}
if (cloudMode) app.use("/api/cloud/merchant-webhooks", cloudMerchantWebhookRoutes);
// Cloud stores no files, so requests stay small; Enterprise keeps its 50 MB limit for inline uploads.
const bodyLimit = cloudMode ? "5mb" : "50mb";
app.use(express.json({
  limit: bodyLimit,
  verify: (req: any, res, buf) => {
    // Only buffer raw body for Moniepoint webhook HMAC verification to save memory
    if (req.originalUrl?.includes("webhook")) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: bodyLimit }));

// Zakatech EMR Cloud: select the request's hospital (no-op in the single-hospital build).
app.use(tenantMiddleware);
app.use("/api", subscriptionGate);
app.use("/api", planGate);

// ── Health check ────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "emr-backend",
    version: "1.0.0",
    ws_clients: wsManager.connectedCount,
    timestamp: new Date().toISOString(),
  });
});

import whatsappRoutes from "./controllers/whatsappController";
import dedicatedAccountsRoutes from "./controllers/dedicatedAccountsController";
import certificatesRoutes from "./controllers/certificatesController";

import rosterRoutes from "./controllers/rosterController";
import volusonRoutes from "./controllers/volusonController";
import bloodTransfusionRoutes from "./controllers/bloodTransfusionController";
import verifyRoutes from "./controllers/verifyController";
import { startVolusonDicomServer } from "./services/volusonDicomService";

// ── API Routes ───────────────────────────────────────────────────────────────
// Zakatech EMR Cloud: the signed-in hospital's own name, contacts and logo for screens and printouts.
if (cloudMode) {
  app.use("/api/cloud/admin-setup", cloudAdminSetupRoutes);
  app.use("/api/cloud/merchant-connections", cloudMerchantRoutes);
  // A hospital's own sign-in link (…/h/<code>) shows the hospital's name before anyone signs in.
  app.get("/api/cloud/hospital", async (req, res, next) => {
    try {
      const h = await hospitalByCode(req.query.hospital);
      if (!h) return res.status(404).json({ error: "Hospital not found" });
      res.json({ name: h.name });
    } catch (e) { next(e); }
  });
  // The signed-in hospital's plan and module tier, for menus and upgrade notices.
  app.get("/api/cloud/modules", authenticate, async (_req, res, next) => {
    try { res.set("Cache-Control", "no-store").json(await currentPlan()); } catch (e) { next(e); }
  });
  // Self-service payments: the payment this hospital owes now (setup fee or monthly invoice), for its administrators.
  app.get("/api/cloud/hospital/payment", authenticate, authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (_req, res, next) => {
    try {
      const rows = await prisma.$queryRaw<{ l: { token: string; kind: string; amountKobo: string; reactivation?: boolean; reviewRequired?: boolean; periodStart: string | null; periodEnd: string | null } | null }[]>`
        SELECT cloud_core.horama_pay_link() AS l`;
      const l = rows[0]?.l;
      res.set("Cache-Control", "no-store").json(l ? {
        url: (process.env.CLOUD_PAY_ORIGIN || "https://cloud-operator-staging.up.railway.app") + "/pay/" + l.token,
        kind: l.kind, amountKobo: l.amountKobo, reactivation: l.reactivation === true, reviewRequired: l.reviewRequired === true, periodStart: l.periodStart, periodEnd: l.periodEnd,
      } : { url: null });
    } catch (err) {
      next(err);
    }
  });
  const plan = async (req: AuthRequest, res: import("express").Response, next: import("express").NextFunction) => {
    const code = req.method === "POST" ? req.body?.code : null;
    if (req.method === "POST" && (typeof code !== "string" || !code.trim() || code.length > 80)) {
      res.status(400).json({error:"Choose a listed plan."});
      return;
    }
    res.set("Cache-Control","no-store");
    try {
      const [row] = await prisma.$queryRaw<{plan:unknown}[]>`
        SELECT cloud_core.horama_plan(${req.user!.id}::text, ${code}::text) AS plan`;
      if (!row?.plan) {
        res.status(403).json({error:"Only the linked hospital administrator can manage the subscription."});
        return;
      }
      res.json(row.plan);
    } catch (err:any) {
      const state=err?.meta?.code;
      if (state==="23505" || state==="22023") {
        res.status(409).json({error:state==="23505" ? "Pay the open invoice before changing plans." : "Plan unavailable. Refresh the list."});
        return;
      }
      next(err);
    }
  };
  const administration = (operation: "EXPORT" | "STATUS" | "REQUEST") =>
    async (req: AuthRequest, res: import("express").Response, next: import("express").NextFunction) => {
      res.set("Cache-Control", "private, no-store");
      const {reason, reference, confirmation} = req.body || {};
      const request = operation === "REQUEST";
      if (request && (confirmation !== true || typeof reason !== "string" || !reason.trim() || reason.length > 2000 ||
          typeof reference !== "string" || !reference.trim() || reference.length > 250)) {
        res.status(400).json({error:"Provide a reason, authority reference and explicit confirmation."});
        return;
      }
      try {
        const [row] = await prisma.$queryRaw<{result:unknown}[]>`
          SELECT cloud_core.horama_administration(${req.user!.id}::text,${operation}::text,
            ${request ? reason : null}::text,${request ? reference : null}::text,${request && confirmation === true}::boolean) AS result`;
        if (!row?.result) {
          res.status(403).json({error:"Only the linked hospital administrator may use this action."});
          return;
        }
        res.json(row.result);
      } catch (err:any) {
        if (err?.meta?.code === "23505") {
          res.status(409).json({error:"Contact the operator for a reviewed export."});
          return;
        }
        next(err);
      }
    };
  app.post("/api/cloud/administration/export", authenticate, authorize(UserRole.ADMIN), administration("EXPORT"));
  app.route("/api/cloud/administration/offboarding")
    .get(authenticate, authorize(UserRole.ADMIN), administration("STATUS"))
    .post(authenticate, authorize(UserRole.ADMIN), administration("REQUEST"));
  app.route("/api/cloud/plan")
    .get(authenticate, authorize(UserRole.ADMIN), plan)
    .post(authenticate, authorize(UserRole.ADMIN), plan);
  app.get("/api/cloud/branding", authenticate, async (_req, res, next) => {
    try {
      const rows = await prisma.$queryRaw<{ b: unknown }[]>`SELECT cloud_core.horama_branding() AS b`;
      const profile = { ...(rows[0]?.b || {}) } as Record<string, unknown>;
      const settings = await prisma.appSetting.findMany({where:{key:{startsWith:"HOSPITAL_"}}});
      const keys: Record<string,string> = { HOSPITAL_NAME:"name", HOSPITAL_PHONE:"phone",
        HOSPITAL_EMAIL:"email", HOSPITAL_ADDRESS:"address", HOSPITAL_TAGLINE:"tagline" };
      for (const {key,value} of settings) if (keys[key]) profile[keys[key]]=value;
      delete profile.logo;
      res.json(profile);
    } catch (err) {
      next(err);
    }
  });
}

app.use("/api/auth", authRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/patients", patientsRoutes);
app.use("/api/visits", visitsRoutes);
app.use("/api/vitals", vitalsRoutes);
app.use("/api/immunizations", immunizationsRoutes);
app.use("/api/neonatal", neonatalRoutes);
app.use("/api/encounters", encountersRoutes);
app.use("/api/prescriptions", prescriptionsRoutes);
app.use("/api/investigations", investigationsRoutes);
app.use("/api/admissions", admissionsRoutes);
app.use("/api/wards", wardRoutes);
app.use("/api/pharmacy", pharmacyRoutes);
app.use("/api/pharmacy/procurement", pharmacyProcurementRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/payments", paymentsRoutes);
app.use("/api/services", servicesRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/inpatient", inpatientRoutes);
app.use("/api/hmo", hmoRoutes);
app.use("/api/claims", claimsRoutes);
app.use("/api/family", familyRoutes);
app.use("/api/corporate", corporateRoutes);
app.use("/api/audit-logs", auditLogsRoutes);
app.use("/api/requisitions", requisitionsRoutes);
app.use("/api/maternity", maternityRoutes);
app.use("/api/labour", labourRoutes);
app.use("/api/operation-notes", operationNotesRoutes);
app.use("/api/theater", theaterRoutes);
app.use("/api/finance", financeRoutes);
app.use("/api/whatsapp", whatsappRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/dedicated-accounts", dedicatedAccountsRoutes);
app.use("/api/appointments", appointmentsRoutes);
app.use("/api/consents", consentRoutes);
app.use("/api/patient-documents", patientDocumentsRoutes);
app.use("/api/patient-wallet", patientWalletRoutes);
app.use("/api/archives", archivesRoutes);
app.use("/api/handovers", handoversRoutes);
app.use("/api/incidents", incidentsRoutes);
app.use("/api/certificates", certificatesRoutes);
app.use("/api/roster", rosterRoutes);
// The ultrasound-scanner link is an on-site Enterprise feature; Zakatech EMR Cloud has none.
if (cloudMode) app.use("/api/voluson", (_req, res) => { res.status(404).json({ error: "Scanner integration is not available on Zakatech EMR Cloud" }); });
else app.use("/api/voluson", volusonRoutes);
app.use("/api/blood-transfusion", bloodTransfusionRoutes);
// Public, unauthenticated — anyone holding a printed document scans its QR to
// confirm it matches a genuine hospital record. Deliberately not behind `authenticate`.
app.use("/api/verify", verifyRoutes);

// ── Error Handler ────────────────────────────────────────────────────────────
app.use(errorHandler);

// ── Cron Jobs ────────────────────────────────────────────────────────────────
if (cloudMode) {
  // Cloud: the same jobs, once per hospital. Hospital-site integrations (Gmail inbox, the ultrasound
  // machine's DICOM link, WhatsApp appointment reminders) stay with the Enterprise build for now.
  cron.schedule("0 6 * * *", () => { forEachHospital("stock-alerts", runStockAlerts).catch(console.error); }, { timezone: "Africa/Lagos" });
  cron.schedule("0 * * * *", () => { forEachHospital("draft-cleanup", runDraftCleanup).catch(console.error); });
  cron.schedule("17 2 * * *", () => { forEachHospital("notification-cleanup", runNotificationCleanup).catch(console.error); });
  setTimeout(() => forEachHospital("lab-result-numbers", backfillLabResultNumbers).catch(console.error), 30_000);
} else {
  startStockAlertCron();
  startDraftCleanupCron();
  startNotificationCleanupCron();
  backfillLabResultNumbers().catch((err) => console.error("[lab-result-numbers] Backfill failed:", err));
  startAppointmentRemindersCron();
  startGmailListener();
  startVolusonDicomServer(11112);
}

// ── Start ────────────────────────────────────────────────────────────────────
verifyTenantConnections().then(() => server.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`\n🏥 EMR Backend running on http://0.0.0.0:${PORT}`);
  console.log(`🔌 WebSocket server on ws://0.0.0.0:${PORT}/ws`);
  console.log(`📋 Environment: ${process.env.NODE_ENV || "development"}\n`);
})).catch((err) => {
  console.error("❌ Refusing to start:", err);
  process.exit(1);
});

export default app;

