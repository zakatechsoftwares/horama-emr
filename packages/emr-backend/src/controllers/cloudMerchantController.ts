import { Router, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";
import { cloudMode, currentHospital } from "../lib/tenant";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { loginPausedFor, loginFailed, loginSucceeded } from "../lib/loginThrottle";
import { decryptMerchantSecret, encryptMerchantSecret, isMerchantProvider, merchantEncryptionKey, MerchantConnectionError, proveSandboxConnection, providers, serializeMerchantCredential } from "../services/cloudMerchantCredentials";

import { initializeSandboxCheckout, verifySandboxCheckout, isOnlineProvider, isPaymentPurpose, isUuid, sandboxAmount, sandboxCheckoutConfig, type OnlineProvider, type PaymentPurpose } from "../services/cloudMerchantCheckout";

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
    return res.json({sandboxEnabled:ready(),checkoutEnabled:checkoutReady(),liveEnabled:false,providers:providers.map(provider=>({
      provider,verifiedAt:rows.find(r=>r.provider===provider)?.verified_at ?? null
    }))});
  } catch { return res.status(503).json({error:"Payment setup is not available yet"}); }
});
// Extra opt-in: the connection-only flag is insufficient to allow hosted test checkout.
const checkoutReady = () => ready() && process.env.CLOUD_MERCHANT_TEST_CHECKOUT === "on" && !!sandboxCheckoutConfig();
type IntentRow = {id:string; request_id:string; provider:OnlineProvider; purpose:PaymentPurpose;
  reference:string; amount_kobo:number; status:string; checkout_url:string|null;
  initialized_transaction_id:string|null; connection_version:string; created_at:Date};
type ConnectionRow = {encrypted_credential:string; connection_version:string};
type PublicIntent = {id:string; provider:OnlineProvider; purpose:PaymentPurpose; reference:string;
  amount_kobo:number; status:string; checkout_url:string|null; created_at:Date; receipt_no:string|null; verified_at:Date|null;
  connection_current:boolean};

async function listIntents(id:string|null=null):Promise<PublicIntent[]> {
  const hospital=currentHospital()!;
  return prisma.$queryRaw<PublicIntent[]>`
    SELECT i.id::text,i.provider,i.purpose,i.reference,i.amount_kobo,i.status,
      CASE WHEN ${checkoutReady()} AND c.connection_version=i.connection_version AND i.status='PENDING' THEN i.checkout_url ELSE NULL END AS checkout_url,
      i.created_at,r.receipt_no,r.verified_at,(c.connection_version IS NOT NULL AND c.connection_version=i.connection_version) AS connection_current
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
  if(!isUuid(id)) return res.status(404).json({error:"Sandbox transaction not found"});
  const key=merchantEncryptionKey();
  if(!checkoutReady()||!key) return res.status(503).json({error:"Sandbox checkout is disabled"});
  const hospital=currentHospital()!,actor=req.user!.id;
  try{
    const claimed=await prisma.$transaction(async tx=>{
      const [intent]=await tx.$queryRaw<IntentRow[]>`SELECT * FROM cloud_core.horama_merchant_sandbox_intents
        WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid FOR UPDATE`;
      if(!intent) return {error:"Sandbox transaction not found",code:404} as const;
      if(intent.status==="VERIFIED") return {intent,connection:null} as const;
      const [connection]=await tx.$queryRaw<ConnectionRow[]>`SELECT encrypted_credential,connection_version FROM cloud_core.horama_merchant_connections
        WHERE hospital_id=${hospital}::uuid AND provider=${intent.provider} AND connection_version=${intent.connection_version}::uuid FOR SHARE`;
      if(!connection) return {error:"Connection replaced or disconnected. Test transaction requires review.",code:409} as const;
      // Durable per-intent polling limit; initialized requests get time to finish before polling.
      const n=await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET last_checked_at=clock_timestamp()
        WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid
        AND (status<>'INITIALIZING' OR created_at<clock_timestamp()-interval '60 seconds')
        AND (last_checked_at IS NULL OR last_checked_at<clock_timestamp()-interval '60 seconds')`;
      if(!n) return {error:"Please wait 60 seconds before checking again.",code:429} as const;
      return {intent,connection} as const;
    });
    if("error" in claimed) return res.status(claimed.code ?? 503).json({error:claimed.error});
    const {intent,connection}=claimed;
    if(!connection) return replyIntent(res,id);
    const plaintext=decryptMerchantSecret(key,hospital,intent.provider,connection.encrypted_credential);
    const verification=await verifySandboxCheckout(intent.provider,plaintext,{reference:intent.reference,amountKobo:intent.amount_kobo},intent.initialized_transaction_id);
    await prisma.$transaction(async tx=>{
      const [current]=await tx.$queryRaw<IntentRow[]>`SELECT * FROM cloud_core.horama_merchant_sandbox_intents
        WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid FOR UPDATE`;
      if(!current||current.status==="VERIFIED") return;
      // Disconnect/rotation cannot race receipt creation; hold a lock on the exact connection generation.
      const [stillConnected]=await tx.$queryRaw<{connection_version:string}[]>`SELECT connection_version FROM cloud_core.horama_merchant_connections
        WHERE hospital_id=${hospital}::uuid AND provider=${intent.provider} AND connection_version=${intent.connection_version}::uuid FOR SHARE`;
      if(!stillConnected) return;
      if(verification.state==="VERIFIED") {
        // Only one receipt per intent and per provider transaction, across all three fictional purposes.
        const inserted=await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_sandbox_receipts
          (hospital_id,intent_id,provider,transaction_id,amount_kobo,verified_by)
          SELECT hospital_id,id,provider,${verification.transactionId},amount_kobo,${actor}
          FROM cloud_core.horama_merchant_sandbox_intents WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid
          ON CONFLICT DO NOTHING`;
        await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET status=${inserted===1?"VERIFIED":"REVIEW"},checkout_url=NULL
          WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid`;
      }else{
        await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET status=${verification.state}
          WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid`;
      }
    });
    return replyIntent(res,id);
  }catch{return res.status(503).json({error:"Provider result unavailable. No new receipt was confirmed. Check again later."});}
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
        verified_at=clock_timestamp(),connection_version=gen_random_uuid(),updated_by=EXCLUDED.updated_by`;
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

