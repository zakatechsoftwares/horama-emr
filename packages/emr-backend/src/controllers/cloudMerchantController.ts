import { Router, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";
import { cloudMode, currentHospital } from "../lib/tenant";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { loginPausedFor, loginFailed, loginSucceeded } from "../lib/loginThrottle";
import { encryptMerchantSecret, isMerchantProvider, merchantEncryptionKey, MerchantConnectionError, proveSandboxConnection, providers, serializeMerchantCredential } from "../services/cloudMerchantCredentials";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(authenticate, authorize(UserRole.ADMIN, UserRole.PROPRIETOR));
const ready = () => cloudMode && process.env.CLOUD_MERCHANT_SANDBOX_MODE === "on" && !!merchantEncryptionKey();

async function activeAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!cloudMode || !currentHospital()) return res.status(404).json({error:"Cloud merchant setup unavailable"});
    const staff = await prisma.user.findUnique({where:{id:req.user!.id}, select:{role:true,isActive:true}});
    if (!staff?.isActive || ![UserRole.ADMIN,UserRole.PROPRIETOR].some(role => role === staff.role)) return res.status(403).json({error:"Active administrator required"});
    next();
  } catch { res.status(503).json({error:"Unable to confirm administrator access"}); }
}
router.use(activeAdmin);

async function reauthenticate(req: AuthRequest, res: Response) {
  const hospitalId = currentHospital()!;
  const id = req.user!.id;
  const throttle = "merchant-setup:" + id;
  if (loginPausedFor(hospitalId, throttle)) { res.status(429).json({error:"Too many attempts. Try again later."}); return false; }
  const staff = await prisma.user.findUnique({where:{id},select:{passwordHash:true,isActive:true,role:true}});
  const password = req.body?.password;
  if (!staff?.isActive || ![UserRole.ADMIN,UserRole.PROPRIETOR].some(role => role === staff.role) ||
      typeof password !== "string" || password.length < 1 || password.length > 128 || !await bcrypt.compare(password,staff.passwordHash)) {
    loginFailed(hospitalId,throttle);
    res.status(403).json({error:"Administrator password confirmation failed"});
    return false;
  }
  loginSucceeded(hospitalId,throttle);
  return true;
}

router.get("/", async (_req, res) => {
  try {
    const rows = await prisma.$queryRaw<{provider:string; verified_at:Date}[]>`
      SELECT provider,verified_at FROM cloud_core.horama_merchant_connections
      WHERE hospital_id=${currentHospital()!}::uuid`;
    return res.json({sandboxEnabled:ready(),liveEnabled:false,providers:providers.map(provider=>({
      provider,verifiedAt:rows.find(r=>r.provider===provider)?.verified_at ?? null
    }))});
  } catch { return res.status(503).json({error:"Payment setup is not available yet"}); }
});
router.post("/:provider/verify",async(req:AuthRequest,res)=>{
  const provider=req.params.provider;
  if (!isMerchantProvider(provider)) return res.status(404).json({error:"Unknown payment provider"});
  if (!ready()) return res.status(503).json({error:"Sandbox connections are disabled"});
  try {
    if (!await reauthenticate(req,res)) return;
    // Fail closed: explicitly require acknowledgement that no actual payment will be posted.
    if (req.body?.sandboxOnly !== true) return res.status(400).json({error:"Confirm sandbox mode"});
    const token=req.body?.credential;
    await proveSandboxConnection(provider,token,req.body?.reference);
    const key=merchantEncryptionKey();
    if (!key) return res.status(503).json({error:"Credential storage is not available"});
    const hospitalId=currentHospital()!;
    const encrypted=encryptMerchantSecret(key,hospitalId,provider,serializeMerchantCredential(provider,token,req.body?.reference));
    await prisma.$transaction(async(tx)=>{
      await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connections(hospital_id,provider,encrypted_credential,updated_by)
        VALUES(${hospitalId}::uuid,${provider},${encrypted},${req.user!.id})
        ON CONFLICT(hospital_id,provider) DO UPDATE SET encrypted_credential=EXCLUDED.encrypted_credential,
        verified_at=clock_timestamp(),updated_by=EXCLUDED.updated_by`;
      await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
        VALUES(${hospitalId}::uuid,${provider},'SANDBOX_VERIFIED',${req.user!.id})`;
    });
    return res.json({verified:true,environment:"SANDBOX",liveEnabled:false});
  } catch(e) {
    if (e instanceof MerchantConnectionError) return res.status(400).json({error:e.message});
    // Never echo request headers, credentials, provider response bodies or SQL bind values.
    return res.status(503).json({error:"Unable to complete sandbox connection"});
  }
});
router.post("/:provider/disconnect",async(req:AuthRequest,res)=>{
  const provider=req.params.provider;
  if (!isMerchantProvider(provider)) return res.status(404).json({error:"Unknown payment provider"});
  try {
    if (!await reauthenticate(req,res)) return;
    const hospitalId=currentHospital()!;
    await prisma.$transaction(async(tx)=>{
      const count=await tx.$executeRaw`DELETE FROM cloud_core.horama_merchant_connections WHERE hospital_id=${hospitalId}::uuid AND provider=${provider}`;
      if(count>0) await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
        VALUES(${hospitalId}::uuid,${provider},'DISCONNECTED',${req.user!.id})`;
    });
    return res.json({disconnected:true});
  } catch { return res.status(503).json({error:"Unable to disconnect. You may revoke access directly with your provider."}); }
});
export default router;

