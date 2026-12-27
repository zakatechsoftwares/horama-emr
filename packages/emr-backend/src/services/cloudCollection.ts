import type { Prisma } from "@prisma/client";
import { currentHospital } from "../lib/tenant";
import type { IncomingMethod } from "./cloudCollectionValidation";

export class CollectionError extends Error {
  constructor(public status:number,message:string){super(message);}
}
export async function activeCashier(tx:Prisma.TransactionClient,actor:string) {
  const [staff]=await tx.$queryRaw<{active:boolean;role:string}[]>`
    SELECT "isActive" AS active,role::text FROM cloud_emr.users WHERE id=${actor} FOR SHARE`;
  if(!staff?.active||staff.role!=="CASHIER")throw new CollectionError(403,"Active cashier required");
}
export async function reserveCollectionReference(tx:Prisma.TransactionClient,entry:{reference:string;targetKind:"INVOICE"|"FAMILY"|"WALLET"|"WALLET_REFUND";targetId:string;method:IncomingMethod|"PAYMENT_LINK"|"PAYSTACK_EXTERNAL";amount:string;actor:string}) {
  const hospital=currentHospital();
  if(!hospital)throw new CollectionError(403,"Hospital context required");
  // A single atomic tenant-wide reservation across all three incoming ledgers, even across replicas.
  const n=await tx.$executeRaw`INSERT INTO cloud_core.horama_collection_references(hospital_id,reference,target_kind,target_id,amount,method,actor_id)
   VALUES(${hospital}::uuid,${entry.reference},${entry.targetKind},${entry.targetId},${entry.amount}::numeric,${entry.method},${entry.actor}) ON CONFLICT DO NOTHING`;
  if(n!==1)throw new CollectionError(409,"This payment reference has already been recorded. Check the hospital payment history.");
  // Guard references already present before migration. The reservation is rolled back if history contains a match.
  const [prior]=await tx.$queryRaw<{found:boolean}[]>`SELECT (
    EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=${hospital}::uuid AND reference IS NOT NULL AND upper(btrim(reference))=${entry.reference} AND method IN ('CASH','POS','BANK_TRANSFER','PAYMENT_LINK'))
    OR EXISTS(SELECT 1 FROM cloud_emr.family_transactions WHERE hospital_id=${hospital}::uuid AND reference IS NOT NULL AND type='DEPOSIT' AND upper(btrim(reference))=${entry.reference})
    OR EXISTS(SELECT 1 FROM cloud_emr.patient_wallet_transactions WHERE hospital_id=${hospital}::uuid AND reference IS NOT NULL AND type IN ('DEPOSIT','REFUND') AND upper(btrim(reference))=${entry.reference})
  ) AS found`;
  if(prior?.found)throw new CollectionError(409,"This reference is already present in the hospital payment history.");
}
