import { createHmac } from "node:crypto";
import { cloudMode, currentHospital } from "./tenant";
import prisma from "./prisma";

type Account = { id: string; role: string; passwordHash: string };
export function adminClaim(user: Account) {
  if (!cloudMode || user.role !== "ADMIN") return {};
  const key = process.env.JWT_SECRET;
  if (!key || !currentHospital()) throw new Error("Missing Cloud configuration");
  return { revision: createHmac("sha256", key)
    .update(JSON.stringify(["admin-session", currentHospital(), user.id, user.passwordHash])).digest("base64url") };
}

export async function validAdmin(id: string, revision?: string) {
  const user = await prisma.user.findUnique({ where: { id },
    select: { id: true, role: true, isActive: true, passwordHash: true } });
  if (!user?.isActive || user.role !== "ADMIN") return false;
  if (revision) return adminClaim(user).revision === revision;
  // Keep pre-rollout sessions only until the first email reset.
  return !(await prisma.auditLog.findFirst({ where: { userId: id, action: "ADMIN_EMAIL_RESET" }, select: { id: true } }));
}
