// Zakatech EMR Cloud: slows password guessing at sign-in.
// - Per account (hospital + what was typed): after 5 wrong passwords within 15 minutes, that account's
//   sign-in is paused for 15 minutes. A correct password clears the count.
// - Per hospital: after 100 wrong passwords within 15 minutes (guessing across many accounts),
//   sign-in for that hospital is paused for 5 minutes.
// In-memory counts: the fallback when migration 128 is missing (see durableLoginThrottle.ts, used by sign-in),
// and still used directly by other callers. Not used in the single-hospital Enterprise build.
type Window = { count: number; since: number; until: number };
const ACCOUNT_LIMIT = 5, HOSPITAL_LIMIT = 100, WINDOW_MS = 15 * 60_000;
const ACCOUNT_PAUSE_MS = 15 * 60_000, HOSPITAL_PAUSE_MS = 5 * 60_000;
const accounts = new Map<string, Window>(), hospitals = new Map<string, Window>();

function current(map: Map<string, Window>, key: string, now: number) {
  const w = map.get(key);
  if (!w || (now - w.since > WINDOW_MS && now >= w.until)) return undefined;
  return w;
}
const accountKey = (hospital: string, typed: string) => hospital + "\u0000" + typed.trim().toLowerCase();

/** Milliseconds until sign-in may be tried again, or 0. */
export function loginPausedFor(hospital: string, typed: string, now = Date.now()) {
  const a = current(accounts, accountKey(hospital, typed), now), h = current(hospitals, hospital, now);
  return Math.max(0, (a?.until ?? 0) - now, (h?.until ?? 0) - now);
}

export function loginFailed(hospital: string, typed: string, now = Date.now()) {
  for (const [map, key, limit, pause] of [
    [accounts, accountKey(hospital, typed), ACCOUNT_LIMIT, ACCOUNT_PAUSE_MS],
    [hospitals, hospital, HOSPITAL_LIMIT, HOSPITAL_PAUSE_MS],
  ] as const) {
    const w = current(map, key, now) ?? { count: 0, since: now, until: 0 };
    w.count += 1;
    if (w.count >= limit) { w.until = now + pause; w.count = 0; w.since = now; }
    map.set(key, w);
  }
  if (accounts.size > 50_000) prune(now);
}

export function loginSucceeded(hospital: string, typed: string) {
  accounts.delete(accountKey(hospital, typed));
}

function prune(now: number) {
  for (const map of [accounts, hospitals])
    for (const [k, w] of map) if (now - w.since > WINDOW_MS && now >= w.until) map.delete(k);
}

/** For tests. */
export function resetLoginThrottle() { accounts.clear(); hospitals.clear(); }
