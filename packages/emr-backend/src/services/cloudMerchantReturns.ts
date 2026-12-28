import {randomUUID} from "node:crypto";
import type {Prisma} from "@prisma/client";
import prisma from "../lib/prisma";
import {currentHospital} from "../lib/tenant";
import {automaticPilot,pilotScope} from "./cloudPilotScope";
import {decryptMerchantSecret,merchantEncryptionKey} from "./cloudMerchantCredentials";
import {paystackSettlement,verifyPaystackRefund} from "./cloudMerchantCheckout";
import {sandboxReady} from "./cloudMerchantReconciliation";

type Tx=Prisma.TransactionClient;
type Pending={id:string;intent_id:string;requester:string;refund_id:string;amount_kobo:number;kind:string};
type Book={reference:string;invoice_id:string;payment_id:string|null;gross:number;tid:string;cipher:string;original:string;version:string};
async function book(tx:Tx,intent:string){
  if(!sandboxReady()||!await pilotScope(tx))throw Error();
  const [row]=await tx.$queryRaw<Book[]>`SELECT i.reference,o.invoice_id,o.payment_id,r.amount_kobo AS gross,r.transaction_id AS tid,
    c.encrypted_credential AS cipher,c.connection_version::text AS version,r.receipt_no AS original
    FROM cloud_core.horama_pilot_orders o
    JOIN cloud_core.horama_merchant_sandbox_intents i ON i.id=o.intent_id AND i.hospital_id=o.hospital_id
    JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.intent_id=i.id AND r.hospital_id=i.hospital_id
    JOIN cloud_core.horama_merchant_connections c ON c.hospital_id=i.hospital_id AND c.provider=i.provider AND c.connection_version=i.connection_version
    LEFT JOIN cloud_emr.payments p ON p.id=o.payment_id AND p.hospital_id=o.hospital_id
    WHERE o.hospital_id=${currentHospital()}::uuid AND i.id=${intent}::uuid AND i.provider='PAYSTACK'
      AND i.status='VERIFIED' AND i.purpose='INVOICE' AND r.provider=i.provider AND r.verification_source='WEBHOOK'
      AND i.amount_kobo=r.amount_kobo AND ((o.cleared AND p.payment_source='PROVIDER_WEBHOOK'
        AND p.provider_transaction=r.transaction_id AND p."invoiceId"=o.invoice_id AND p.amount*100=r.amount_kobo)
        OR (o.resolution='CANCELLED' AND o.payment_id IS NULL))
    FOR UPDATE OF o FOR SHARE OF c`;
  if(!row)throw Error();
  if(!row.payment_id&&(await tx.$queryRaw<unknown[]>`SELECT FROM cloud_core.late_payment_links WHERE intent_id=${intent}::uuid`).length)throw Error();
  return row;
}
export async function requestReturn(tx:Tx,intent:string,actor:string,kind:string,refund:string,amount:number){
  if(!["REFUND","REVERSAL"].includes(kind)||typeof refund!=="string"||!/^[1-9][0-9]{0,29}$/.test(refund)||
    !Number.isSafeInteger(amount)||amount<=0)throw Error();
  const row=await book(tx,intent);
  const [balance]=await tx.$queryRaw<{reserved:number}[]>`SELECT COALESCE(sum(r.amount_kobo),0)::int AS reserved
    FROM cloud_core.return_requests r LEFT JOIN cloud_core.return_decisions d ON d.request_id=r.id
    WHERE r.intent_id=${intent}::uuid AND d.approved IS DISTINCT FROM false`;
  if(amount+balance.reserved>row.gross||((kind==="REVERSAL"||!row.payment_id)&&amount!==row.gross))throw Error();
  const [created]=await tx.$queryRaw<{id:string}[]>`INSERT INTO cloud_core.return_requests(intent_id,requester,kind,refund_id,amount_kobo)
    VALUES(${intent}::uuid,${actor},${kind},${refund},${amount}) RETURNING id`;
  return created;
}
async function pending(tx:Tx,id:string,actor:string){
  if(!await pilotScope(tx))throw Error();
  const [q]=await tx.$queryRaw<Pending[]>`SELECT q.* FROM cloud_core.return_requests q
    WHERE q.id=${id}::uuid AND q.requester<>${actor}
    AND NOT EXISTS(SELECT FROM cloud_core.return_decisions d WHERE d.request_id=q.id)`;
  if(!q)throw Error();
  return q;
}
export async function decideReturn(id:string,actor:string,approve:boolean,confirm:(tx:Tx)=>Promise<void>){
  const hospital=currentHospital()!;
  const evidence=approve?await prisma.$transaction(async tx=>{
    const q=await pending(tx,id,actor);
    return {q,row:await book(tx,q.intent_id),auto:await automaticPilot(tx)};
  }):null;
  if(evidence){
    const {q,row}=evidence;
    const secret=decryptMerchantSecret(merchantEncryptionKey()!,hospital,"PAYSTACK",row.cipher);
    await verifyPaystackRefund(secret,q.refund_id,row.tid,q.amount_kobo,fetch,evidence.auto);
  }
  return prisma.$transaction(async tx=>{
    await confirm(tx);
    const q=await pending(tx,id,actor);
    if(!evidence){
      await tx.$executeRaw`INSERT INTO cloud_core.return_decisions(request_id,requester,approver,refund_id,approved)
        VALUES(${id}::uuid,${q.requester},${actor},${q.refund_id},false)`;
      return {approved:false};
    }
    const row=await book(tx,q.intent_id);
    if(row.version!==evidence.row.version||row.cipher!==evidence.row.cipher||row.tid!==evidence.row.tid)throw Error();
    const [prior]=await tx.$queryRaw<{total:number}[]>`SELECT COALESCE(sum(r.amount_kobo),0)::int AS total
      FROM cloud_core.return_requests r JOIN cloud_core.return_decisions d ON d.request_id=r.id AND d.approved
      WHERE r.intent_id=${q.intent_id}::uuid`;
    if(prior.total+q.amount_kobo>row.gross||((q.kind==="REVERSAL"||!row.payment_id)&&q.amount_kobo!==row.gross))throw Error();
    const credit=row.payment_id?randomUUID():null,receipt="CREDIT-"+randomUUID().toUpperCase();
    await tx.$executeRaw`INSERT INTO cloud_core.return_decisions(request_id,requester,approver,refund_id,approved,credit_id,credit_receipt)
      VALUES(${id}::uuid,${q.requester},${actor},${q.refund_id},true,${credit},${receipt})`;
    if(credit){
      const n=await tx.$executeRaw`UPDATE cloud_emr.invoices SET
        "paidAmount"="paidAmount"-${q.amount_kobo}/100.0,"balanceDue"="balanceDue"+${q.amount_kobo}/100.0,
        status=CASE WHEN "paidAmount"*100=${q.amount_kobo} THEN 'ISSUED' ELSE 'PARTIAL' END::cloud_emr."InvoiceStatus",
        "paidAt"=NULL,"isClearedToQueue"=false,"isClearedForInpatient"=false,"updatedAt"=clock_timestamp()
        WHERE id=${row.invoice_id} AND "paymentType"='OUT_OF_POCKET' AND status IN ('PARTIAL','PAID')
          AND "paidAmount"*100>=${q.amount_kobo} AND "encounterId" IS NULL`;
      if(n!==1)throw Error();
      await tx.payment.create({data:{id:credit,invoiceId:row.invoice_id,method:"PAYMENT_LINK",amount:(-q.amount_kobo/100).toFixed(2),
        receiptNo:receipt,reference:"RETURN-"+q.refund_id,processedById:actor,notes:q.kind+" against "+row.original}});
    }
    return {approved:true,receipt};
  });
}

export async function checkSettlement(intent:string,actor:string,settlement:string,guard:(tx:Tx,actor:string)=>Promise<void>){
  const load=async(tx:Tx)=>{
    await guard(tx,actor);
    const row=await book(tx,intent);
    if(!row.payment_id||(await tx.$queryRaw<unknown[]>`SELECT FROM cloud_core.return_requests r
      LEFT JOIN cloud_core.return_decisions d ON d.request_id=r.id
      WHERE r.intent_id=${intent}::uuid AND d.approved IS DISTINCT FROM false`).length)throw Error();
    return {...row,auto:await automaticPilot(tx)};
  };
  const before=await prisma.$transaction(load);
  const key=merchantEncryptionKey();
  if(!key)throw Error();
  const secret=decryptMerchantSecret(key,currentHospital()!,"PAYSTACK",before.cipher);
  const report=await paystackSettlement(secret,settlement,before.tid,before.reference,before.gross,fetch,before.auto);
  return prisma.$transaction(async tx=>{
    const now=await load(tx);
    if(before.version!==now.version||before.cipher!==now.cipher||before.tid!==now.tid)throw Error();
    await tx.$executeRaw`INSERT INTO cloud_core.provider_statements(intent_id,actor_id,settlement_id,fee_kobo,net_kobo)
      VALUES(${intent}::uuid,${actor},${settlement},${report.feeKobo},${report.netKobo})`;
    return report;
  });
}
