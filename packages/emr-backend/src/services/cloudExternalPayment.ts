import { createHash } from "node:crypto";

export type ExternalEntry = {kind:"EXPENSE"|"PAYROLL"; id:string; amount:string; method:"CASH"|"BANK_TRANSFER"|"POS"; reference:string};
export const MAX_EXTERNAL_BATCH = 50;
export const EXTERNAL_PAYMENT_OTP_ATTEMPTS = 5;
export function exactAmount(value:unknown):string|null {
  // Decimal(12,2), never compare via floating point.
  if(typeof value!=="string" || !/^\d{1,10}(\.\d{1,2})?$/.test(value)) return null;
  const [whole,fraction=""]=value.split(".");
  const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
  if(cents<=0n) return null;
  return `${cents/100n}.${String(cents%100n).padStart(2,"0")}`;
}
export function normalizeExternalEntries(input:unknown):ExternalEntry[]|null {
  if(!Array.isArray(input)||input.length<1||input.length>MAX_EXTERNAL_BATCH) return null;
  const targets=new Set<string>(),refs=new Set<string>(),entries:ExternalEntry[]=[];
  for(const row of input) {
    if(!row||typeof row!=="object"||!["EXPENSE","PAYROLL"].includes(row.kind)||typeof row.id!=="string"||
       !/^[a-zA-Z0-9_-]{1,100}$/.test(row.id)||!["CASH","BANK_TRANSFER","POS"].includes(row.method)||typeof row.reference!=="string") return null;
    const amount=exactAmount(row.amount),reference=row.reference.trim().toUpperCase(),key=row.kind+":"+row.id;
    if(!amount||!/^[A-Z0-9][A-Z0-9._\/-]{2,119}$/.test(reference)||targets.has(key)||refs.has(reference)) return null;
    targets.add(key); refs.add(reference);
    entries.push({kind:row.kind,id:row.id,amount,method:row.method,reference});
  }
  if(entries.some(e=>e.kind!==entries[0].kind)) return null;
  return entries.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
export function externalPayloadHash(hospital:string,actor:string,entries:ExternalEntry[]):string {
  return createHash("sha256").update(JSON.stringify({purpose:"external-payment-attestation-v1",hospital,actor,entries})).digest("hex");
}
export function eligibleExternalStatus(status:string):boolean {
  return status==="DRAFT"||status==="APPROVED";
}
