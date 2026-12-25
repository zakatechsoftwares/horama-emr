// Zakatech EMR Cloud: the sign-in throttle kept in PostgreSQL (migration 128), so it survives restarts
// and is shared by every API replica. Same limits as loginThrottle.ts: 5 wrong passwords per account in
// 15 minutes pause that account 15 minutes; 100 across the hospital pause it 5 minutes.
// The database only ever sees a SHA-256 digest of what was typed, scoped to the signed-in hospital.
// If migration 128 is not installed yet, it falls back to the in-memory throttle (one replica only).
import { createHash } from "crypto";
import prisma from "./prisma";
import { loginFailed, loginPausedFor, loginSucceeded } from "./loginThrottle";

const digest = (typed: string) => createHash("sha256").update(typed.trim().toLowerCase()).digest("hex");
let durable: boolean | null = null; // null: not yet known

function missing(e: any) {
  // 42883: function does not exist (migration 128 not applied).
  return e?.meta?.code === "42883" || e?.code === "42883" || /does not exist/i.test(String(e?.message ?? ""));
}
async function attempt<T>(sql: () => Promise<T>, fallback: () => T): Promise<T> {
  if (durable === false) return fallback();
  try { const out = await sql(); durable = true; return out; }
  catch (e) {
    if (!missing(e)) throw e;
    if (durable === null) console.warn("[login-throttle] migration 128 not installed; using in-memory throttle");
    durable = false;
    return fallback();
  }
}

/** Milliseconds until sign-in may be tried again, or 0. */
export function durableLoginPausedFor(hospital: string, typed: string): Promise<number> {
  return attempt(async () => {
    const [row] = await prisma.$queryRaw<{ s: number }[]>`SELECT cloud_core.horama_login_wait(${digest(typed)}) AS s`;
    return Math.max(0, Number(row?.s ?? 0)) * 1000;
  }, () => loginPausedFor(hospital, typed));
}
// PostgreSQL returns void from the two mutation functions. Cast to text so Prisma never
// tries to deserialize a void column; the call still executes with the same tenant and privileges.
export function durableLoginFailed(hospital: string, typed: string): Promise<void> {
  return attempt(async () => { await prisma.$queryRaw`SELECT cloud_core.horama_login_failed(${digest(typed)})::text AS applied`; },
    () => loginFailed(hospital, typed));
}
export function durableLoginSucceeded(hospital: string, typed: string): Promise<void> {
  return attempt(async () => { await prisma.$queryRaw`SELECT cloud_core.horama_login_ok(${digest(typed)})::text AS applied`; },
    () => loginSucceeded(hospital, typed));
}
