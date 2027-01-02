import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma";
import { currentHospital } from "../lib/tenant";
import { activeCashier,CollectionError } from "./cloudCollection";
import { automaticPilot, fixtureBill, paystackTestHere } from "./cloudPilotScope";
import { decryptMerchantSecret,merchantEncryptionKey } from "./cloudMerchantCredentials";
import { initializeSandboxCheckout,sandboxAmount,sandboxCheckoutConfig } from "./cloudMerchantCheckout";
import { webhookReady,type ConnectionRow,type IntentRow } from "./cloudMerchantReconciliation";

type Provider="PAYSTACK";
export async function cashierCheckout(actor:string,invoiceId:string,provider:Provider){
  const hospital=currentHospital(),key=merchantEncryptionKey(),config=sandboxCheckoutConfig();
  if(!hospital||!key||!config||!webhookReady()||provider!=="PAYSTACK")
    throw new CollectionError(403,"Test checkout unavailable");
  const reservation=await prisma.$transaction(async tx=>{
    // Review C3 (second recheck): a NEW checkout needs both switches (the same rule the screens use).
    if(!await paystackTestHere(tx))throw new CollectionError(403,"Paystack TEST checkout is switched off");
    await activeCashier(tx,actor);
    const [lock]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_emr.invoices WHERE id=${invoiceId} FOR UPDATE`;
    if(!lock)throw new CollectionError(404,"Invoice unavailable");
    const bill=await tx.invoice.findUniqueOrThrow({where:{id:invoiceId},include:{patient:true}});
    const amountKobo=sandboxAmount(bill.balanceDue.toFixed(2));
    if(!amountKobo||!["ISSUED","PARTIAL"].includes(bill.status)||bill.paymentType!=="OUT_OF_POCKET"||
       bill.encounterId||!(await fixtureBill(tx,bill.invoiceNo,bill.patient.hospitalNumber,bill.patientId,bill.createdAt))||
       !bill.netAmount.minus(bill.paidAmount).equals(bill.balanceDue))
      throw new CollectionError(409,"Use a bill of a patient marked as a fictional test patient (Settings → Online payments), created after the mark, with ₦100 to ₦10,000 outstanding and no consultation attached");
    const [connection]=await tx.$queryRaw<ConnectionRow[]>`SELECT connection_version,encrypted_credential
      FROM cloud_core.horama_merchant_connections WHERE hospital_id=${hospital}::uuid AND provider=${provider}
      AND webhook_endpoint_id IS NOT NULL FOR SHARE`;
    if(!connection)throw new CollectionError(409,"Connect the provider and test notifications first");
    const [prior]=await tx.$queryRaw<(IntentRow&{checkout_url:string|null;cashier_id:string})[]>`SELECT i.*,o.cashier_id
      FROM cloud_core.horama_pilot_orders o JOIN cloud_core.horama_merchant_sandbox_intents i
      ON i.id=o.intent_id AND i.hospital_id=o.hospital_id WHERE o.invoice_id=${invoiceId} AND o.payment_id IS NULL AND o.resolution IS NULL LIMIT 1`;
    if(prior){
      if(prior.cashier_id!==actor||prior.provider!==provider||prior.connection_version!==connection.connection_version||
         prior.amount_kobo!==amountKobo||prior.status!=="PENDING"||!prior.checkout_url)
        throw new CollectionError(409,"Existing checkout needs review. Do not collect twice.");
      return {existing:prior.checkout_url} as const;
    }
    const [quota]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM cloud_core.horama_merchant_sandbox_intents
      WHERE created_by=${actor} AND created_at>now()-interval '1 hour'`;
    if(quota.n>=20)throw new CollectionError(429,"Test checkout limit reached");
    const [intent]=await tx.$queryRaw<IntentRow[]>`INSERT INTO cloud_core.horama_merchant_sandbox_intents
      (request_id,provider,purpose,connection_version,amount_kobo,created_by)
      VALUES(${randomUUID()}::uuid,${provider},'INVOICE',${connection.connection_version}::uuid,${amountKobo},${actor}) RETURNING *`;
    await tx.$executeRaw`INSERT INTO cloud_core.horama_pilot_orders(intent_id,invoice_id,patient_id,cashier_id,expected_balance)
      VALUES(${intent.id}::uuid,${invoiceId},${bill.patientId},${actor},${bill.balanceDue.toFixed(2)}::numeric)`;
    return {intent,connection,amountKobo,auto:await automaticPilot(tx)} as const;
  });
  if("existing" in reservation)return reservation.existing;
  const {intent,connection,amountKobo}=reservation;
  try{
    const secret=decryptMerchantSecret(key,hospital,provider,connection.encrypted_credential);
    const checkout=await initializeSandboxCheckout(provider,secret,{reference:intent.reference,amountKobo},config,fetch,reservation.auto);
    const changed=await prisma.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents i SET status='PENDING',checkout_url=${checkout.url}
      WHERE i.id=${intent.id}::uuid AND i.status='INITIALIZING'
      AND EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connections c WHERE c.hospital_id=i.hospital_id
        AND c.provider=i.provider AND c.connection_version=i.connection_version AND c.webhook_endpoint_id IS NOT NULL)
      AND EXISTS(SELECT 1 FROM cloud_emr.invoices b WHERE b.id=${invoiceId} AND b."balanceDue"*100=${amountKobo})`;
    if(changed===1)return checkout.url;
  }catch{/* Never repeat an ambiguous provider initialization. */}
  await prisma.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET status='REVIEW'
    WHERE id=${intent.id}::uuid AND status='INITIALIZING'`;
  throw new CollectionError(409,"Check the test transaction with the administrator before retrying");
}
