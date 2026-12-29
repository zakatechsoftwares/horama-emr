import { randomUUID } from "node:crypto";

export const incomingMethods=["CASH","POS","BANK_TRANSFER"] as const;
export type IncomingMethod=typeof incomingMethods[number];
export function collectionAmount(value:unknown):string|null {
  // Browser numbers are accepted only if their ordinary decimal representation is exact.
  const input=typeof value==="number"&&Number.isFinite(value)?String(value):value;
  if(typeof input!=="string"||!/^\d{1,10}(\.\d{1,2})?$/.test(input))return null;
  const [whole,fraction=""]=input.split(".");
  const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
  return cents>0n?`${cents/100n}.${String(cents%100n).padStart(2,"0")}`:null;
}
export function incomingMethod(value:unknown):value is IncomingMethod {
  return typeof value==="string"&&incomingMethods.includes(value as IncomingMethod);
}
export function collectionReference(method:IncomingMethod,value:unknown):string|null {
  if(method==="CASH"&&(value===null||value===undefined||value==="")) return "CASH-"+randomUUID().toUpperCase();
  if(typeof value!=="string")return null;
  const ref=value.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9._\/-]{2,127}$/.test(ref)?ref:null;
}
export function validCollectionNote(value:unknown):boolean {
  return value===undefined||value===null||typeof value==="string"&&value.length<=1000;
}
