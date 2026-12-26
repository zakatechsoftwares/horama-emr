import { Router } from "express";
import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";
import { cloudMode,currentHospital } from "../lib/tenant";
import { authorize,AuthRequest } from "../middleware/authMiddleware";
import { cloudEmailConfigured, sendCloudEmail } from "../services/cloudEmail";
import { exactAmount,normalizeExternalEntries,externalPayloadHash,eligibleExternalStatus,EXTERNAL_PAYMENT_OTP_ATTEMPTS,type ExternalEntry } from "../services/cloudExternalPayment";

const router=Router();
router.use((_req,res,next)=>{res.set("Cache-Control","no-store");next();});
router.use((_req,res,next)=>{if(!cloudMode||!currentHospital()) return res.status(404).json({error:"Cloud external payment recording unavailable"});next();});
router.use(authorize(UserRole.PROPRIETOR));
class Conflict extends Error {}
type Tx=Prisma.TransactionClient;

async function proprietor(tx:Tx,actor:string) {
  const [staff]=await tx.$queryRaw<{email:string;role:string;isActive:boolean}[]>`
    SELECT email,role::text,"isActive" FROM cloud_emr.users WHERE id=${actor} FOR SHARE`;
  return staff?.isActive&&staff.role==="PROPRIETOR"?staff:null;
}
async function lockActor(tx:Tx,hospital:string,actor:string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"external-payment:"+hospital+":"+actor},0))`;
}
async function checkEntries(tx:Tx,entries:ExternalEntry[]) {
  for(const e of entries) {
    const item=e.kind==="EXPENSE"
      ?await tx.expense.findUnique({where:{id:e.id},select:{amount:true,status:true}})
      :await tx.payroll.findUnique({where:{id:e.id},select:{netPay:true,status:true}});
    const amount=item?exactAmount(("amount" in item?item.amount:item.netPay).toString()):null;
    if(!item||!eligibleExternalStatus(item.status)||amount!==e.amount) throw new Conflict("One or more records are not pending at the stated amount. Refresh and review them.");
    const [existing]=await tx.$queryRaw<{id:string}[]>`SELECT id::text FROM cloud_core.horama_external_payments WHERE reference=${e.reference}`;
    if(existing) throw new Conflict("An external payment reference has already been recorded.");
  }
}

router.post("/challenge",async(req:AuthRequest,res)=>{
  const entries=normalizeExternalEntries(req.body?.entries);
  if(!entries||req.body?.paidOutsideEmr!==true) return res.status(400).json({error:"Select 1–50 already-paid records and provide a distinct external reference, positive amount and method for each."});
  // Cloud email goes through Resend only; the Enterprise Gmail helper logs codes in mock mode and is never used here.
  if(!cloudEmailConfigured())
    return res.status(503).json({error:"Secure email delivery is unavailable. No payment was recorded."});
  const hospital=currentHospital()!,actor=req.user!.id,otp=String(randomInt(100000,1000000)),hash=await bcrypt.hash(otp,10);
  try {
    const result=await prisma.$transaction(async tx=>{
      await lockActor(tx,hospital,actor);
      const staff=await proprietor(tx,actor);
      if(!staff?.email) return {status:403,error:"Active proprietor with email required"} as const;
      const [quota]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM cloud_core.horama_external_payment_challenges WHERE actor_id=${actor} AND created_at>clock_timestamp()-interval '15 minutes'`;
      if(quota.n>=3) return {status:429,error:"Too many confirmation requests. Try again in 15 minutes."} as const;
      await checkEntries(tx,entries);
      // Invalidate earlier challenges, including ones whose message arrived late.
      await tx.$executeRaw`UPDATE cloud_core.horama_external_payment_challenges SET used_at=clock_timestamp() WHERE actor_id=${actor} AND used_at IS NULL`;
      const [challenge]=await tx.$queryRaw<{id:string}[]>`INSERT INTO cloud_core.horama_external_payment_challenges(actor_id,payload_hash,otp_hash)
        VALUES(${actor},${externalPayloadHash(hospital,actor,entries)},${hash}) RETURNING id::text`;
      return {id:challenge.id,email:staff.email} as const;
    },{timeout:20000});
    if(!("id" in result) || !result.id) return res.status(result.status ?? 503).json({error:result.error});
    const total=entries.reduce((sum,e)=>sum+BigInt(e.amount.replace(".","")),0n);
    try {
      const receipt=await sendCloudEmail(result.email!,"Confirm external payment recording",
        `Your code: ${otp}\nExpires in five minutes. Record ${entries.length} already-paid ${entries[0].kind.toLowerCase()} item(s), total NGN ${total/100n}.${String(total%100n).padStart(2,"0")}.\nThis does NOT send money. Enter the code only if you independently verified those payments. Do not share it.`,
        "external-payment:"+result.id);
      if(!receipt.messageId) throw new Error("delivery not confirmed");
    } catch {
      await prisma.$executeRaw`UPDATE cloud_core.horama_external_payment_challenges SET used_at=clock_timestamp() WHERE id=${result.id}::uuid AND actor_id=${actor}`;
      return res.status(503).json({error:"Email delivery failed. No payment was recorded."});
    }
    return res.json({challengeId:result.id,expiresInSeconds:300});
  } catch(error) {
    return res.status(error instanceof Conflict?409:503).json({error:error instanceof Conflict?error.message:"Could not prepare confirmation. No payment was recorded."});
  }
});

router.post("/confirm",async(req:AuthRequest,res)=>{
  const entries=normalizeExternalEntries(req.body?.entries),id=req.body?.challengeId,otp=req.body?.otp;
  if(!entries||req.body?.paidOutsideEmr!==true||typeof id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))||typeof otp!=="string"||!/^\d{6}$/.test(otp))
    return res.status(400).json({error:"A valid confirmation and unchanged payment details are required."});
  const hospital=currentHospital()!,actor=req.user!.id;
  try {
    const result=await prisma.$transaction(async tx=>{
      await lockActor(tx,hospital,actor);
      if(!await proprietor(tx,actor)) return {status:403,error:"Active proprietor required"} as const;
      const [challenge]=await tx.$queryRaw<{payload_hash:string;otp_hash:string;attempts:number;valid:boolean}[]>`
        SELECT payload_hash,otp_hash,attempts,(used_at IS NULL AND expires_at>clock_timestamp()) AS valid
        FROM cloud_core.horama_external_payment_challenges WHERE id=${id}::uuid AND actor_id=${actor} FOR UPDATE`;
      if(!challenge?.valid||challenge.attempts>=EXTERNAL_PAYMENT_OTP_ATTEMPTS||challenge.payload_hash!==externalPayloadHash(hospital,actor,entries))
        return {status:409,error:"Confirmation expired, used, locked or payment details changed. Request a new code."} as const;
      if(!await bcrypt.compare(otp,challenge.otp_hash)) {
        await tx.$executeRaw`UPDATE cloud_core.horama_external_payment_challenges SET attempts=attempts+1 WHERE id=${id}::uuid`;
        return {status:401,error:"Incorrect confirmation code."} as const;
      }
      await checkEntries(tx,entries);
      for(const e of entries) {
        const result=e.kind==="EXPENSE"
          ?await tx.expense.updateMany({where:{id:e.id,amount:e.amount,status:{in:["DRAFT","APPROVED"]}},data:{status:"PAID",approvedById:actor}})
          :await tx.payroll.updateMany({where:{id:e.id,netPay:e.amount,status:{in:["DRAFT","APPROVED"]}},data:{status:"PAID",approvedById:actor}});
        if(result.count!==1) throw new Conflict("A record changed. Refresh and review the payment details.");
        await tx.$executeRaw`INSERT INTO cloud_core.horama_external_payments(actor_id,expense_id,payroll_id,amount,method,reference)
          VALUES(${actor},${e.kind==="EXPENSE"?e.id:null},${e.kind==="PAYROLL"?e.id:null},${e.amount}::numeric,${e.method},${e.reference})`;
      }
      const consumed=await tx.$executeRaw`UPDATE cloud_core.horama_external_payment_challenges SET used_at=clock_timestamp() WHERE id=${id}::uuid AND used_at IS NULL AND expires_at>clock_timestamp()`;
      if(consumed!==1) throw new Conflict("Confirmation expired. Request a new code.");
      return {count:entries.length} as const;
    },{timeout:30000});
    if(!("count" in result) || result.count===undefined) return res.status(result.status ?? 503).json({error:result.error});
    return res.json({success:true,count:result.count,transferInitiated:false});
  } catch(error) {
    // A failed unique constraint/concurrent change rolls back all rows, never partial payouts.
    return res.status(error instanceof Conflict?409:503).json({error:error instanceof Conflict?error.message:"Recording could not be confirmed. Refresh the records before retrying."});
  }
});
export default router;
