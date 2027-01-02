// One password rule for every place a password is set (review P1/P2): change, staff creation, admin reset.
// bcrypt only uses the first 72 bytes, so the limit is counted in UTF-8 bytes, not characters.
import bcrypt from "bcryptjs";

// Cloud keeps the 10-character minimum its set-up links already used.
export const PASSWORD_MIN_CHARS = 10;
export const PASSWORD_MAX_BYTES = 72;

/** Returns a plain error message, or null when the password is acceptable. */
export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== "string" || !pw) return "Enter a password.";
  if ([...pw].length < PASSWORD_MIN_CHARS) return `The password must be at least ${PASSWORD_MIN_CHARS} characters.`;
  if (Buffer.byteLength(pw, "utf8") > PASSWORD_MAX_BYTES) return `The password is too long. Use at most ${PASSWORD_MAX_BYTES} characters (fewer if it has accented letters or emoji).`;
  if (!pw.trim()) return "The password cannot be only spaces.";
  return null;
}

/** True when the new password would sign in to the current account (the same effective password). */
export async function sameAsCurrent(newPassword: string, currentHash: string) {
  return bcrypt.compare(newPassword, currentHash);
}
