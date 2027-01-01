import { createHmac } from "node:crypto";
import { cloudMode, currentHospital } from "./tenant";
import prisma from "./prisma";

// Every Cloud token carries a revision bound to the hospital, the user and the current password hash.
// A password change, reset or email recovery changes the hash, so earlier tokens stop working (review P3).
// Administrators have been checked on every request since the admin recovery change; all other staff are
// now checked too, with a 10-second per-user cache that the server making a change clears at once.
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
const TTL_MS = 10_000;
const cacheKey = (id: string) => (currentHospital() || "-") + ":" + id;

/** Any Cloud role. Tokens from before this change carry no staff revision and last only until they expire. */
export async function validSession(id: string, role: string, revision?: string) {
  if (role === "ADMIN") return validAdmin(id, revision);
  if (!revision) return true;
  const k = cacheKey(id), hit = cache.get(k);
  let current: string | null;
  if (hit && Date.now() - hit.fetched < TTL_MS) current = hit.revision;
  else {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, isActive: true, passwordHash: true } });
    current = user?.isActive ? (adminClaim(user) as { revision?: string }).revision ?? null : null;
    cache.set(k, { revision: current, fetched: Date.now() });
  }
  return current !== null && current === revision;
}

/** Call after a password changes so this server refuses old tokens straight away. */
export function forgetSession(id: string) { cache.delete(cacheKey(id)); }
