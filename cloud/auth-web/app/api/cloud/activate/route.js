import {createHash} from "node:crypto";
import runtimeConfig from "../../../../lib/runtime.cjs";
import {isHospitalSlug} from "../../../../lib/hospital-sign-in.mjs";

export const runtime="nodejs";
const response=(body,status)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
export async function POST(request){
 if(request.headers.get("origin")!==new URL(process.env.NEXTAUTH_URL).origin||
  request.headers.get("content-type")?.split(";")[0]!=="application/json")return response({error:"Invalid request."},403);
 let data;
 const reader=request.body?.getReader();
 if(!reader)return response({error:"Invalid request."},400);
 try{
  const chunks=[];let size=0;
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>2048)return response({error:"Invalid request."},413);
   chunks.push(Buffer.from(value));
  }
  data=JSON.parse(Buffer.concat(chunks).toString("utf8"));
 }catch{return response({error:"Invalid request."},400);}
 finally{await reader.cancel().catch(()=>{});}
 const {token,site,password}=data||{};
 if(typeof token!=="string"||!(/^[A-Za-z0-9_-]{43}$/).test(token)||!isHospitalSlug(site)||
  typeof password!=="string"||Buffer.byteLength(password)<12||Buffer.byteLength(password)>128)
  return response({error:"Use a valid invitation and a password of 12–128 bytes."},400);
 try{
  const hash=createHash("sha256").update(token).digest("hex");
  const result=await runtimeConfig.configuration().activateStaff({hash,site,password});
  return result?response(result,200):response({error:"This invitation is expired, used, or unavailable."},400);
 }catch(error){
  if(["28000","23505"].includes(String(error.meta?.code)))return response({error:"This invitation is expired, used, or unavailable."},400);
  return response({error:"Password setup is temporarily unavailable. Try again."},503);
 }
}
