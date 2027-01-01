import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import { currentHospital, isHospitalCode } from "../lib/tenant";
import { cloudEmailConfigured, sendCloudEmail } from "../services/cloudEmail";
import { durableLoginSucceeded } from "../lib/durableLoginThrottle";
import { wsManager } from "../lib/wsManager";
import { forgetSession } from "../lib/adminSession";

const router = Router();
const eligible = { role: "ADMIN" as const, isActive: true, passwordHash: { startsWith: "$2" } };
const columns = { id: true, email: true, passwordHash: true, staffId: true };
type Admin = { id: string; email: string; passwordHash: string };
// Domain separation from initial setup. Password and address changes invalidate the link.
function digest(user: Admin, token: string) {
  return createHash("sha256").update(JSON.stringify([
    "administrator-recovery-v1", currentHospital(), user.id, user.email, user.passwordHash, token
  ])).digest("hex");
}

async function issue(email: string, code: string, origin: string) {
  const delivery = await prisma.$transaction(async tx => {
    const found = await tx.user.findFirst({ where: { ...eligible, email }, select: { id: true } });
    if (!found) return;
    await tx.$queryRaw`SELECT id FROM cloud_emr.users WHERE id=${found.id} FOR UPDATE`;
    const user = await tx.user.findFirst({ where: { ...eligible, email, id: found.id }, select: columns });
    if (!user) return;
    const [limit] = await tx.$queryRaw<{allowed:boolean}[]>`
      SELECT count(*) < 5 AND count(*) FILTER (WHERE created_at > now()-interval '1 minute')=0 AS allowed
      FROM cloud_core.horama_admin_setup WHERE user_id=${user.id} AND created_at > now()-interval '1 day'`;
    if (!limit.allowed) return;
    const token = Buffer.from(user.id).toString("base64url")+"."+randomBytes(32).toString("base64url");
    await tx.$executeRaw`INSERT INTO cloud_core.horama_admin_setup(user_id,token_hash,expires_at)
      VALUES(${user.id},${digest(user,token)},now()+interval '15 minutes')`;
    return { token, to: user.email };
  });
  if (!delivery) return;
  const link = origin+"/login?hospital="+encodeURIComponent(code)+"#admin-reset="+delivery.token;
  await sendCloudEmail(delivery.to, "Reset your Zakatech EMR Cloud password",
    "A password reset was requested for the administrator account at "+code+".\n\n"+
    "Choose a new password using this private link within 15 minutes. It works once.\n\n"+link+
    "\n\nIf you did not request this, ignore this email. Never forward this link.", delivery.token);
}

router.post("/recover", async (req,res) => {
  res.set("Cache-Control","no-store");
  const hospital = currentHospital();
  const { hospital: code, action, email, token, newPassword } = req.body || {};
  if (!hospital || !isHospitalCode(code) || req.headers.authorization || req.body?.refreshToken)
    return res.sendStatus(400);
  if (action === "request") {
    if (typeof email !== "string" || email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))
      return res.sendStatus(400);
    const web = (process.env.CLOUD_WEB_URL || process.env.CORS_ORIGIN || "").replace(/\/+$/, "");
    if (!cloudEmailConfigured() || !/^https:\/\/[a-z0-9.-]+$/i.test(web)) return res.sendStatus(503);
    // Respond before account lookup and delivery to avoid account discovery by timing.
    res.sendStatus(202);
    void issue(email.toLowerCase(),code,web).catch(() => console.warn("[admin-recovery] delivery unavailable"));
    return;
  }
  if (action !== "reset" || typeof token !== "string" || !/^[\w-]{1,512}\.[\w-]{43}$/.test(token) ||
      typeof newPassword !== "string" || newPassword.trim().length < 12 || Buffer.byteLength(newPassword)>72)
    return res.sendStatus(400);
  const id = Buffer.from(token.split(".")[0],"base64url").toString();
  if (!id || id.includes("\0")) return res.sendStatus(400);
  try {
    const account = await prisma.$transaction(async tx => {
      const user = await tx.user.findFirst({ where: { ...eligible, id }, select: columns });
      if (!user) return;
      const used = await tx.$executeRaw`UPDATE cloud_core.horama_admin_setup SET used_at=clock_timestamp()
        WHERE user_id=${id} AND token_hash=${digest(user,token)} AND used_at IS NULL AND expires_at>clock_timestamp()`;
      if (used!==1) return;
      // Email recovery deliberately requires 12+ characters (it is unattended); it must also differ from the current password.
      if (await bcrypt.compare(newPassword,user.passwordHash)) return "SAME" as const;
      const changed = await tx.user.updateMany({where:{...eligible,id,email:user.email,passwordHash:user.passwordHash},
        data:{passwordHash:await bcrypt.hash(newPassword,12)}});
      if (changed.count!==1) return;
      await tx.refreshToken.updateMany({where:{userId:id,revoked:false},data:{revoked:true}});
      await tx.auditLog.create({data:{userId:id,entity:"SESSION",action:"ADMIN_EMAIL_RESET"}});
      // Outstanding emailed payment codes die with the old password (review C5).
      await tx.$executeRaw`UPDATE cloud_core.merchant_email_codes SET used_at=clock_timestamp() WHERE actor_id=${id} AND used_at IS NULL`;
      return { email:user.email, staffId:user.staffId };
    });
    if (account === "SAME") return res.status(400).json({ error: "Choose a password different from your current one." });
    if (!account) return res.sendStatus(403);
    forgetSession(id);
    wsManager.disconnectAdmin(id);
    for (const key of [account.email,account.staffId]) {
      if (key) await durableLoginSucceeded(hospital,key).catch(()=>undefined);
    }
    return res.json({ok:true});
  } catch { return res.sendStatus(503); }
});
export default router;
