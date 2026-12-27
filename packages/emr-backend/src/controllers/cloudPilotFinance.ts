import {Router} from "express";
import {UserRole} from "@emr/shared";
import type {Prisma} from "@prisma/client";
import prisma from "../lib/prisma";
import {currentHospital} from "../lib/tenant";
import {authorize,type AuthRequest} from "../middleware/authMiddleware";
import {pilotScope} from "../services/cloudPilotScope";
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
          THEN 'MANUAL_POST' ELSE o.resolution END AS resolution,o.hold_reason AS reason,o.review_required AS held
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

// Retired simulation endpoint. A stale tab must never record an unverified entry.
router.post("/:id",(_req,res)=>{
  res.status(410).json({error:"Manual finance entries retired. Refresh to use provider verification."});
});
export default router;
