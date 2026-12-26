import {Router} from "express";
import {UserRole} from "@emr/shared";
import type {Prisma} from "@prisma/client";
import prisma from "../lib/prisma";
import {currentHospital} from "../lib/tenant";
import {authorize,type AuthRequest} from "../middleware/authMiddleware";
import {pilotScope} from "../services/cloudPilotScope";
import {compareSettlement} from "../services/cloudSettlement";
import {isUuid} from "../services/cloudMerchantCheckout";
import {CollectionError} from "../services/cloudCollection";

const router=Router();
router.use(authorize(UserRole.ACCOUNTANT));
async function guard(tx:Prisma.TransactionClient,actor:string){
  if(!await pilotScope(tx))throw new CollectionError(403,"Isolated pilot required");
  const [staff]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_emr.users
    WHERE id=${actor} AND "isActive" AND role='ACCOUNTANT' FOR SHARE`;
  if(!staff)throw new CollectionError(403,"Active accountant required");
}
function amount(value:unknown,signed=false){
  if(!Number.isSafeInteger(value)||Math.abs(Number(value))>1000000||(!signed&&Number(value)<0))
    throw new CollectionError(400,"Enter valid amounts in kobo");
  return Number(value);
}
router.get("/",async(req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  try{
    const rows=await prisma.$transaction(async tx=>{
      await guard(tx,req.user!.id);
      return tx.$queryRaw`SELECT (SELECT jsonb_build_object('id',s.settlement_id,'fee',s.fee_kobo,'net',s.net_kobo)
        FROM cloud_core.provider_statements s WHERE s.intent_id=o.intent_id) AS statement,o.intent_id AS id,i.provider,i.reference,i.status,i.amount_kobo AS gross,
        i.created_at AS created,b."invoiceNo" AS invoice,r.transaction_id AS transaction,
        p."receiptNo" AS receipt,COALESCE((SELECT jsonb_agg(jsonb_build_object('refund',q.refund_id,'amount',q.amount_kobo,
          'approved',d.approved,'credit',d.credit_receipt) ORDER BY q.created_at DESC)
          FROM cloud_core.return_requests q LEFT JOIN cloud_core.return_decisions d ON d.request_id=q.id
          WHERE q.intent_id=o.intent_id),'[]'::jsonb) AS returns,p.payment_source AS source,p.link_created_by AS creator,
        CASE WHEN EXISTS(SELECT FROM cloud_core.late_payment_links l WHERE l.intent_id=o.intent_id)
          THEN 'MANUAL_POST' ELSE o.resolution END AS resolution,o.hold_reason AS reason,o.review_required AS held,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('revision',f.revision,'kind',f.kind,
          'returned',f.returned_kobo,'at',f.recorded_at,'details',f.details) ORDER BY f.revision DESC)
          FROM cloud_core.horama_pilot_finance f WHERE f.hospital_id=o.hospital_id AND f.intent_id=o.intent_id),'[]'::jsonb) AS history
        FROM cloud_core.horama_pilot_orders o
        JOIN cloud_core.horama_merchant_sandbox_intents i ON i.hospital_id=o.hospital_id AND i.id=o.intent_id
        JOIN cloud_emr.invoices b ON b.hospital_id=o.hospital_id AND b.id=o.invoice_id
        LEFT JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.hospital_id=o.hospital_id AND r.intent_id=o.intent_id
        LEFT JOIN cloud_emr.payments p ON p.hospital_id=o.hospital_id AND p.id=o.payment_id
        WHERE o.hospital_id=${currentHospital()}::uuid ORDER BY i.created_at DESC LIMIT 100`;
    });
    return res.json({rows});
  }catch(e){return res.status(e instanceof CollectionError?e.status:503).json({error:"Pilot finance unavailable"});}
});

router.post("/:id/statement",async(req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  const id=req.params.id;
  if(!isUuid(id)||req.body?.sandboxOnly!==true||typeof req.body.settlementId!=="string")return res.sendStatus(400);
  try{
    const {checkSettlement}=await import("../services/cloudMerchantReturns");
    return res.json(await checkSettlement(id,req.user!.id,req.body.settlementId,guard));
  }catch{return res.status(409).json({error:"Paystack statement not confirmed. Review the provider report."});}
});

router.post("/:id/returns",async(req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  const actor=req.user!.id,id=req.params.id;
  if(!isUuid(id)||req.body?.sandboxOnly!==true)return res.sendStatus(400);
  try{
    const {requestReturn}=await import("../services/cloudMerchantReturns");
    return res.json(await prisma.$transaction(async tx=>{
      await guard(tx,actor);
      return requestReturn(tx,id,actor,req.body.kind,req.body.refundId,req.body.amount);
    }));
  }catch{return res.status(409).json({error:"Check the Paystack test receipt, refund ID and amount."});}
});

router.post("/:id",async(req:AuthRequest,res)=>{
  res.set("Cache-Control","no-store");
  const id=req.params.id,actor=req.user!.id,hospitalId=currentHospital()!;
  const body=req.body||{};
  if(!isUuid(id)||body.sandboxOnly!==true)return res.sendStatus(400);
  try{
    const result=await prisma.$transaction(async tx=>{
      await guard(tx,actor);
      type Receipt={provider:string;version:string;tid:string;gross:number};
      const [book]=await tx.$queryRaw<Receipt[]>`SELECT i.provider,i.connection_version::text AS version,
        r.transaction_id AS tid,r.amount_kobo AS gross FROM cloud_core.horama_pilot_orders o
        JOIN cloud_core.horama_merchant_sandbox_intents i ON i.id=o.intent_id AND i.hospital_id=o.hospital_id
        JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.intent_id=o.intent_id AND r.hospital_id=o.hospital_id
        JOIN cloud_emr.payments p ON p.id=o.payment_id AND p.hospital_id=o.hospital_id AND p."invoiceId"=o.invoice_id
        WHERE o.hospital_id=${hospitalId}::uuid AND o.intent_id=${id}::uuid AND NOT o.review_required
          AND i.status='VERIFIED' AND p.amount*100=r.amount_kobo AND p.method='PAYMENT_LINK' FOR UPDATE OF o`;
      if(!book)throw new CollectionError(409,"A posted test receipt is required");
      const [last]=await tx.$queryRaw<{revision:number;returned_kobo:number}[]>`SELECT revision,returned_kobo
        FROM cloud_core.horama_pilot_finance WHERE intent_id=${id}::uuid ORDER BY revision DESC LIMIT 1`;
      if(body.revision!==(last?.revision??0))throw new CollectionError(409,"History changed. Refresh before retrying.");
      let returned=last?.returned_kobo??0,kind:string,details;
      if(body.kind==="STATEMENT"){
        const identity={hospitalId,provider:book.provider,accountVersion:book.version,currency:"NGN"};
        const {transactionId}=body;
        if(typeof transactionId!=="string"||!/^\d{1,30}$/.test(transactionId))throw new CollectionError(400,"Enter a numeric test transaction ID");
        details={transactionId,grossKobo:amount(body.gross),feeKobo:amount(body.fee),netKobo:amount(body.net,true),
          refundKobo:amount(body.returned),expectedFeeKobo:amount(body.expectedFee)};
        kind=compareSettlement({...identity,transactionId:book.tid,amountKobo:book.gross,expectedFeeKobo:details.expectedFeeKobo,
          returnedKobo:returned},[{...identity,...details}]);
      }else if(body.kind==="REFUND"||body.kind==="REVERSAL"){
        kind=body.kind;
        const value=amount(body.amount);
        if(!value||returned+value>book.gross||(kind==="REVERSAL"&&value!==book.gross))
          throw new CollectionError(409,"Return exceeds the remainder or reversal is not for the full original amount");
        if(!["DUPLICATE","CANCELLED","ERROR"].includes(body.reason))throw new CollectionError(400,"Select a reason");
        details={amount:value,reason:body.reason};
        returned+=value;
      }else throw new CollectionError(400,"Unknown action");
      await tx.$executeRaw`INSERT INTO cloud_core.horama_pilot_finance(intent_id,revision,actor_id,kind,returned_kobo,details)
        VALUES(${id}::uuid,${body.revision+1},${actor},${kind},${returned},${JSON.stringify(details)}::jsonb)`;
      return {kind,returned};
    });
    return res.json(result);
  }catch(e){
    if(e instanceof CollectionError)return res.status(e.status).json({error:e.message});
    return res.status(503).json({error:"Refresh test history before retrying"});
  }
});
export default router;
