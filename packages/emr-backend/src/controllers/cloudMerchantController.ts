import {automaticPilot,isolatedPilot,paystackReconciliationHere,pilotScope} from "../services/cloudPilotScope";
import { consumeMerchantCode,consumeEmailCode,enrollmentState,activeBinding,issueEmailCode,issueFirstFactor,EMAIL_OPERATIONS,type EmailOperation } from "../services/cloudMerchantMfa";
import { cloudEmailConfigured, sendCloudEmail } from "../services/cloudEmail";
import { Router, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";
import { cloudMode, currentHospital, hospitalByCode, isHospitalCode } from "../lib/tenant";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import type { Prisma } from "@prisma/client";
import { decryptMerchantSecret, encryptMerchantSecret, isMerchantProvider, paystackKeyShape, collectionPolicy, permitsMerchantUse, merchantEncryptionKey, MerchantConnectionError, proveSandboxConnection, providers, serializeMerchantCredential } from "../services/cloudMerchantCredentials";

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
// On shared staging, payment setup exists only for hospitals Zakatech has switched on.
router.use(async(_req,res,next)=>{
  try{const [db]=await prisma.$queryRaw<{name:string}[]>`SELECT current_database()::text AS name`;
    if(db.name!=="zakatech_cloud_staging"||await prisma.$transaction(tx=>paystackReconciliationHere(tx)))return next();}catch{}
  res.status(404).json({error:"Payment integrations are not switched on for this hospital"});
});

async function requireActiveMerchantAdmin(tx:Prisma.TransactionClient,id:string) {
  const [staff]=await tx.$queryRaw<{role:string;active:boolean;passwordHash:string}[]>`
    SELECT role::text,"isActive" AS active,"passwordHash" FROM cloud_emr.users WHERE id=${id} FOR SHARE`;
  if(!staff?.active||!["ADMIN","PROPRIETOR"].includes(staff.role))throw new Error("Merchant administrator access changed");
  return staff;
}
const EMAIL="email-code";
async function reauthenticate(req: AuthRequest, res: Response, activate=false, operation?: EmailOperation) {
  const hospitalId=currentHospital()!,id=req.user!.id;
  const reservation=await confirmPassword(req,res);
  if(!reservation)return false;
  const binding=await prisma.$transaction(async tx=>{
    const current=await requireActiveMerchantAdmin(tx,id);
    if(current.passwordHash!==reservation.staff.passwordHash||current.role!==reservation.staff.role)return false;
    if(await consumeMerchantCode(tx,hospitalId,id,req.body?.factor,activate))return activeBinding(tx,hospitalId,id);
    // An emailed code confirms changes too, but never switches on an authenticator.
    if(!activate&&operation){
      const [u]=await tx.$queryRaw<{email:string}[]>`SELECT email FROM cloud_emr.users WHERE id=${id}`;
      if(u?.email&&await consumeEmailCode(tx,hospitalId,id,req.body?.factor,{operation,passwordHash:current.passwordHash,email:u.email}))return EMAIL;
    }
  });
  if(!binding){
    res.status(403).json({error:"Enter a fresh code from your authenticator app or your email."});return false;
  }
  // Hold a fresh row lock at commit and invalidate confirmation after a reset or role change.
  return async (tx:Prisma.TransactionClient)=>{
    const current=await requireActiveMerchantAdmin(tx,id);
    if(current.passwordHash!==reservation.staff.passwordHash||current.role!==reservation.staff.role||
       (binding!==EMAIL&&await activeBinding(tx,hospitalId,id)!==binding))
      throw new Error("Administrator authorization changed");
  };
}

/** Password check with the shared 10-per-15-minutes quota. */
async function confirmPassword(req: AuthRequest, res: Response) {
  const hospitalId=currentHospital()!,id=req.user!.id,password=req.body?.password;
  if(typeof password!=="string"||password.length<1||password.length>128){
    res.status(400).json({error:"Enter your administrator password"});return false;
  }
  // Reserve an attempt before bcrypt or a provider request. A success does not reset the
  // quota; it also bounds provider proof/checkout requests made with a stolen session.
  const reservation=await prisma.$transaction(async tx=>{
    const staff=await requireActiveMerchantAdmin(tx,id);
    const n=await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_reconfirm_limits(hospital_id,actor_id)
      VALUES(${hospitalId}::uuid,${id}) ON CONFLICT(hospital_id,actor_id) DO UPDATE SET
       attempts=CASE WHEN horama_merchant_reconfirm_limits.window_start<=clock_timestamp()-interval '15 minutes'
                     THEN 1 ELSE horama_merchant_reconfirm_limits.attempts+1 END,
       window_start=CASE WHEN horama_merchant_reconfirm_limits.window_start<=clock_timestamp()-interval '15 minutes'
                         THEN clock_timestamp() ELSE horama_merchant_reconfirm_limits.window_start END
       WHERE horama_merchant_reconfirm_limits.attempts<10
          OR horama_merchant_reconfirm_limits.window_start<=clock_timestamp()-interval '15 minutes'`;
    return {staff,allowed:n===1};
  });
  if(!reservation.allowed){res.status(429).json({error:"Too many payment setup confirmations. Try again in 15 minutes."});return false;}
  if(!await bcrypt.compare(password,reservation.staff.passwordHash)){
    res.status(403).json({error:"Administrator password confirmation failed"});return false;
  }
  return reservation;
}

router.get("/returns",async(_req,res)=>{
  try{
    return res.json(await prisma.$transaction(async tx=>{
      if(!await pilotScope(tx))return [];
      return tx.$queryRaw`SELECT q.id,q.requester,q.kind,q.refund_id,q.amount_kobo,r.transaction_id,r.receipt_no,o.resolution
        FROM cloud_core.return_requests q JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.intent_id=q.intent_id
        JOIN cloud_core.horama_pilot_orders o ON o.intent_id=q.intent_id
        WHERE NOT EXISTS(SELECT FROM cloud_core.return_decisions d WHERE d.request_id=q.id)
        ORDER BY q.created_at LIMIT 100`;
    }));
  }catch{return res.sendStatus(503);}
});
router.post("/returns/:id",async(req:AuthRequest,res)=>{
  const id=req.params.id;
  if(!isUuid(id)||typeof req.body?.approve!=="boolean"||req.body?.sandboxOnly!==true)return res.sendStatus(400);
  try{
    const confirm=await reauthenticate(req,res,false,"returns");
    if(!confirm)return;
    const {decideReturn}=await import("../services/cloudMerchantReturns");
    return res.json(await decideReturn(id,req.user!.id,req.body.approve,confirm));
  }catch{return res.status(409).json({error:"Return could not be confirmed. Refresh and verify the provider record."});}
});

router.get("/enrollment",async(req:AuthRequest,res)=>{
  try{
    const state=await prisma.$transaction(tx=>enrollmentState(tx,currentHospital()!,req.user!.id));
    return res.json({state});
  }catch{return res.sendStatus(503);}
});
// Fictional test patients (review C1): only their bills, created after the mark, can be paid with Paystack TEST.
router.get("/test-patients",async(_req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  try{
    const rows=await prisma.$transaction(async tx=>{
      if(!await isolatedPilot(tx))return null;
      return tx.$queryRaw<{hospitalNumber:string;name:string;marked_at:Date}[]>`SELECT p."hospitalNumber",p."firstName"||' '||p."lastName" AS name,m.marked_at
        FROM cloud_core.horama_paystack_test_patients m JOIN cloud_emr.patients p ON p.hospital_id=m.hospital_id AND p.id=m.patient_id
        ORDER BY m.marked_at DESC LIMIT 50`;
    });
    if(!rows)return res.sendStatus(404);
    return res.json(rows);
  }catch{return res.status(503).json({error:"Unable to load test patients"});}
});
router.post("/test-patients",async(req:AuthRequest,res)=>{
  const number=req.body?.hospitalNumber;
  if(typeof number!=="string"||!/^[A-Za-z0-9/_-]{1,40}$/.test(number.trim()))return res.status(400).json({error:"Enter the patient's hospital number."});
  if(req.body?.fictional!==true)return res.status(400).json({error:"Confirm the patient is fictional."});
  try{
    const result=await prisma.$transaction(async tx=>{
      if(!await isolatedPilot(tx))return "OFF" as const;
      await requireActiveMerchantAdmin(tx,req.user!.id);
      const patient=await tx.patient.findFirst({where:{hospitalNumber:number.trim()},select:{id:true}});
      if(!patient)return "MISSING" as const;
      await tx.$executeRaw`INSERT INTO cloud_core.horama_paystack_test_patients(patient_id,marked_by) VALUES(${patient.id},${req.user!.id}) ON CONFLICT DO NOTHING`;
      return "OK" as const;
    });
    if(result==="OFF")return res.sendStatus(404);
    if(result==="MISSING")return res.status(404).json({error:"No patient with that hospital number."});
    return res.json({marked:true,note:"Bills created from now on for this patient can be paid with Paystack TEST."});
  }catch{return res.status(503).json({error:"Unable to mark the patient. Try again."});}
});
// Email the administrator a one-time code, as an alternative to the authenticator app.
router.post("/email-code",async(req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  try{
    if(!cloudEmailConfigured())return res.status(503).json({error:"Email is not set up for this service. Use your authenticator app."});
    // TEST only (review C5): production payment changes need an enrolled authenticator.
    if(!await prisma.$transaction(tx=>isolatedPilot(tx)))return res.status(403).json({error:"Use your authenticator app for this hospital."});
    const operation=req.body?.operation as EmailOperation;
    if(!EMAIL_OPERATIONS.includes(operation))return res.status(400).json({error:"Refresh the page and try again."});
    const reservation=await confirmPassword(req,res);
    if(!reservation)return;
    const issued=await prisma.$transaction(async tx=>{
      const current=await requireActiveMerchantAdmin(tx,req.user!.id);
      if(current.passwordHash!==reservation.staff.passwordHash)return null;
      const [u]=await tx.$queryRaw<{email:string}[]>`SELECT email FROM cloud_emr.users WHERE id=${req.user!.id}`;
      const code=u?.email?await issueEmailCode(tx,currentHospital()!,req.user!.id,{operation,passwordHash:current.passwordHash,email:u.email}):null;
      return code&&{code,email:u.email};
    });
    if(!issued)return res.status(429).json({error:"A code was sent less than a minute ago. Check your email, or wait a minute."});
    await sendCloudEmail(issued.email,"Your Zakatech EMR payment settings code",
      `Your code is ${issued.code}\n\nUse it within 10 minutes to confirm one change to your hospital's payment settings (${operation}). It works once.\n\nIf you did not ask for this, change your Zakatech EMR password now and tell Zakatech.`,
      "merchant-email-code:"+currentHospital()+":"+req.user!.id+":"+Date.now());
    const [name,domain]=issued.email.split("@");
    return res.json({sentTo:name.slice(0,1)+"***@"+domain,minutes:10});
  }catch{return res.status(503).json({error:"Could not send the code. Try again, or use your authenticator app."});}
});
// First-time authenticator set-up on staging and CI. Replacing or removing one stays with the owner.
router.post("/enrollment/start",async(req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  try{
    const reservation=await confirmPassword(req,res);
    if(!reservation)return;
    const issued=await prisma.$transaction(async tx=>{
      const current=await requireActiveMerchantAdmin(tx,req.user!.id);
      if(current.passwordHash!==reservation.staff.passwordHash)return null;
      return issueFirstFactor(tx,currentHospital()!,req.user!.id,req.user!.email||req.user!.id);
    });
    if(!issued)return res.status(409).json({error:"An authenticator already exists. Ask Zakatech to replace it."});
    return res.json(issued);
  }catch{return res.status(503).json({error:"Authenticator set-up unavailable. Refresh before retrying."});}
});
router.post("/enrollment",async(req:AuthRequest,res)=>{
  try{
    if(!await reauthenticate(req,res,true))return;
    return res.json({state:"ACTIVE"});
  }catch{return res.status(503).json({error:"Refresh enrollment before retrying"});}
});

router.get("/", async (_req, res) => {
  try {
    const rows = await prisma.$queryRaw<{provider:string; verified_at:Date}[]>`
      SELECT provider,verified_at FROM cloud_core.horama_merchant_connections
      WHERE hospital_id=${currentHospital()!}::uuid`;
    return res.json({sandboxEnabled:ready(),checkoutEnabled:checkoutReady(),webhookEnabled:webhookReady(),liveEnabled:false,providers:providers.map(provider=>({
      provider,policy:collectionPolicy[provider],verifiedAt:rows.find(r=>r.provider===provider)?.verified_at ?? null
    }))});
  } catch { return res.status(503).json({error:"Payment setup is not available yet"}); }
});
type PublicIntent = {id:string; provider:OnlineProvider; purpose:PaymentPurpose; reference:string;
  amount_kobo:number; status:string; checkout_url:string|null; created_at:Date; receipt_no:string|null; verified_at:Date|null; verification_source:string|null;
  resolution?:string;canResolve?:boolean;holdReason?:string;recoverable?:boolean;attempts?:number;posting?:string;events:string[];connection_current:boolean};

async function listIntents(id:string|null=null):Promise<PublicIntent[]> {
  const hospital=currentHospital()!;
  const history=await prisma.$queryRaw<PublicIntent[]>`
    SELECT i.id::text,i.provider,i.purpose,i.reference,i.amount_kobo,i.status,
      CASE WHEN ${checkoutReady()} AND c.connection_version=i.connection_version AND i.status='PENDING' THEN i.checkout_url ELSE NULL END AS checkout_url,
      ARRAY(SELECT e.kind FROM cloud_core.horama_sandbox_events e
        WHERE e.hospital_id=i.hospital_id AND e.intent_id=i.id ORDER BY e.recorded_at) AS events,
      i.created_at,r.receipt_no,r.verified_at,r.verification_source,(c.connection_version IS NOT NULL AND c.connection_version=i.connection_version) AS connection_current
    FROM cloud_core.horama_merchant_sandbox_intents i
    LEFT JOIN cloud_core.horama_merchant_connections c ON c.hospital_id=i.hospital_id AND c.provider=i.provider
    LEFT JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.hospital_id=i.hospital_id AND r.intent_id=i.id
    WHERE i.hospital_id=${hospital}::uuid AND (${id}::uuid IS NULL OR i.id=${id}::uuid)
    ORDER BY i.created_at DESC LIMIT 100`;
  if(!history.length)return history;
  return prisma.$transaction(async tx=>{
    // Bindings survive posting pauses. Never expose a cashier URL or offer manual
    // verification just because this replica has posting disabled.
    const [schema]=await tx.$queryRaw<{installed:boolean}[]>`
      SELECT to_regclass('cloud_core.horama_pilot_orders') IS NOT NULL AS installed`;
    if(!schema.installed)return history;
    const recoveryEnabled=await pilotScope(tx);
    const orders=await tx.$queryRaw<{id:string;linked:boolean;credited:boolean;payment_id:string|null;resolution:string;hold_reason:string;review_required:boolean;cleared:boolean;attempts:number;bound:boolean}[]>`
      SELECT EXISTS(SELECT FROM cloud_core.late_payment_links l WHERE l.intent_id=o.intent_id) AS linked,
       EXISTS(SELECT FROM cloud_core.return_requests q JOIN cloud_core.return_decisions d ON d.request_id=q.id
         WHERE q.intent_id=o.intent_id AND d.approved) AS credited,
       intent_id::text AS id,payment_id,resolution,hold_reason,review_required,cleared,expected_balance IS NOT NULL AS bound,
       (SELECT count(*)::int FROM cloud_core.horama_pilot_recovery a WHERE a.hospital_id=o.hospital_id AND a.intent_id=o.intent_id) AS attempts
       FROM cloud_core.horama_pilot_orders o
      WHERE hospital_id=${hospital}::uuid AND intent_id=ANY(${history.map(i=>i.id)}::uuid[])`;
    for(const intent of history){
      const order=orders.find(o=>o.id===intent.id);
      if(!order)continue;
      intent.checkout_url=null;
      intent.attempts=order.attempts;
      if(order.resolution){
        if(order.linked||order.credited){
          intent.resolution=order.linked?"MANUAL_POST":"REFUNDED";
          intent.posting="Late payment resolved · "+intent.resolution;
          continue;
        }
        intent.canResolve=recoveryEnabled&&order.resolution==="CANCELLED"&&intent.status==="VERIFIED";
        intent.resolution=order.resolution;
        intent.posting=order.resolution==="CANCELLED"&&intent.status==="VERIFIED"?"Late payment after cancellation — review required":"Closed · "+order.resolution;
        continue;
      }
      intent.canResolve=recoveryEnabled&&order.bound&&!order.payment_id&&(order.review_required||intent.status==="REVIEW"||
        (["INITIALIZING","PENDING"].includes(intent.status)&&Date.now()-intent.created_at.getTime()>900000));
      intent.holdReason=order.hold_reason;
      intent.recoverable=recoveryEnabled&&order.bound&&!order.review_required&&!order.cleared&&intent.connection_current&&
        intent.status==="VERIFIED"&&intent.verification_source==="WEBHOOK";
      intent.posting=order.payment_id?(order.cleared?"Posted to fictional bill":"Queue update pending"):
        order.review_required||["VERIFIED","REVIEW"].includes(intent.status)?"Not posted — review required":"Waiting for signed notification";
    }
    return history;
  });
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
  if(sandboxOnly!==true||!isOnlineProvider(provider)||!permitsMerchantUse(provider,req.body.environment??"SANDBOX")||!isPaymentPurpose(purpose)||!isUuid(requestId)||amountKobo===null)
    return res.status(400).json({error:"Choose a fictional invoice/deposit, an online sandbox provider and a test amount from ₦100 to ₦10,000"});
  const hospital=currentHospital()!,actor=req.user!.id;
  try {
    const confirmAccess=await reauthenticate(req,res,false,"intents");
    if(!confirmAccess)return;
    const reserved=await prisma.$transaction(async tx=>{
      await confirmAccess(tx);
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
      const initialized=await initializeSandboxCheckout(provider,plaintext,{reference:intent.reference,amountKobo},config,fetch,await prisma.$transaction(tx=>automaticPilot(tx)));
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
// These events simulate full-value movements. No provider or clinical writes.
router.post("/sandbox/intents/:id/simulate",async(req:AuthRequest,res)=>{
  const {kind,sandboxOnly}=req.body||{};
  const id=req.params.id;
  if(!isUuid(id)||sandboxOnly!==true||!["SETTLED","REFUNDED","REVERSED"].includes(kind))
    return res.status(400).json({error:"Invalid simulation"});
  if(!checkoutReady())return res.status(503).json({error:"Sandbox disabled"});
  try{
    if((await listIntents(id))[0]?.posting)
      return res.status(409).json({error:"Simulation is unavailable for a bound invoice"});
    const confirmAccess=await reauthenticate(req,res,false,"simulate");
    if(!confirmAccess)return;
    const actor=req.user!.id,hospital=currentHospital()!;
    const ok=await prisma.$transaction(async tx=>{
      await confirmAccess(tx);
      const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_core.horama_merchant_sandbox_intents
        WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid AND status='VERIFIED' FOR UPDATE`;
      if(!rows.length)return false;
      const events=await tx.$queryRaw<{kind:string}[]>`SELECT kind FROM cloud_core.horama_sandbox_events
        WHERE hospital_id=${hospital}::uuid AND intent_id=${id}::uuid`;
      if(events.some(e=>e.kind===kind))return true;
      if(events.some(e=>e.kind!=="SETTLED"))return false;
      await tx.$executeRaw`INSERT INTO cloud_core.horama_sandbox_events(intent_id,kind,actor_id)
        VALUES(${id}::uuid,${kind},${actor})`;
      return true;
    });
    if(!ok)return res.status(409).json({error:"Check the latest test receipt before simulating this action"});
    return replyIntent(res,id);
  }catch{return res.status(503).json({error:"Check test history before retrying"});}
});
router.post("/sandbox/intents/:id/resolve",async(req:AuthRequest,res)=>{
  const id=req.params.id;
  if(!isUuid(id)||req.body?.providerChecked!==true)return res.status(400).json({error:"Verify the provider outcome first"});
  try{
    const confirm=await reauthenticate(req,res,false,"resolve");
    if(!confirm)return;
    const {resolvePilotOrder}=await import("../services/cloudPilotResolution");
    const saved=await prisma.$transaction(async tx=>{
      await confirm(tx);
      return resolvePilotOrder(tx,id,req.user!.id,req.body.outcome,req.body.receipt);
    });
    if(!saved)return res.status(409).json({error:"Check the order state and supporting receipt before resolving"});
    return replyIntent(res,id);
  }catch{return res.status(503).json({error:"Refresh history before retrying resolution"});}
});
router.post("/sandbox/intents/:id/recover",async(req:AuthRequest,res)=>{
  const id=req.params.id;
  if(!isUuid(id)||!webhookReady())return res.sendStatus(404);
  try{
    const confirm=await reauthenticate(req,res,false,"recover");
    if(!confirm)return;
    const {recoverPilotPosting}=await import("../services/cloudInvoiceCollection");
    if(!await recoverPilotPosting(id,req.user!.id,confirm))
      return res.status(409).json({error:"Recovery unavailable. Refresh history and review the order. Wait one minute between attempts."});
    return replyIntent(res,id);
  }catch{return res.status(503).json({error:"Check posting history before retrying. Do not collect again."});}
});
router.post("/sandbox/intents/:id/check",async(req:AuthRequest,res)=>{
  const id=req.params.id;
  if(!isUuid(id))return res.status(404).json({error:"Sandbox transaction not found"});
  try{
    if((await listIntents(id))[0]?.posting)
      return res.status(409).json({error:"Cashier checkout requires signed provider notification"});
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
      url:r.provider!=="MONNIFY"&&webhookReady()&&origin?origin+"/api/cloud/merchant-webhooks/"+r.webhook_hospital_code+"/"+r.provider+"/"+r.webhook_endpoint_id:null}))});
  }catch{return res.status(503).json({error:"Webhook settings unavailable"});}
});
router.post("/sandbox/webhooks/:provider",async(req:AuthRequest,res)=>{
  const provider=req.params.provider;
  if(process.env.CLOUD_AUTO_PILOT==="on")return res.sendStatus(404);
  const {hospitalCode,sandboxOnly,signingSecret}=req.body||{};
  const key=merchantEncryptionKey();
  if(!webhookReady()||!key)return res.status(503).json({error:"Sandbox notifications are disabled"});
  // Monnify documents that its sandbox notifications do not carry monnify-signature.
  // Do not weaken signature verification or invite users to configure an unusable endpoint.
  if(provider==="MONNIFY")return res.status(409).json({error:"Monnify sandbox notifications are unsigned. Use Check payment for independent sandbox verification."});
  if(!isOnlineProvider(provider)||!isHospitalCode(hospitalCode)||sandboxOnly!==true||
     !validateWebhookSecret(provider,signingSecret))
    return res.status(400).json({error:"Provide the test signing secret (or Monnify's existing connection) and confirmation"});
  const hospital=currentHospital()!,actor=req.user!.id;
  try{
    const confirmAccess=await reauthenticate(req,res,false,"webhooks");
    if(!confirmAccess)return;
    const h=await hospitalByCode(hospitalCode);
    if(h?.id!==hospital)return res.status(403).json({error:"Hospital code does not match this session"});
    const encrypted=encryptMerchantSecret(key,hospital,provider,signingSecret,"webhook");
    const n=await prisma.$transaction(async tx=>{
      await confirmAccess(tx);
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
    const confirmAccess=await reauthenticate(req,res,false,"revoke");
    if(!confirmAccess)return;
    const hospital=currentHospital()!,actor=req.user!.id;
    await prisma.$transaction(async tx=>{
      await confirmAccess(tx);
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
  let codeUsed=false;
  try {
    const auto=await prisma.$transaction(tx=>automaticPilot(tx));
    // Check every local input before using up the administrator's one-time code (review C8).
    if (req.body?.sandboxOnly !== true||!permitsMerchantUse(provider,req.body.environment??"SANDBOX")) return res.status(400).json({error:"Tick the box to confirm test mode.",codeUsed:false});
    if(auto&&provider==="PAYSTACK")paystackKeyShape(req.body?.credential);
    const code=req.body?.hospitalCode;
    if(auto&&(!webhookReady()||provider!=="PAYSTACK"||!isHospitalCode(code)||(await hospitalByCode(code))?.id!==currentHospital()))
      return res.status(403).json({error:"Online payments are not ready for this hospital. Refresh the page.",codeUsed:false});
    const confirmAccess=await reauthenticate(req,res,false,"verify");
    if(!confirmAccess)return;
    codeUsed=true;
    const token=req.body?.credential;
    await proveSandboxConnection(provider,token,req.body?.reference,fetch,auto);
    const key=merchantEncryptionKey();
    if (!key) return res.status(503).json({error:"Credential storage is not available"});
    const hospitalId=currentHospital()!;
    const encrypted=encryptMerchantSecret(key,hospitalId,provider,serializeMerchantCredential(provider,token,req.body?.reference,auto));
    await prisma.$transaction(async(tx)=>{
      await confirmAccess(tx);
      await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connections(hospital_id,provider,encrypted_credential,updated_by)
        VALUES(${hospitalId}::uuid,${provider},${encrypted},${req.user!.id})
        ON CONFLICT(hospital_id,provider) DO UPDATE SET encrypted_credential=EXCLUDED.encrypted_credential,
        verified_at=clock_timestamp(),connection_version=gen_random_uuid(),updated_by=EXCLUDED.updated_by,
        webhook_endpoint_id=NULL,webhook_hospital_code=NULL,webhook_encrypted_secret=NULL,webhook_configured_at=NULL`;
      await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
        VALUES(${hospitalId}::uuid,${provider},'SANDBOX_VERIFIED',${req.user!.id})`;
      if(auto){
        const marker=encryptMerchantSecret(key,hospitalId,provider,"PAYSTACK_TEST_HMAC","webhook");
        const changed=await tx.$executeRaw`UPDATE cloud_core.horama_merchant_connections
          SET webhook_endpoint_id=gen_random_uuid(),webhook_hospital_code=${code},
              webhook_encrypted_secret=${marker},webhook_configured_at=clock_timestamp()
          WHERE hospital_id=${hospitalId}::uuid AND provider=${provider}`;
        if(changed!==1)throw new Error("Endpoint unavailable");
        await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
          VALUES(${hospitalId}::uuid,${provider},'WEBHOOK_CONFIGURED',${req.user!.id})`;
      }
    });
    return res.json({verified:true,environment:"SANDBOX",liveEnabled:false});
  } catch(e) {
    if (e instanceof MerchantConnectionError) return res.status(400).json({error:e.message,codeUsed});
    // Never echo request headers, credentials, provider response bodies or SQL bind values.
    return res.status(503).json({error:"Unable to complete sandbox connection",codeUsed});
  }
});
router.post("/:provider/disconnect",async(req:AuthRequest,res)=>{
  const provider=req.params.provider;
  if (!isMerchantProvider(provider)) return res.status(404).json({error:"Unknown payment provider"});
  try {
    const confirmAccess=await reauthenticate(req,res,false,"disconnect");
    if(!confirmAccess)return;
    const hospitalId=currentHospital()!;
    await prisma.$transaction(async(tx)=>{
      await confirmAccess(tx);
      const count=await tx.$executeRaw`DELETE FROM cloud_core.horama_merchant_connections WHERE hospital_id=${hospitalId}::uuid AND provider=${provider}`;
      if(count>0) await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_connection_events(hospital_id,provider,action,actor_id)
        VALUES(${hospitalId}::uuid,${provider},'DISCONNECTED',${req.user!.id})`;
    });
    return res.json({disconnected:true});
  } catch { return res.status(503).json({error:"Unable to disconnect. You may revoke access directly with your provider."}); }
});
export default router;

