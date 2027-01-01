// Sessions end when the password changes (review P3), without a schema change: every access token carries
// a short fingerprint of the password hash it was issued against ("pwv"). A token whose fingerprint no
// longer matches the account is refused.
//
// Second recheck:
// - The fingerprint is read from the database on every check by default (a primary-key lookup), so every
//   application instance refuses an old token the moment the change commits. SESSION_CHECK_CACHE_MS can
//   turn on a short cache; the instance that made the change always updates its own cache at once.
// - Tokens without a fingerprint (issued before this check existed) are refused; the web app refreshes
//   them silently, and the refresh issues a fingerprinted token.
// - Open sockets are re-checked on a timer (see wsManager), so sockets on other instances close too.
import crypto from "crypto";
import prisma from "./prisma";

const SECRET = () => process.env.JWT_SECRET || "dev-secret";
const cache = new Map<string, { pwv: string | null; fetched: number }>();
const ttlMs = () => Math.max(0, Number(process.env.SESSION_CHECK_CACHE_MS ?? 0) || 0);

export function passwordVersion(passwordHash: string) {
  return crypto.createHmac("sha256", SECRET()).update("pwv:" + passwordHash).digest("base64url").slice(0, 16);
}

async function currentVersion(userId: string): Promise<string | null> {
  const ttl = ttlMs();
  const hit = cache.get(userId);
  if (ttl > 0 && hit && Date.now() - hit.fetched < ttl) return hit.pwv;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true, isActive: true } as any }) as any;
  const pwv = u && u.isActive !== false ? passwordVersion(u.passwordHash) : null;
  if (ttl > 0) cache.set(userId, { pwv, fetched: Date.now() });
  return pwv;
}

/** True when the token must be refused: no fingerprint, an old fingerprint, or an inactive account. */
export async function tokenRevoked(userId: string, pwv: unknown) {
  if (typeof pwv !== "string" || !pwv) return true;
  const now = await currentVersion(userId);
  return now === null || pwv !== now;
}

export function notePasswordChanged(userId: string, newHash: string) {
  if (ttlMs() > 0) cache.set(userId, { pwv: passwordVersion(newHash), fetched: Date.now() });
  else cache.delete(userId);
}
