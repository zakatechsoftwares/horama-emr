import {decryptMerchantSecret,encryptMerchantSecret,factorKey} from "./cloudMerchantCredentials";
import {createHash,createHmac,randomInt,timingSafeEqual} from "node:crypto";
import {Secret,TOTP} from "otpauth";
import type {Prisma} from "@prisma/client";


async function provisioned(tx:Prisma.TransactionClient,hospital:string,actor:string){
  const [row]=await tx.$queryRaw<{ciphertext:string,binding:string}[]>`SELECT ciphertext,binding
    FROM cloud_core.merchant_factors WHERE hospital_id=${hospital}::uuid AND actor_id=${actor} FOR SHARE`;
  if(!row)return null;
  try{return {binding:row.binding,key:decryptMerchantSecret(factorKey(),hospital,actor+":"+row.binding,row.ciphertext,"factor")};}
  catch{return null;}
}
export async function activeBinding(tx:Prisma.TransactionClient,hospital:string,actor:string){
  const [row]=await tx.$queryRaw<{binding:string}[]>`SELECT binding FROM cloud_core.merchant_factors f
    JOIN cloud_core.horama_merchant_reconfirm_limits l USING(hospital_id,actor_id)
    WHERE hospital_id=${hospital}::uuid AND actor_id=${actor} AND f.binding=l.factor_binding FOR SHARE`;
  return row?.binding;
}

function merchantCounter(key:string,token:unknown,now=Date.now()){
  if(typeof token!=="string"||!/^\d{6}$/.test(token))return null;
  try{
    const totp=new TOTP({secret:Secret.fromBase32(key),period:30,digits:6});
    if(totp.validate({token,timestamp:now,window:0})!==0)return null;
    return Math.floor(now/30000);
  }catch{return null;}
}

/** Issue an administrator's first authenticator. Returns null if one already exists. The seed is shown once. */
export async function issueFirstFactor(tx:Prisma.TransactionClient,hospital:string,actor:string,label:string){
  const seed=new Secret({size:20}).base32;
  const binding=createHash("sha256").update(seed).digest("hex");
  const cipher=encryptMerchantSecret(factorKey(),hospital,actor+":"+binding,seed,"factor");
  const [row]=await tx.$queryRaw<{ok:boolean}[]>`SELECT cloud_core.enroll_first_merchant_factor(${actor},${binding},${cipher}) AS ok`;
  if(!row?.ok)return null;
  const uri=new TOTP({issuer:"Zakatech EMR Cloud",label:label.slice(0,80),secret:Secret.fromBase32(seed),period:30,digits:6}).toString();
  return {uri,secret:seed};
}
/** Which change an emailed code may confirm. A code for one cannot be used for another (review C5). */
export const EMAIL_OPERATIONS=["verify","disconnect","webhooks","revoke","intents","simulate","resolve","recover","returns"] as const;
export type EmailOperation=typeof EMAIL_OPERATIONS[number];
export type EmailBinding={operation:EmailOperation;passwordHash:string;email:string};
// Server-keyed verifier bound to hospital, administrator, operation, the current password and the recipient.
// A password reset or recovery, or a different email address, makes an outstanding code useless.
function emailHash(hospital:string,actor:string,code:string,b:EmailBinding){
  let key:Buffer;
  try{key=factorKey();}catch{key=Buffer.from(process.env.JWT_SECRET||"","utf8");}
  if(!key.length)throw new Error("Email code key unavailable");
  const pw=createHash("sha256").update(b.passwordHash).digest("hex");
  return createHmac("sha256",key).update(JSON.stringify(["zakatech:merchant-email:v2",hospital,actor,code,b.operation,pw,b.email.toLowerCase()])).digest("hex");
}
/** A fresh 6-digit emailed code, at most one a minute. Returns null while the previous one is under a minute old. */
export async function issueEmailCode(tx:Prisma.TransactionClient,hospital:string,actor:string,binding:EmailBinding){
  const code=String(randomInt(0,1000000)).padStart(6,"0"),hash=emailHash(hospital,actor,code,binding);
  const n=await tx.$executeRaw`INSERT INTO cloud_core.merchant_email_codes(hospital_id,actor_id,code_hash,expires_at)
    VALUES(${hospital}::uuid,${actor},${hash},clock_timestamp()+interval '10 minutes')
    ON CONFLICT(hospital_id,actor_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,created_at=clock_timestamp(),
      expires_at=EXCLUDED.expires_at,attempts=0,used_at=NULL
    WHERE merchant_email_codes.created_at<clock_timestamp()-interval '1 minute'`;
  return n===1?code:null;
}
/** Use an emailed code once. Every try counts, right or wrong. */
export async function consumeEmailCode(tx:Prisma.TransactionClient,hospital:string,actor:string,token:unknown,binding:EmailBinding){
  if(typeof token!=="string"||!/^\d{6}$/.test(token))return false;
  const [row]=await tx.$queryRaw<{code_hash:string}[]>`UPDATE cloud_core.merchant_email_codes SET attempts=attempts+1
    WHERE hospital_id=${hospital}::uuid AND actor_id=${actor} AND used_at IS NULL AND expires_at>clock_timestamp() AND attempts<5
    RETURNING code_hash`;
  if(!row)return false;
  const ok=timingSafeEqual(Buffer.from(row.code_hash,"hex"),Buffer.from(emailHash(hospital,actor,token,binding),"hex"));
  if(ok)await tx.$executeRaw`UPDATE cloud_core.merchant_email_codes SET used_at=clock_timestamp()
    WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}`;
  return ok;
}
export async function enrollmentState(tx:Prisma.TransactionClient,hospital:string,actor:string){
  const factor=await provisioned(tx,hospital,actor);
  if(!factor)return "UNAVAILABLE";
  const [row]=await tx.$queryRaw<{active:boolean}[]>`SELECT factor_binding=${factor.binding} AS active
    FROM cloud_core.horama_merchant_reconfirm_limits WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}`;
  return row?.active?"ACTIVE":"PENDING";
}

export async function consumeMerchantCode(tx:Prisma.TransactionClient,hospital:string,actor:string,token:unknown,activate=false){
  const factor=await provisioned(tx,hospital,actor);
  const counter=factor?merchantCounter(factor.key,token):null;
  if(!factor||counter===null)return false;
  if(activate)return (await tx.$executeRaw`UPDATE cloud_core.horama_merchant_reconfirm_limits
    SET last_factor_counter=${counter},factor_binding=${factor.binding},enrolled_at=clock_timestamp()
    WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}
    AND factor_binding IS DISTINCT FROM ${factor.binding} AND last_factor_counter<${counter}`)===1;
  return (await tx.$executeRaw`UPDATE cloud_core.horama_merchant_reconfirm_limits
    SET last_factor_counter=${counter} WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}
    AND factor_binding=${factor.binding} AND last_factor_counter<${counter}`)===1;
}

// Only the privately issued TEST administrator factor can be used by this route.
// Recovery does not activate a pending factor or change its payment permissions.
export async function consumeRecoveryPair(tx:Prisma.TransactionClient,hospital:string,actor:string,first:string,second:string){
  const factor=await provisioned(tx,hospital,actor);
  if(!factor||first===second)return false;
  const now=Date.now();
  const previous=merchantCounter(factor.key,first,now-30000);
  const current=merchantCounter(factor.key,second,now);
  if(previous===null||current===null||current!==previous+1)return false;
  return (await tx.$executeRaw`UPDATE cloud_core.horama_merchant_reconfirm_limits
    SET last_factor_counter=${current}
    WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}
      AND (factor_binding IS NULL OR factor_binding=${factor.binding})
      AND last_factor_counter<${previous}`)===1;
}
