/**
 * Cloud: whether a hospital has switched on thumbprint consent (off by default). Stored in
 * cloud_emr.consent_capture_settings, one row per hospital, read through the hospital's own
 * database connection, so a hospital only ever sees and changes its own switch.
 * Enterprise: always on (the server's CONSENT_FINGERPRINT_KEY decides readiness).
 */
import prisma from "./prisma";
import { cloudMode } from "./tenant";

export async function thumbprintEnabled(): Promise<boolean> {
  if (!cloudMode) return true;
  const rows = await prisma.$queryRaw<{ e: boolean }[]>`SELECT thumbprint_enabled AS e FROM cloud_emr.consent_capture_settings LIMIT 1`;
  return rows[0]?.e === true;
}

export async function setThumbprintEnabled(enabled: boolean, userId: string): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO cloud_emr.consent_capture_settings (thumbprint_enabled, updated_at, "updatedById")
    VALUES (${enabled}, now(), ${userId})
    ON CONFLICT (hospital_id) DO UPDATE SET thumbprint_enabled = EXCLUDED.thumbprint_enabled, updated_at = now(), "updatedById" = EXCLUDED."updatedById"`;
}
