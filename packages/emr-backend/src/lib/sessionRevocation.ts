// Access tokens issued before the user's last password change are refused (review P3). The change time is
// cached for a few seconds per user so every request does not hit the database; the server that made the
// change updates its cache at once and closes that user's live sockets.
import prisma from "./prisma";

const cache = new Map<string, { changedAt: number; fetched: number }>();
const TTL_MS = 10_000;

async function changedAtMs(userId: string): Promise<number> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.fetched < TTL_MS) return hit.changedAt;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { passwordChangedAt: true } });
  const changedAt = u?.passwordChangedAt ? u.passwordChangedAt.getTime() : 0;
  cache.set(userId, { changedAt, fetched: Date.now() });
  return changedAt;
}

/** iat is in whole seconds; a token from before the change second is revoked. */
export async function tokenRevoked(userId: string, iatSeconds: number | undefined) {
  const changed = await changedAtMs(userId);
  if (!changed) return false;
  return typeof iatSeconds !== "number" || iatSeconds < Math.floor(changed / 1000);
}

export function notePasswordChanged(userId: string, at: Date) {
  cache.set(userId, { changedAt: at.getTime(), fetched: Date.now() });
}
