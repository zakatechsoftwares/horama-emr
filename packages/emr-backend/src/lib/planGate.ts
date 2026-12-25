// Zakatech EMR Cloud: lock modules the hospital's plan does not include (see planModules.ts).
// Creating or changing records in a module outside the plan answers 403 { code: "PLAN_UPGRADE_REQUIRED",
// requiredPlan }. Reading stays open: other screens list these records (empty for a new hospital), and a
// hospital that moves to a smaller plan keeps access to its history. Enterprise is never affected.
// Until migration 132 is installed every hospital keeps every module.
import type { Request, Response, NextFunction } from "express";
import prisma from "./prisma";
import { cloudMode, currentHospital } from "./tenant";
import { PLAN_NAMES, requiredTier } from "./planModules";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
export type Plan = { code: string | null; name: string; tier: 1 | 2 | 3 };
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; plan: Plan }>();
let installed: boolean | null = null;
/** Tests only. */
export function resetPlanCache() { cache.clear(); installed = null; }

export async function currentPlan(): Promise<Plan> {
  const everything: Plan = { code: null, name: "Premium", tier: 3 };
  const hospital = currentHospital();
  if (!cloudMode || !hospital || installed === false) return everything;
  const hit = cache.get(hospital);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.plan;
  try {
    const [row] = await prisma.$queryRaw<{ p: { code: string | null; name: string; tier: number } | null }[]>`SELECT cloud_core.horama_plan_tier() AS p`;
    installed = true;
    const tier = ([1, 2, 3] as const).find(t => t === Number(row?.p?.tier)) ?? 3;
    const plan: Plan = { code: row?.p?.code ?? null, name: row?.p?.name || PLAN_NAMES[tier], tier };
    cache.set(hospital, { at: Date.now(), plan });
    return plan;
  } catch (e: any) {
    if (e?.meta?.code === "42883" || /horama_plan_tier.*does not exist/i.test(String(e?.message ?? ""))) {
      if (installed === null) console.warn("[plan-gate] migration 132 not installed; every module available");
      installed = false;
      return everything;
    }
    throw e;
  }
}

export async function planGate(req: Request, res: Response, next: NextFunction) {
  if (!cloudMode || !currentHospital()) return next();
  const needed = requiredTier(req.path);
  if (needed === 1 || READS.has(req.method)) return next();
  try {
    const plan = await currentPlan();
    if (plan.tier >= needed) return next();
    res.status(403).json({
      error: `This module is part of the ${PLAN_NAMES[needed]} plan. Your hospital is on the ${plan.name} plan.`,
      code: "PLAN_UPGRADE_REQUIRED", requiredPlan: PLAN_NAMES[needed], currentPlan: plan.name,
    });
  } catch (e) { next(e); }
}
