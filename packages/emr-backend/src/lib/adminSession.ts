import { createHmac } from "node:crypto";
import { cloudMode, currentHospital } from "./tenant";
import prisma from "./prisma";

// Every Cloud token carries a revision bound to the hospital, the user and the current password hash.
// A password change, reset or email recovery changes the hash, so earlier tokens stop working (review P3).
// Every role is checked against the database on every request (second recheck: no cache by default, so every
// application instance refuses an old token the moment the change commits; SESSION_CHECK_CACHE_MS can turn
// a short cache on). Tokens from before revisions existed are refused once the password has changed after
// they were issued (PASSWORD_CHANGED / ADMIN_EMAIL_RESET audit rows).
type Account = { id: string; role: string; passwordHash: string };
export function adminClaim(user: Account) {
  if (!cloudMode) return {};
  const key = process.env.JWT_SECRET;
  if (!key || !currentHospital()) throw new Error("Missing Cloud configuration");
  return { revision: createHmac("sha256", key)
    .update(JSON.stringify([user.role === "ADMIN" ? "admin-session" : "staff-session", currentHospital(), user.id, user.passwordHash])).digest("base64url") };
}
export const sessionClaim = adminClaim;

export async function validAdmin(id: string, revision?: string) {
  const user = await prisma.user.findUnique({ where: { id },
    select: { id: true, role: true, isActive: true, passwordHash: true } });
  if (!user?.isActive || user.role !== "ADMIN") return false;
  if (revision) return adminClaim(user).revision === revision;
  // Keep pre-rollout sessions only until the first email reset.
  return !(await prisma.auditLog.findFirst({ where: { userId: id, action: "ADMIN_EMAIL_RESET" }, select: { id: true } }));
}

const cache = new Map<string, { revision: string | null; fetched: number }>();
const ttlMs = () => Math.max(0, Number(process.env.SESSION_CHECK_CACHE_MS ?? 0) || 0);
const cacheKey = (id: string) => (currentHospital() || "-") + ":" + id;
export const PASSWORD_CHANGED = "PASSWORD_CHANGED";

/** A token without a revision (issued before revisions existed) stops working once the password changes after it was issued. */
async function changedSince(id: string, issuedAtSeconds?: number) {
  if (!issuedAtSeconds) return true;
  return !!(await prisma.auditLog.findFirst({ where: { userId: id, action: { in: [PASSWORD_CHANGED, "ADMIN_EMAIL_RESET"] },
    createdAt: { gte: new Date(issuedAtSeconds * 1000) } }, select: { id: true } }));
}

/** Any Cloud role. issuedAt: the token's iat, used only for tokens without a revision. */
export async function validSession(id: string, role: string, revision?: string, issuedAt?: number) {
  if (!revision) {
    if (role === "ADMIN" && !(await validAdmin(id))) return false;
    return !(await changedSince(id, issuedAt));
  }
  if (role === "ADMIN") return validAdmin(id, revision);
  const ttl = ttlMs(), k = cacheKey(id), hit = cache.get(k);
  let current: string | null;
  if (ttl > 0 && hit && Date.now() - hit.fetched < ttl) current = hit.revision;
  else {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, isActive: true, passwordHash: true } });
    current = user?.isActive ? (adminClaim(user) as { revision?: string }).revision ?? null : null;
    if (ttl > 0) cache.set(k, { revision: current, fetched: Date.now() });
  }
  return current !== null && current === revision;
}

/** Call after a password changes so this server refuses old tokens straight away (only matters with a cache). */
export function forgetSession(id: string) { cache.delete(cacheKey(id)); }
