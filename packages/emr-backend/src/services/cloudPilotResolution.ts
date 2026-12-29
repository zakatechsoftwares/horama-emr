import type {Prisma} from "@prisma/client";
import {pilotScope} from "./cloudPilotScope";

export async function resolvePilotOrder(tx:Prisma.TransactionClient,id:string,actor:string,outcome:string,receipt?:string){
  if(!await pilotScope(tx)||!["MANUAL_POST","REFUNDED","CANCELLED"].includes(outcome))return false;
  const [order]=await tx.$queryRaw<{resolution:string|null;invoice_id:string;amount_kobo:number;status:string}[]>`
    SELECT o.resolution,o.invoice_id,i.amount_kobo,i.status FROM cloud_core.horama_pilot_orders o
    JOIN cloud_core.horama_merchant_sandbox_intents i ON i.id=o.intent_id AND i.hospital_id=o.hospital_id
    WHERE o.intent_id=${id}::uuid AND o.payment_id IS NULL AND o.expected_balance IS NOT NULL
      AND ((o.resolution='CANCELLED' AND i.status='VERIFIED') OR
      (o.resolution IS NULL AND (o.review_required OR i.status='REVIEW' OR (i.status IN ('PENDING','INITIALIZING')
        AND i.created_at<clock_timestamp()-interval '15 minutes'))))
    FOR UPDATE OF o,i`;
  if(!order||(order.resolution&&outcome!=="MANUAL_POST")||((outcome==="CANCELLED")!==(order.status!=="VERIFIED")))return false;
  let manual:string|null=null;
  if(outcome==="MANUAL_POST"){
    if(typeof receipt!=="string"||!receipt.trim()||receipt.length>128)return false;
    const [payment]=await tx.$queryRaw<{id:string}[]>`SELECT p.id FROM cloud_emr.payments p
      JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.hospital_id=p.hospital_id AND r.intent_id=${id}::uuid
      WHERE p."invoiceId"=${order.invoice_id} AND p."receiptNo"=${receipt.trim()}
        AND p.amount*100=${order.amount_kobo} AND p.method IN ('POS','BANK_TRANSFER')
        AND upper(trim(p.reference))=upper(r.transaction_id) FOR UPDATE OF p`;
    if(!payment)return false;
    if(order.resolution==="CANCELLED"){
      return (await tx.$executeRaw`INSERT INTO cloud_core.late_payment_links(intent_id,payment_id,actor_id)
        SELECT ${id}::uuid,${payment.id},${actor}
        WHERE NOT EXISTS(SELECT FROM cloud_core.return_requests q LEFT JOIN cloud_core.return_decisions d ON d.request_id=q.id
          WHERE q.intent_id=${id}::uuid AND d.approved IS DISTINCT FROM false)
        AND NOT EXISTS(SELECT FROM cloud_core.horama_pilot_orders WHERE manual_payment=${payment.id})
        ON CONFLICT DO NOTHING`)===1;
    }
    if((await tx.$queryRaw<unknown[]>`SELECT FROM cloud_core.late_payment_links WHERE payment_id=${payment.id}`).length)return false;
    manual=payment.id;
  }
  await tx.$executeRaw`UPDATE cloud_core.horama_pilot_orders SET resolution=${outcome},
    resolved_by=${actor},resolved_at=clock_timestamp(),manual_payment=${manual} WHERE intent_id=${id}::uuid`;
  await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET checkout_url=NULL WHERE id=${id}::uuid`;
  return true;
}
