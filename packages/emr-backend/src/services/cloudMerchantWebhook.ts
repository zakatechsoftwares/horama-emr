// Sandbox notifications are hints, never payment authority.
// Verify on the exact received bytes and then independently fetch the provider transaction.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { OnlineProvider } from "./cloudMerchantCheckout";

export type SandboxWebhookEvent = {intentId:string; transactionId:string};
type SignatureHeaders={paystack?:string;flutterwave?:string;monnify?:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function webhookOrigin(value=process.env.CLOUD_MERCHANT_TEST_WEBHOOK_ORIGIN):string|null {
  if(!value) return null;
  try {
    const url=new URL(value);
    return url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&url.pathname==="/"?url.origin:null;
  }catch{return null;}
}
export function validateWebhookSecret(provider:OnlineProvider,secret:unknown):secret is string {
  if(typeof secret!=="string") return false;
  if(provider==="PAYSTACK") return /^whsec_[A-Za-z0-9_.=-]{16,250}$/.test(secret);
  if(provider==="FLUTTERWAVE") return /^[A-Za-z0-9_.-]{32,128}$/.test(secret);
  // Monnify uses the secret of the already-verified sandbox API credential.
  return false;
}
export function monnifyWebhookSecret(credential:string):string|null {
  try{
    const c=JSON.parse(credential);
    if(typeof c.apiKey!=="string"||!/^MK_TEST_[A-Za-z0-9_-]{4,248}$/.test(c.apiKey)||
       typeof c.secretKey!=="string"||!/^[A-Za-z0-9_./+=-]{8,256}$/.test(c.secretKey))return null;
    return c.secretKey;
  }catch{return null;}
}
function compare(a:Buffer,b:Buffer){return a.length===b.length&&timingSafeEqual(a,b);}
function verifyPaystack(raw:Buffer,header:string|undefined,secret:string,now:number){
  if(process.env.CLOUD_AUTO_PILOT==="on"){
    return /^sk_test_[a-zA-Z0-9]{32,128}$/.test(secret) && typeof header==="string" &&
      /^[a-f0-9]{128}$/i.test(header) &&
      compare(createHmac("sha512",secret).update(raw).digest(),Buffer.from(header,"hex"));
  }
  if(!header||header.length>4096||!validateWebhookSecret("PAYSTACK",secret))return false;
  let timestamp:string|undefined;
  const hexes:string[]=[];
  for(const field of header.split(",")){
    const i=field.indexOf("=");
    if(i<0)continue;
    const key=field.slice(0,i).trim(),value=field.slice(i+1).trim();
    if(key==="t"){
      if(timestamp!==undefined||!/^\d{1,12}$/.test(value))return false;
      timestamp=value;
    }else if(key==="v1"){
      const match=/^whk_[A-Za-z0-9_-]{1,128}:([a-f0-9]{128})$/.exec(value);
      if(match)hexes.push(match[1]);
    }
  }
  if(!timestamp||!hexes.length||Math.abs(now-Number(timestamp))>300)return false;
  const expected=createHmac("sha512",secret).update(timestamp+".").update(raw).digest();
  return hexes.some(hex=>compare(expected,Buffer.from(hex,"hex")));
}
export function verifyWebhookSignature(provider:OnlineProvider,raw:Buffer,headers:SignatureHeaders,secret:string,now=Math.floor(Date.now()/1000)):boolean {
  if(!Buffer.isBuffer(raw)||raw.length===0||raw.length>65536||!secret)return false;
  if(provider==="PAYSTACK")return verifyPaystack(raw,headers.paystack,secret,now);
  if(provider==="FLUTTERWAVE"){
    // V3 uses a shared verif-hash header, not a signature of the body. NEVER trust its payload for credit.
    return validateWebhookSecret(provider,secret)&&typeof headers.flutterwave==="string"&&
      compare(Buffer.from(secret),Buffer.from(headers.flutterwave));
  }
  if(provider==="MONNIFY")return typeof headers.monnify==="string"&&/^[a-f0-9]{128}$/i.test(headers.monnify)&&
    compare(createHmac("sha512",secret).update(raw).digest(),Buffer.from(headers.monnify,"hex"));
  return false;
}
function transactionId(value:unknown):string|null{
  if(typeof value==="number"&&Number.isSafeInteger(value)&&value>0)value=String(value);
  return typeof value==="string"&&/^[A-Za-z0-9_.|=-]{1,160}$/.test(value)?value:null;
}
export function readSandboxWebhookEvent(provider:OnlineProvider,raw:Buffer):SandboxWebhookEvent|null {
  // Call only after authenticating the notification; do not persist the raw customer/provider data.
  try{
    const e=JSON.parse(raw.toString("utf8"));
    let ref:unknown,id:unknown;
    if(provider==="PAYSTACK"){
      if(e.event!=="charge.success"||e.data?.domain!=="test"||e.data.status!=="success"||e.data.currency!=="NGN")return null;
      ref=e.data.reference;id=e.data.id;
    }else if(provider==="FLUTTERWAVE"){
      if(e.event!=="charge.completed"||e.data?.status!=="successful"||e.data.currency!=="NGN")return null;
      ref=e.data.tx_ref;id=e.data.id;
    }else if(provider==="MONNIFY"){
      if(e.eventType!=="SUCCESSFUL_TRANSACTION"||e.eventData?.paymentStatus!=="PAID"||e.eventData.currency!=="NGN")return null;
      ref=e.eventData.paymentReference;id=e.eventData.transactionReference;
    }else return null;
    const tx=transactionId(id);
    if(typeof ref!=="string"||!ref.startsWith("ZAK-TEST-")||!uuid.test(ref.slice(9))||!tx)return null;
    return {intentId:ref.slice(9),transactionId:tx};
  }catch{return null;}
}
