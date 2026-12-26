import type {Request, Response, NextFunction} from "express";
import prisma from "./prisma";
import {cloudMode, currentHospital, runInHospital} from "./tenant";
import {decideAccess, lapsedNotice} from "./accessPolicy";

// Zakatech EMR Cloud: what a hospital may do under its subscription.
//   FULL      — trial or paid plan before the payment due date: everything works.
//   READ_ONLY — payment is due (including the grace period), or the plan has run out: staff can still sign in, view and print records (continuity of
//               care), but cannot create or change anything until the plan is renewed.
//   BLOCKED   — Zakatech has suspended the hospital: no access.
// Off unless CLOUD_SUBSCRIPTION_MODE=enforce on a Cloud build; Enterprise is never affected.
export const enforced = cloudMode && process.env.CLOUD_SUBSCRIPTION_MODE === "enforce";

export type Access = {level: "FULL" | "READ_ONLY" | "BLOCKED"; notice: string; status: string; expiresAt?: number};

// A suspension takes effect within a minute; a payment that restores access within a few seconds.
const CACHE_MS = 60_000;
const RESTRICTED_CACHE_MS = 5_000;
const cache = new Map<string, {at: number; access: Access}>();
/** Tests only: forget remembered statuses. */
export function resetAccessCache() { cache.clear(); }

async function check(): Promise<Access> {
  const queriedAt = Date.now();
  const sandbox = process.env.CLOUD_SANDBOX_ACCESS === "on";
  const [row] = await prisma.$queryRaw<{period: Parameters<typeof decideAccess>[0]}[]>`
    SELECT cloud_core.horama_access(${sandbox}::boolean) AS period`;
  if (!row?.period) throw new Error("Missing subscription context");
  const {allowed, notice, status, remainingMs} = decideAccess(row.period, Number(process.env.CLOUD_TRIAL_DAYS || 0));
  if (allowed) return {level: "FULL", notice, status, expiresAt: queriedAt + remainingMs};
  if (status === "UNAVAILABLE") return {level: "BLOCKED", notice: "", status};
  return {
    level: "READ_ONLY",
    status,
    notice: notice || lapsedNotice(row.period),
  };
}

async function accessFor(hospitalId: string, run: () => Promise<Access>): Promise<Access> {
  const hit = cache.get(hospitalId);
  if (hit && Date.now() - hit.at < (hit.access.level === "FULL" ? CACHE_MS : RESTRICTED_CACHE_MS)
      && (hit.access.expiresAt === undefined || Date.now() < hit.access.expiresAt)) return hit.access;
  const access = await run();
  cache.set(hospitalId, {at: Date.now(), access});
  return access;
}

// The raw webhook router runs before subscriptionGate. Receipt creation is a write.
export async function merchantWriteAllowed(id:string) {
  if (!enforced) return true;
  try { return (await accessFor(id, () => runInHospital(id, check))).level === "FULL"; }
  catch { return false; }
}

/** Live updates are reads, so they continue in read-only mode; only a suspended hospital is cut off. */
export async function socketAllowed(id: string) {
  if (!enforced) return true;
  try { return (await accessFor(id, () => runInHospital(id, check))).level !== "BLOCKED"; }
  catch { return false; }
}

// Requests that never change records, plus signing in and out, stay open in read-only mode.
const READS = new Set(["GET", "HEAD", "OPTIONS"]);
// Printing a combined lab report records the print so its QR code can be verified: allowed too.
const ALWAYS_OPEN = /^\/(?:cloud\/hospital|cloud\/admin-setup(?:\/.*)?|auth\/(?:login|refresh|logout|me|heartbeat|change-password)|verify(?:\/.*)?|investigations\/report-prints)\/?$/i;

export function subscriptionGate(req: Request, res: Response, next: NextFunction) {
  const hospital = currentHospital();
  if (!enforced || !hospital || /^\/(?:cloud\/hospital|cloud\/admin-setup(?:\/.*)?|verify(?:\/.*)?)\/?$/i.test(req.path)) return next();
  void accessFor(hospital, check).then(({level, notice}) => {
    res.append("Access-Control-Expose-Headers", "X-Hospital-Access, X-Renewal-Notice");
    if (level === "BLOCKED") {
      if (/^\/auth\/logout\/?$/i.test(req.path)) return next();
      res.set("Cache-Control", "no-store").status(402).json({
        code: "HOSPITAL_ACCESS_RESTRICTED",
        error: "Hospital access suspended. Contact the platform operator.",
      });
      return;
    }
    if (level === "READ_ONLY") {
      res.set("X-Hospital-Access", "read-only");
      res.set("X-Renewal-Notice", notice);
      // Account administration never writes clinical records. Suspended accounts remain blocked above.
      const accountAction = req.method === "POST" && /^\/cloud\/administration\/(export|offboarding)\/?$/i.test(req.path);
      const disconnectMerchant = req.method === "POST" && /^\/cloud\/merchant-connections\/(?:(?:PAYSTACK|FLUTTERWAVE|MONIEPOINT_POS|MONNIFY)\/disconnect|sandbox\/webhooks\/(?:PAYSTACK|FLUTTERWAVE|MONNIFY)\/revoke)\/?$/.test(req.path);
      if (!READS.has(req.method) && !accountAction && !disconnectMerchant && !ALWAYS_OPEN.test(req.path)) {
        res.set("Cache-Control", "no-store").status(402).json({code: "HOSPITAL_READ_ONLY", error: notice});
        return;
      }
      return next();
    }
    res.set("X-Hospital-Access", "full");
    // Always sent, empty when there is nothing to say: on a 304 the browser keeps the cached copy's
    // headers unless the new response names them, which would leave an old notice showing.
    res.set("X-Renewal-Notice", notice || "");
    next();
  }, () => {
    res.status(503).json({error: "Unable to confirm hospital access. Please try again."});
  });
}


