import {createCipheriv,createDecipheriv,randomBytes,hkdfSync} from "node:crypto";
import {cloudMode,currentHospital} from "./tenant";

function key32(value:string){
  const bytes=Buffer.from(value,"base64");
  if(bytes.length!==32 || bytes.toString("base64")!==value) throw Error("Evidence key unavailable");
  return bytes;
}
/**
 * Enterprise: one key per hospital server (CONSENT_FINGERPRINT_KEY).
 * Cloud: each hospital gets its own key, derived from the platform secret CLOUD_EVIDENCE_MASTER_KEY
 * and the hospital's id (HKDF-SHA256), so no hospital ever sets or sees a key and one hospital's key
 * can't open another's thumbprints.
 */
export function key(){
  if(!cloudMode) return key32(process.env.CONSENT_FINGERPRINT_KEY || "");
  const master=key32(process.env.CLOUD_EVIDENCE_MASTER_KEY || "");
  const hospital=currentHospital();
  if(!hospital) throw Error("Evidence key unavailable");
  return Buffer.from(hkdfSync("sha256",master,Buffer.from(hospital,"utf8"),"zakatech-consent-thumbprint-v1",32));
}
function binding(row:any){
  return Buffer.from(JSON.stringify([row.id,row.patientId,row.encounterId,row.admissionId,row.createdById,
    row.patientName,row.relationship,row.procedureName,row.procedureDetails,row.risksAndComplications,
    row.alternatives,row.anaesthesiaTypes,row.witnessName,row.consentGiven,row.consentDate,row.captureMethod]));
}
export function seal(row:any,image:string){
  const iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",key(),iv);
  cipher.setAAD(binding(row));
  const payload=Buffer.concat([cipher.update(JSON.stringify({image,recordedAt:new Date().toISOString()})),cipher.final()]);
  return "fp1:"+Buffer.concat([iv,cipher.getAuthTag(),payload]).toString("base64");
}
export function verified(row:any){
  try {
    const data=Buffer.from(row.thumbprintImage.slice(4),"base64");
    const cipher=createDecipheriv("aes-256-gcm",key(),data.subarray(0,12));
    cipher.setAuthTag(data.subarray(12,28));
    cipher.setAAD(binding(row));
    const plain=cipher.update(data.subarray(28));
    try {cipher.final();return true} finally {plain.fill(0)}
  }catch{return false}
}

/** The sealed thumbprint image for the printed consent, or null if it can't be opened or no longer matches its consent. */
export function openThumbprint(row:any):string|null{
  try {
    const data=Buffer.from(row.thumbprintImage.slice(4),"base64");
    const cipher=createDecipheriv("aes-256-gcm",key(),data.subarray(0,12));
    cipher.setAuthTag(data.subarray(12,28));
    cipher.setAAD(binding(row));
    const plain=Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]);
    try {
      const image=JSON.parse(plain.toString("utf8")).image;
      return typeof image==="string" && /^data:image\/(?:png|bmp);base64,/.test(image) ? image : null;
    } finally {plain.fill(0)}
  }catch{return null}
}

export function evidenceReady(){try{key();return true}catch{return false}}
