/**
 * Cloud: whether a hospital has switched on thumbprint consent (off by default). Stored in
 * cloud_emr.consent_capture_settings, one row per hospital, read through the hospital's own
 * database connection, so a hospital only ever sees and changes its own switch.
 * Thumbprint consent is part of the Premium plan (owner decision, 23 Dec 2026): on a smaller plan the
 * switch can't be turned on, and a switch left on from a Premium period stops taking new thumbprints
 * (thumbprints already saved still print).
 * Enterprise: always on (the server's CONSENT_FINGERPRINT_KEY decides readiness).
 */
import prisma from "./prisma";
import { cloudMode } from "./tenant";
import { currentPlan } from "./planGate";
import { PLAN_NAMES } from "./planModules";

export const THUMBPRINT_TIER = 3 as const;
export const THUMBPRINT_PLAN = PLAN_NAMES[THUMBPRINT_TIER];

/** Does this hospital's plan include thumbprint consent? */
export async function thumbprintPlanOk(): Promise<boolean> {
  if (!cloudMode) return true;
  return (await currentPlan()).tier >= THUMBPRINT_TIER;
}

/** The administrator's switch, as stored (ignores the plan). */
export async function thumbprintSwitchOn(): Promise<boolean> {
  if (!cloudMode) return true;
  const rows = await prisma.$queryRaw<{ e: boolean }[]>`SELECT thumbprint_enabled AS e FROM cloud_emr.consent_capture_settings LIMIT 1`;
  return rows[0]?.e === true;
}

/** Can this hospital take new thumbprints now: switch on and a plan that includes it. */
export async function thumbprintEnabled(): Promise<boolean> {
  if (!cloudMode) return true;
  return (await thumbprintPlanOk()) && (await thumbprintSwitchOn());
}

export async function setThumbprintEnabled(enabled: boolean, userId: string): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO cloud_emr.consent_capture_settings (thumbprint_enabled, updated_at, "updatedById")
    VALUES (${enabled}, now(), ${userId})
    ON CONFLICT (hospital_id) DO UPDATE SET thumbprint_enabled = EXCLUDED.thumbprint_enabled, updated_at = now(), "updatedById" = EXCLUDED."updatedById"`;
}
