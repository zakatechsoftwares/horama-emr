import {createHash} from "node:crypto";
import {Secret,TOTP} from "otpauth";
import type {Prisma} from "@prisma/client";

// Provision privately per hospital and actor. Never expose enrollment material to the API.
function provisioned(hospital:string,actor:string){
  try{
    const factors:unknown=JSON.parse(process.env.CLOUD_MERCHANT_FACTORS||"[]");
    if(!Array.isArray(factors))return null;
    const rows=factors.filter(f=>f.hospitalId===hospital&&f.actorId===actor);
    if(rows.length!==1)return null;
    const key=rows[0].base32;
    if(typeof key!=="string"||!/^[A-Z2-7]{32}$/.test(key)||factors.filter(f=>f.base32===key).length!==1)return null;
    return {key,binding:createHash("sha256").update(JSON.stringify([hospital,actor,key])).digest("hex")};
  }catch{return null;}
}

export function merchantCounter(hospital:string,actor:string,token:unknown,now=Date.now()):number|null {
  if(typeof token!=="string"||!/^\d{6}$/.test(token))return null;
  const factor=provisioned(hospital,actor);
  if(!factor)return null;
  try{
    const {key}=factor;
    const totp=new TOTP({secret:Secret.fromBase32(key),period:30,digits:6});
    if(totp.validate({token,timestamp:now,window:0})!==0)return null;
    return Math.floor(now/30000);
  }catch{return null;}
}

export async function enrollmentState(tx:Prisma.TransactionClient,hospital:string,actor:string){
  const factor=provisioned(hospital,actor);
  if(!factor)return "UNAVAILABLE";
  const [row]=await tx.$queryRaw<{active:boolean}[]>`SELECT factor_binding=${factor.binding} AS active
    FROM cloud_core.horama_merchant_reconfirm_limits WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}`;
  return row?.active?"ACTIVE":"PENDING";
}

export async function consumeMerchantCode(tx:Prisma.TransactionClient,hospital:string,actor:string,token:unknown,activate=false){
  const factor=provisioned(hospital,actor);
  const counter=merchantCounter(hospital,actor,token);
  if(!factor||counter===null)return false;
  if(activate)return (await tx.$executeRaw`UPDATE cloud_core.horama_merchant_reconfirm_limits
    SET last_factor_counter=${counter},factor_binding=${factor.binding},enrolled_at=clock_timestamp()
    WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}
    AND factor_binding IS DISTINCT FROM ${factor.binding} AND last_factor_counter<${counter}`)===1;
  return (await tx.$executeRaw`UPDATE cloud_core.horama_merchant_reconfirm_limits
    SET last_factor_counter=${counter} WHERE hospital_id=${hospital}::uuid AND actor_id=${actor}
    AND factor_binding=${factor.binding} AND last_factor_counter<${counter}`)===1;
}
