import {fixtureBill,isolatedPilot,pilotScope} from "./cloudPilotScope";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma";
import { activeCashier,CollectionError,reserveCollectionReference } from "./cloudCollection";
import {collectionAmount,collectionReference,incomingMethod,validCollectionNote} from "./cloudCollectionValidation";

const D=Prisma.Decimal;
const zero=new D(0);
const maxZero=(value:Prisma.Decimal)=>D.max(zero,value);
export type CashierInvoice=Prisma.InvoiceGetPayload<{include:{patient:true;partPaymentRequest:true}}>;
type InvoiceInput={invoiceId:unknown;amount:unknown;method:unknown;reference?:unknown;confirmedReceived?:unknown;notes?:unknown};
/** Record financial effects once, within a tenant transaction; no external provider call. Clinical queue effects run after commit. */
export async function recordCloudInvoiceCollection(input:InvoiceInput,actor:string) {
  return prisma.$transaction(tx=>collectInvoice(tx,input,actor),{timeout:15000});
}

async function collectInvoice(tx:Prisma.TransactionClient,input:InvoiceInput,actor:string,boundPatient?:string,expectedBalance?:string|null){
  const {invoiceId,method,reference,notes}=input;
  const providerPayment=boundPatient!==undefined&&method==="PAYMENT_LINK";
  const manual=process.env.CLOUD_MANUAL_PILOT==="on";
  const link=method==="PAYSTACK_EXTERNAL";
  if(link && (!manual || !(await isolatedPilot(tx))))throw new CollectionError(403,"Manual link recording is pilot only");
  if(manual && (link||method==="POS"||method==="BANK_TRANSFER") && input.confirmedReceived!==true)
    throw new CollectionError(400,"Check the amount and reference in the hospital test records before confirming.");
  const amount=collectionAmount(input.amount);
  if(typeof invoiceId!=="string"||!invoiceId||invoiceId.length>100||!amount||!validCollectionNote(notes)||
     !(link||providerPayment||incomingMethod(method)||method==="FAMILY_ACCOUNT"||method==="PATIENT_WALLET"))
    throw new CollectionError(400,"Enter a valid invoice, positive amount and supported Cloud payment method");
  const external=(link||providerPayment)?collectionReference("BANK_TRANSFER",reference):incomingMethod(method)?collectionReference(method,reference):null;
  if((link||providerPayment||incomingMethod(method))&&!external)throw new CollectionError(400,"Enter the independently verified payment reference.");
  const paid=new D(amount);

    await activeCashier(tx,actor);
    const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_emr.invoices WHERE id=${invoiceId} FOR UPDATE`;
    if(!locked)throw new CollectionError(404,"Invoice not found");
    const invoice=await tx.invoice.findUniqueOrThrow({where:{id:invoiceId},include:{patient:true,partPaymentRequest:true,lines:{include:{hmoAuthorization:true}},payments:true}});
    if(providerPayment&&((expectedBalance!=null&&!invoice.balanceDue.equals(expectedBalance))||invoice.patientId!==boundPatient||invoice.paymentType!=="OUT_OF_POCKET"||
       !(await fixtureBill(tx,invoice.invoiceNo,invoice.patient.hospitalNumber,invoice.patientId,invoice.createdAt))||invoice.encounterId))
      throw new CollectionError(409,"Invoice requires manual review");
    if(invoice.status==="PAID"||invoice.status==="WAIVED")throw new CollectionError(409,"Invoice is already paid or waived");
    // Review C2: under the same invoice lock the checkout takes, refuse any other collection while a Paystack
    // TEST order on this bill is unresolved (open, paid-but-unposted, or held for review).
    if(!providerPayment){
      const [table]=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('cloud_core.horama_pilot_orders') IS NOT NULL AS present`;
      const [open]=table?.present?await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM cloud_core.horama_pilot_orders
        WHERE invoice_id=${invoiceId} AND payment_id IS NULL AND resolution IS NULL`:[{n:0}];
      if(open?.n)throw new CollectionError(409,"A Paystack TEST payment for this bill is not finished. Check it in Test reconciliation before taking payment another way.");
    }
    // Do not collect an unresolved HMO coverage amount as patient debt. Denied/unrequested portions are collectible.
    const insurance=invoice.paymentType==="INSURANCE";
    const hmoAuthorized=insurance?invoice.lines.filter(l=>l.hmoAuthorization?.status==="AUTHORIZED").reduce((n,l)=>n.plus(l.totalPrice),zero):zero;
    const hmoPending=insurance&&invoice.lines.some(l=>l.hmoAuthorization&&["PENDING","REVIEW_REQUIRED"].includes(l.hmoAuthorization.status));
    const previous=insurance?invoice.payments.reduce((n,p)=>n.plus(p.amount),zero):invoice.paidAmount;
    const net=insurance?maxZero(invoice.totalAmount.minus(invoice.discount)):invoice.netAmount;
    const patientLiability=insurance?maxZero(invoice.lines.filter(l=>!l.hmoAuthorization||l.hmoAuthorization.status==="DENIED").reduce((n,l)=>n.plus(l.totalPrice),zero).minus(invoice.discount).minus(previous)):maxZero(net.minus(previous));
    const owed=D.min(patientLiability,maxZero(invoice.balanceDue),maxZero(net.minus(hmoAuthorized).minus(previous)));
    if(paid.gt(owed))throw new CollectionError(409,"Payment exceeds the confirmed patient balance. Review the invoice or deposit any separate advance payment into the appropriate wallet.");
    // The active cashier cannot create two identical cash/internal payments by retrying within 30 sec.
    if(method==="CASH"||method==="FAMILY_ACCOUNT"||method==="PATIENT_WALLET"){
      const duplicate=await tx.payment.findFirst({where:{invoiceId,method,amount,processedById:actor,paidAt:{gte:new Date(Date.now()-30_000)}}});
      if(duplicate)throw new CollectionError(409,"A matching payment was recently recorded. Check the receipt before retrying.");
    }
    if(link||providerPayment||incomingMethod(method))await reserveCollectionReference(tx,{targetKind:"INVOICE",targetId:invoiceId,reference:external!,method,amount,actor});
    // Re-read/lock membership and balances, so concurrent disbursements cannot spend the same money.
    await tx.$queryRaw`SELECT id FROM cloud_emr.patients WHERE id=${invoice.patientId} FOR UPDATE`;
    const patient=await tx.patient.findUniqueOrThrow({where:{id:invoice.patientId}});
    let lowBalanceMessage:string|null=null;
    if(method==="FAMILY_ACCOUNT"){
      if(!patient.familyProfileId||patient.familyApprovalStatus==="PENDING"||patient.familyApprovalStatus==="REJECTED"||invoice.paymentType==="FAMILY_DEFERRED")
        throw new CollectionError(409,"An approved prepaid family account is required");
      const n=await tx.familyProfile.updateMany({where:{id:patient.familyProfileId,creditLimit:null,accountBalance:{gte:amount}},data:{accountBalance:{decrement:amount}}});
      if(n.count!==1)throw new CollectionError(409,"Insufficient prepaid family balance");
      const family=await tx.familyProfile.findUniqueOrThrow({where:{id:patient.familyProfileId}});
      if(family.accountBalance.lt(200000)&&family.accountBalance.plus(paid).gte(200000))
        lowBalanceMessage=`The family account for ${family.familyName} has dropped to ₦${Number(family.accountBalance).toLocaleString()}.`;
      await tx.familyTransaction.create({data:{familyProfileId:patient.familyProfileId,amount,type:"DEDUCTION",reference:invoiceId,notes:`Payment for invoice ${invoice.invoiceNo}`,processedById:actor}});
    }
    if(method==="PATIENT_WALLET"){
      const n=await tx.patient.updateMany({where:{id:patient.id,walletBalance:{gte:amount}},data:{walletBalance:{decrement:amount}}});
      if(n.count!==1)throw new CollectionError(409,"Insufficient patient wallet balance");
      await tx.patientWalletTransaction.create({data:{patientId:patient.id,amount,type:"DEDUCTION",reference:invoiceId,notes:`Payment for invoice ${invoice.invoiceNo}`,processedById:actor}});
    }
    const receiptNo="REC-CLOUD-"+randomUUID().toUpperCase();
    const payment=await tx.payment.create({data:{invoiceId,processedById:providerPayment?null:actor,amount,method,receiptNo,reference:external,notes:link?"Cashier confirmed Paystack TEST link":typeof notes==="string"?notes:null}});
    const newPaid=previous.plus(paid),newBalance=maxZero(net.minus(hmoAuthorized).minus(newPaid));
    const fullyPaid=newBalance.isZero()&&!hmoPending;
    const admissionAuthorized=insurance&&invoice.lines.some(l=>l.description.startsWith("Admission Fee")&&l.hmoAuthorization?.status==="AUTHORIZED");
    await tx.invoice.update({where:{id:invoiceId},data:{
      ...(providerPayment&&fullyPaid?{isClearedToQueue:true,hasUnclearedAddition:false}:{}),
      ...(insurance?{netAmount:net}:{}),paidAmount:newPaid,balanceDue:newBalance,status:fullyPaid?"PAID":"PARTIAL",paidAt:fullyPaid?new Date():null,
      ...(insurance&&(fullyPaid||admissionAuthorized)?{isClearedForInpatient:true}:{}),
    }});
    if(invoice.paymentType==="FAMILY_DEFERRED"&&patient.familyProfileId){
      await tx.familyProfile.update({where:{id:patient.familyProfileId},data:{accountBalance:{increment:amount}}});
      await tx.familyTransaction.create({data:{familyProfileId:patient.familyProfileId,amount,type:"DEPOSIT",reference:invoiceId,notes:`Payment for invoice ${invoice.invoiceNo}`,processedById:actor}});
    }
    if(invoice.paymentType==="CORPORATE_DEFERRED"&&patient.corporateOrganizationId){
      await tx.corporateOrganization.update({where:{id:patient.corporateOrganizationId},data:{accountBalance:{increment:amount}}});
      await tx.corporateTransaction.create({data:{corporateOrganizationId:patient.corporateOrganizationId,amount,type:"DEPOSIT",reference:invoiceId,notes:`Payment for invoice ${invoice.invoiceNo}`,processedById:actor}});
    }
    return {invoice,payment,receiptNo,newBalance:Number(newBalance),newPaidAmount:Number(newPaid),amount,fullyPaid,admissionAuthorized,lowBalanceMessage};

}

// Resolve all posting details from the persisted order and verified receipt.
export async function postBoundTestInvoice(intentId:string,transactionId:string) {
  if(process.env.CLOUD_TEST_INVOICE_POSTING!=="on")return;
  const release=await prisma.$transaction(async tx=>{
    if(!await pilotScope(tx))return;
    type Order={review_required:boolean;expected:string|null;invoice_id:string;patient_id:string;cashier_id:string;amount_kobo:number;receipt_no:string;payment_id:string|null;cleared:boolean};
    const [order]=await tx.$queryRaw<Order[]>`SELECT o.*,o.expected_balance::text AS expected,r.amount_kobo,r.receipt_no FROM cloud_core.horama_pilot_orders o
      JOIN cloud_core.horama_merchant_sandbox_intents i ON i.hospital_id=o.hospital_id AND i.id=o.intent_id
      JOIN cloud_core.horama_merchant_sandbox_receipts r ON r.hospital_id=i.hospital_id AND r.intent_id=i.id
      JOIN cloud_core.horama_merchant_connections c ON c.hospital_id=i.hospital_id AND c.provider=i.provider AND c.connection_version=i.connection_version AND c.webhook_endpoint_id IS NOT NULL
      WHERE o.resolution IS NULL AND i.id=${intentId}::uuid AND i.purpose='INVOICE' AND i.status='VERIFIED'
      AND r.transaction_id=${transactionId} AND r.verification_source='WEBHOOK'
      AND NOT EXISTS (SELECT 1 FROM cloud_core.horama_sandbox_events e WHERE e.hospital_id=i.hospital_id
        AND e.intent_id=i.id AND e.kind IN ('REFUNDED','REVERSED'))
      FOR UPDATE OF o,i`;
    if(!order||order.review_required||order.cleared)return;
    if(order.payment_id)return order.invoice_id;
    if(order.expected!==null){
      const [bill]=await tx.$queryRaw<{eligible:boolean}[]>`SELECT
        ("balanceDue"=${order.expected}::numeric AND "balanceDue"*100=${order.amount_kobo}
          AND "patientId"=${order.patient_id} AND status IN ('ISSUED','PARTIAL')
          AND "paymentType"='OUT_OF_POCKET' AND "encounterId" IS NULL) AS eligible
        FROM cloud_emr.invoices WHERE id=${order.invoice_id} FOR UPDATE`;
      if(!bill?.eligible){
        await tx.$executeRaw`UPDATE cloud_core.horama_pilot_orders SET review_required=true,hold_reason='INVOICE_CHANGED' WHERE intent_id=${intentId}::uuid`;
        return;
      }
    }
    const result=await collectInvoice(tx,{invoiceId:order.invoice_id,method:"PAYMENT_LINK",
      amount:(order.amount_kobo/100).toFixed(2),reference:order.receipt_no,notes:"Fictional TEST checkout"},
      order.cashier_id,order.patient_id,order.expected);
    await tx.$executeRaw`UPDATE cloud_core.horama_pilot_orders SET payment_id=${result.payment.id},
      cleared=${!result.fullyPaid} WHERE intent_id=${intentId}::uuid`;
    if(result.fullyPaid)return order.invoice_id;
  }).catch(async error=>{
    // A failed transaction cannot persist its own hold. Acknowledge only after
    // independent confirmation that the order is held or another worker posted it.
    const reason=error instanceof CollectionError
      ? (error.status===403?"CASHIER_INACTIVE":"INVOICE_CHANGED") : "POSTING_ERROR";
    return prisma.$transaction(async tx=>{
      if(!await pilotScope(tx))throw error;
      const saved=await tx.$executeRaw`UPDATE cloud_core.horama_pilot_orders o
        SET review_required=true,hold_reason=${reason}
        WHERE o.intent_id=${intentId}::uuid AND o.resolution IS NULL AND o.payment_id IS NULL AND NOT o.review_required
        AND EXISTS(SELECT 1 FROM cloud_core.horama_merchant_sandbox_receipts r
          WHERE r.hospital_id=o.hospital_id AND r.intent_id=o.intent_id AND r.transaction_id=${transactionId}
          AND r.verification_source='WEBHOOK')`;
      if(saved!==1){
        const [done]=await tx.$queryRaw<{safe:boolean}[]>`SELECT resolution IS NOT NULL OR review_required OR payment_id IS NOT NULL AS safe
          FROM cloud_core.horama_pilot_orders WHERE intent_id=${intentId}::uuid`;
        if(!done?.safe)throw error;
      }
      return undefined;
    });
  });
  if(release){
    const claimed=await prisma.$executeRaw`UPDATE cloud_core.horama_pilot_orders SET queue_claimed_at=clock_timestamp()
      WHERE intent_id=${intentId}::uuid AND NOT cleared AND (queue_claimed_at IS NULL OR queue_claimed_at<clock_timestamp()-interval '60 seconds')`;
    if(!claimed)return;
    const {advanceVisitAfterPayment}=await import("./invoiceService");
    await advanceVisitAfterPayment(release);
    await prisma.$executeRaw`UPDATE cloud_core.horama_pilot_orders SET cleared=true WHERE intent_id=${intentId}::uuid`;
  }
}

// Retry only local work. No checkout, provider query or caller-supplied transaction ID.
export async function recoverPilotPosting(intentId:string,actor:string,confirm:(tx:Prisma.TransactionClient)=>Promise<void>){
  const transactionId=await prisma.$transaction(async tx=>{
    if(!await pilotScope(tx))return;
    await confirm(tx);
    const [receipt]=await tx.$queryRaw<{transaction_id:string}[]>`
      SELECT r.transaction_id FROM cloud_core.horama_pilot_orders o
      JOIN cloud_core.horama_merchant_sandbox_receipts r USING(hospital_id,intent_id)
      JOIN cloud_core.horama_merchant_sandbox_intents i ON i.hospital_id=o.hospital_id AND i.id=o.intent_id
      JOIN cloud_core.horama_merchant_connections c ON c.hospital_id=i.hospital_id AND c.provider=i.provider
        AND c.connection_version=i.connection_version AND c.webhook_endpoint_id IS NOT NULL
      WHERE o.intent_id=${intentId}::uuid AND o.resolution IS NULL AND NOT o.review_required AND NOT o.cleared
        AND o.expected_balance IS NOT NULL AND r.verification_source='WEBHOOK' AND i.status='VERIFIED'
      FOR UPDATE OF o`;
    if(!receipt)return;
    const inserted=await tx.$executeRaw`INSERT INTO cloud_core.horama_pilot_recovery(intent_id,actor_id)
      SELECT ${intentId}::uuid,${actor} WHERE NOT EXISTS (SELECT 1 FROM cloud_core.horama_pilot_recovery
        WHERE intent_id=${intentId}::uuid AND attempted_at>clock_timestamp()-interval '60 seconds')`;
    if(inserted===1)return receipt.transaction_id;
  });
  if(!transactionId)return false;
  await postBoundTestInvoice(intentId,transactionId);
  const [result]=await prisma.$queryRaw<{done:boolean}[]>`SELECT cleared AND payment_id IS NOT NULL AS done
    FROM cloud_core.horama_pilot_orders WHERE intent_id=${intentId}::uuid`;
  return result?.done===true;
}
