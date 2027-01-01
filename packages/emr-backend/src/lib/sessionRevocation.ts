// Sessions end when the password changes (review P3), without a schema change: every access token carries
// a short fingerprint of the password hash it was issued against ("pwv"). A token whose fingerprint no
// longer matches the account is refused. The current fingerprint is cached for a few seconds per user;
// the server that made the change updates its cache at once and closes that user's live sockets.
import crypto from "crypto";
import prisma from "./prisma";

const SECRET = () => process.env.JWT_SECRET || "dev-secret";
const cache = new Map<string, { pwv: string | null; fetched: number }>();
const TTL_MS = 10_000;

export function passwordVersion(passwordHash: string) {
  return crypto.createHmac("sha256", SECRET()).update("pwv:" + passwordHash).digest("base64url").slice(0, 16);
}

async function currentVersion(userId: string): Promise<string | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.fetched < TTL_MS) return hit.pwv;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true, isActive: true } as any }) as any;
  const pwv = u && u.isActive !== false ? passwordVersion(u.passwordHash) : null;
  cache.set(userId, { pwv, fetched: Date.now() });
  return pwv;
}

/**
 * True when the token must be refused. Tokens issued before this check existed carry no fingerprint and
 * stay valid only until they expire (15 minutes by default).
 */
export async function tokenRevoked(userId: string, pwv: unknown) {
  if (pwv === undefined) return false;
  const now = await currentVersion(userId);
  return now === null || typeof pwv !== "string" || pwv !== now;
}

export function notePasswordChanged(userId: string, newHash: string) {
  cache.set(userId, { pwv: passwordVersion(newHash), fetched: Date.now() });
}
