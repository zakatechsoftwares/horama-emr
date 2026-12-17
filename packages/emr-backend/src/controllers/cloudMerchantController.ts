import { Router, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";
import { cloudMode, currentHospital, hospitalByCode, isHospitalCode } from "../lib/tenant";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { loginPausedFor, loginFailed, loginSucceeded } from "../lib/loginThrottle";
import { decryptMerchantSecret, encryptMerchantSecret, isMerchantProvider, merchantEncryptionKey, MerchantConnectionError, proveSandboxConnection, providers, serializeMerchantCredential } from "../services/cloudMerchantCredentials";

import { initializeSandboxCheckout, isOnlineProvider, isPaymentPurpose, isUuid, sandboxAmount, sandboxCheckoutConfig, type OnlineProvider, type PaymentPurpose } from "../services/cloudMerchantCheckout";

import { sandboxReady, checkoutReady, webhookReady, reconcileSandboxIntent, type IntentRow, type ConnectionRow } from "../services/cloudMerchantReconciliation";
import { validateWebhookSecret, webhookOrigin } from "../services/cloudMerchantWebhook";
const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(authenticate, authorize(UserRole.ADMIN, UserRole.PROPRIETOR));
const ready = sandboxReady;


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
    return res.json({sandboxEnabled:ready(),checkoutEnabled:checkoutReady(),webhookEnabled:webhookReady(),liveEnabled:false,providers:providers.map(provider=>({
      provider,verifiedAt:rows.find(r=>r.provider===provider)?.verified_at ?? null
    }))});
  } catch { return res.status(503).json({error:"Payment setup is not available yet"}); }
});
type PublicIntent = {id:string; provider:OnlineProvider; purpose:PaymentPurpose; reference:string;
  amount_kobo:number; status:string; checkout_url:string|null; created_at:Date; receipt_no:string|null; verified_at:Date|null; verification_source:string|null;
  connection_current:boolean};

async function listIntents(id:string|null=null):Promise<PublicIntent[]> {
  const hospital=currentHospital()!;
  return prisma.$queryRaw<PublicIntent[]>`
    SELECT i.id::text,i.provider,i.purpose,i.reference,i.amount_kobo,i.status,
      CASE WHEN ${checkoutReady()} AND c.connection_version=i.connection_version AND i.status='PENDING' THEN i.checkout_url ELSE NULL END AS checkout_url,
      i.created_at,r.receipt_no,r.verified_at,r.verification_source,(c.connection_version IS NOT NULL AND c.connection_version=i.connection_version) AS connection_current
    FROM cloud_core.horama_merchant_sandbox_intents i
    LEFT JOIN cloud_core.horama_merchant_connections c ON c.hospital_id=i.hospital_id AND c.provider=i.provider
    LEFT JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.hospital_id=i.hospital_id AND r.intent_id=i.id
    WHERE i.hospital_id=${hospital}::uuid AND (${id}::uuid IS NULL OR i.id=${id}::uuid)
    ORDER BY i.created_at DESC LIMIT 100`;
}
async function replyIntent(res:Response,id:string) {
  const [row]=await listIntents(id);
  if(!row) return res.status(404).json({error:"Sandbox transaction not found"});
  return res.json({intent:row,environment:"SANDBOX",liveEnabled:false});
}
router.get("/sandbox/intents",async(_req,res)=>{
  try { return res.json({intents:await listIntents(),checkoutEnabled:checkoutReady(),environment:"SANDBOX"}); }
  catch { return res.status(503).json({error:"Sandbox transaction history unavailable"}); }
});
router.post("/sandbox/intents",async(req:AuthRequest,res)=>{
  const {provider,purpose,requestId,amount,sandboxOnly}=req.body||{};
  const amountKobo=sandboxAmount(amount),config=sandboxCheckoutConfig(),key=merchantEncryptionKey();
  if(!checkoutReady()||!config||!key) return res.status(503).json({error:"Sandbox checkout is disabled"});
  if(sandboxOnly!==true||!isOnlineProvider(provider)||!isPaymentPurpose(purpose)||!isUuid(requestId)||amountKobo===null)
    return res.status(400).json({error:"Choose a fictional invoice/deposit, an online sandbox provider and a test amount from ₦100 to ₦10,000"});
  const hospital=currentHospital()!,actor=req.user!.id;
  try {
    if(!await reauthenticate(req,res)) return;
    const reserved=await prisma.$transaction(async tx=>{
      // Serialise reservation and hourly quota per hospital, across replicas. No provider network calls in this transaction.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"merchant-sandbox:"+hospital},0))`;
      const [existing]=await tx.$queryRaw<IntentRow[]>`SELECT * FROM cloud_core.horama_merchant_sandbox_intents
        WHERE hospital_id=${hospital}::uuid AND request_id=${requestId}::uuid`;
      if(existing) {
        if(existing.provider!==provider||existing.purpose!==purpose||existing.amount_kobo!==amountKobo) return {error:"Request ID already used for different test details",code:409} as const;
        return {intent:existing,connection:null} as const;
      }
      const [quota]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM cloud_core.horama_merchant_sandbox_intents
        WHERE hospital_id=${hospital}::uuid AND created_at>clock_timestamp()-interval '1 hour'`;
      if(quota.n>=20) return {error:"Sandbox creation limit reached. Try again later.",code:429} as const;
      const [connection]=await tx.$queryRaw<ConnectionRow[]>`SELECT encrypted_credential,connection_version FROM cloud_core.horama_merchant_connections
        WHERE hospital_id=${hospital}::uuid AND provider=${provider} FOR SHARE`;
      if(!connection) return {error:"Verify your hospital's sandbox connection first",code:409} as const;
      const [intent]=await tx.$queryRaw<IntentRow[]>`INSERT INTO cloud_core.horama_merchant_sandbox_intents
        (hospital_id,request_id,provider,purpose,connection_version,amount_kobo,created_by)
        VALUES(${hospital}::uuid,${requestId}::uuid,${provider},${purpose},${connection.connection_version}::uuid,${amountKobo},${actor}) RETURNING *`;
      return {intent,connection} as const;
    });
    if("error" in reserved) return res.status(reserved.code ?? 503).json({error:reserved.error});
    const {intent,connection}=reserved;
    // A repeated request returns the existing intent rather than starting a second provider checkout.
    if(!connection) return replyIntent(res,intent.id);
    try {
      const plaintext=decryptMerchantSecret(key,hospital,provider,connection.encrypted_credential);
      const initialized=await initializeSandboxCheckout(provider,plaintext,{reference:intent.reference,amountKobo},config);
      await prisma.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents i SET status='PENDING',checkout_url=${initialized.url},
        initialized_transaction_id=${initialized.transactionId} WHERE i.hospital_id=${hospital}::uuid AND i.id=${intent.id}::uuid AND i.status='INITIALIZING'
        AND EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connections c WHERE c.hospital_id=i.hospital_id AND c.provider=i.provider AND c.connection_version=i.connection_version)`;
    } catch {
      // Ambiguous network failure: NEVER attempt a second initialize for this reference.
      await prisma.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET status='REVIEW'
        WHERE hospital_id=${hospital}::uuid AND id=${intent.id}::uuid AND status='INITIALIZING'`;
    }
    return replyIntent(res,intent.id);
  }catch{return res.status(503).json({error:"Sandbox request could not be confirmed. Check history before retrying."});}
});
router.post("/sandbox/intents/:id/check",async(req:AuthRequest,res)=>{
  const id=req.params.id;
  if(!isUuid(id))return res.status(404).json({error:"Sandbox transaction not found"});
  try{
    const result=await reconcileSandboxIntent(id,{kind:"MANUAL",actor:req.user!.id});
    if(result.state==="NOT_FOUND")return res.status(404).json({error:"Sandbox transaction not found"});
    if(result.state==="UNAVAILABLE")return res.status(503).json({error:"Sandbox checkout is disabled"});
    if(result.state==="STALE")return res.status(409).json({error:"Connection replaced or disconnected. Test transaction requires review."});
    if(result.state==="THROTTLED")return res.status(429).json({error:"Please wait 60 seconds before checking again."});
    return replyIntent(res,id);
  }catch{return res.status(503).json({error:"Provider result unavailable. No new receipt was confirmed. Check again later."});}
});
router.get("/sandbox/webhooks",async(_req,res)=>{
  try{
    const origin=webhookOrigin();
    const rows=await prisma.$queryRaw<{provider:OnlineProvider;webhook_endpoint_id:string;webhook_hospital_code:string;webhook_configured_at:Date}[]>`
      SELECT provider,webhook_endpoint_id,webhook_hospital_code,webhook_configured_at FROM cloud_core.horama_merchant_connections
      WHERE hospital_id=${currentHospital()!}::uuid AND webhook_endpoint_id IS NOT NULL`;
    return res.json({enabled:webhookReady(),webhooks:rows.map(r=>({provider:r.provider,configuredAt:r.webhook_configured_at,
      url:webhookReady()&&origin?origin+"/api/cloud/merchant-webhooks/"+r.webhook_hospital_code+"/"+r.provider+"/"+r.webhook_endpoint_id:null}))});
  }catch{return res.status(503).json({error:"Webhook settings unavailable"});}
});
router.post("/sandbox/webhooks/:provider",async(req:AuthRequest,res)=>{
  const provider=req.params.provider;
  const {hospitalCode,sandboxOnly,signingSecret}=req.body||{};
  const key=merchantEncryptionKey();
  if(!webhookReady()||!key)return res.status(503).json({error:"Sandbox notifications are disabled"});
  if(!isOnlineProvider(provider)||!isHospitalCode(hospitalCode)||sandboxOnly!==true||
     (provider!=="MONNIFY"&&!validateWebhookSecret(provider,signingSecret))||
     (provider==="MONNIFY"&&signingSecret!==undefined&&signingSecret!==""))
    return res.status(400).json({error:"Provide the test signing secret (or Monnify's existing connection) and confirmation"});
  const hospital=currentHospital()!,actor=req.user!.id;
  try{
    if(!await reauthenticate(req,res))return;
    const h=await hospitalByCode(hospitalCode);
    if(h?.id!==hospital)return res.status(403).json({error:"Hospital code does not match this session"});
    const encrypted=provider==="MONNIFY"?null:encryptMerchantSecret(key,hospital,provider,signingSecret,"webhook");
    const n=await prisma.$transaction(async tx=>{
      const count=await tx.$executeRaw`UPDATE cloud_core.horama_merchant_connections
        SET webhook_endpoint_id=gen_random_uuid(),webhook_hospital_code=${hospitalCode},webhook_encrypted_secret=${encrypted},
            webhook_configured_at=clock_timestamp(),updated_by=${actor}
        WHERE hospital_id=${hospital}::uuid AND provider=${provider}`;
      if(count===1)await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
        VALUES(${hospital}::uuid,${provider},'WEBHOOK_CONFIGURED',${actor})`;
      return count;
    });
    if(n!==1)return res.status(409).json({error:"Verify the provider connection first"});
    return res.json({configured:true,environment:"SANDBOX"});
  }catch{return res.status(503).json({error:"Unable to configure sandbox notifications"});}
});
router.post("/sandbox/webhooks/:provider/revoke",async(req:AuthRequest,res)=>{
  const provider=req.params.provider;
  if(!isOnlineProvider(provider))return res.status(404).json({error:"Unknown provider"});
  try{
    if(!await reauthenticate(req,res))return;
    const hospital=currentHospital()!,actor=req.user!.id;
    await prisma.$transaction(async tx=>{
      const count=await tx.$executeRaw`UPDATE cloud_core.horama_merchant_connections SET webhook_endpoint_id=NULL,webhook_hospital_code=NULL,
        webhook_encrypted_secret=NULL,webhook_configured_at=NULL,updated_by=${actor}
        WHERE hospital_id=${hospital}::uuid AND provider=${provider} AND webhook_endpoint_id IS NOT NULL`;
      if(count===1)await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
        VALUES(${hospital}::uuid,${provider},'WEBHOOK_REVOKED',${actor})`;
    });
    return res.json({revoked:true});
  }catch{return res.status(503).json({error:"Unable to revoke sandbox notifications"});}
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
        verified_at=clock_timestamp(),connection_version=gen_random_uuid(),updated_by=EXCLUDED.updated_by,
        webhook_endpoint_id=NULL,webhook_hospital_code=NULL,webhook_encrypted_secret=NULL,webhook_configured_at=NULL`;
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

