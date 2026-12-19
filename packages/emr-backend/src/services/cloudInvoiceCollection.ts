import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma";
import { activeCashier,CollectionError,reserveCollectionReference } from "./cloudCollection";
import {collectionAmount,collectionReference,incomingMethod,validCollectionNote} from "./cloudCollectionValidation";

const D=Prisma.Decimal;
const zero=new D(0);
const maxZero=(value:Prisma.Decimal)=>D.max(zero,value);
export type CashierInvoice=Prisma.InvoiceGetPayload<{include:{patient:true;partPaymentRequest:true}}>;
type InvoiceInput={invoiceId:unknown;amount:unknown;method:unknown;reference?:unknown;notes?:unknown};
/** Record financial effects once, within a tenant transaction; no external provider call. Clinical queue effects run after commit. */
export async function recordCloudInvoiceCollection(input:InvoiceInput,actor:string) {
  const {invoiceId,method,reference,notes}=input;
  const amount=collectionAmount(input.amount);
  if(typeof invoiceId!=="string"||!invoiceId||invoiceId.length>100||!amount||!validCollectionNote(notes)||
     !(incomingMethod(method)||method==="FAMILY_ACCOUNT"||method==="PATIENT_WALLET"))
    throw new CollectionError(400,"Enter a valid invoice, positive amount and supported Cloud payment method");
  const external=incomingMethod(method)?collectionReference(method,reference):null;
  if(incomingMethod(method)&&!external)throw new CollectionError(400,"Enter the independently verified payment reference.");
  const paid=new D(amount);
  return prisma.$transaction(async tx=>{
    await activeCashier(tx,actor);
    const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_emr.invoices WHERE id=${invoiceId} FOR UPDATE`;
    if(!locked)throw new CollectionError(404,"Invoice not found");
    const invoice=await tx.invoice.findUniqueOrThrow({where:{id:invoiceId},include:{patient:true,partPaymentRequest:true,lines:{include:{hmoAuthorization:true}},payments:true}});
    if(invoice.status==="PAID"||invoice.status==="WAIVED")throw new CollectionError(409,"Invoice is already paid or waived");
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
    if(incomingMethod(method))await reserveCollectionReference(tx,{targetKind:"INVOICE",targetId:invoiceId,reference:external!,method,amount,actor});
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
    const payment=await tx.payment.create({data:{invoiceId,processedById:actor,amount,method,receiptNo,reference:external,notes:typeof notes==="string"?notes:null}});
    const newPaid=previous.plus(paid),newBalance=maxZero(net.minus(hmoAuthorized).minus(newPaid));
    const fullyPaid=newBalance.isZero()&&!hmoPending;
    const admissionAuthorized=insurance&&invoice.lines.some(l=>l.description.startsWith("Admission Fee")&&l.hmoAuthorization?.status==="AUTHORIZED");
    await tx.invoice.update({where:{id:invoiceId},data:{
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
  },{timeout:15000});
}
