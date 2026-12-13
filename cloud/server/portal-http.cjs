// Cookie-only same-origin HTTP adapter. Never return backend bearer tokens.
const {randomUUID}=require("node:crypto");
function createPortalHttp({readToken,getPortal,getClinical,getImaging,origin}){
 const expected=new URL(origin).origin;
 const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 async function authorized(req){
  if(req.headers.has("authorization"))throw Object.assign(Error("Cookie session required"),{status:401});
  const t=await readToken(req);
  if(typeof t?.cloudAccessToken!=="string"||!Number.isInteger(t.cloudExpiresAt)||t.cloudExpiresAt<=Math.floor(Date.now()/1000))throw Object.assign(Error("Sign-in required"),{status:401});
  return {authorization:"Bearer "+t.cloudAccessToken,hospitalId:req.headers.get("x-hospital-id")};
 }
 async function wrap(fn){try{return await fn();}catch(e){return json({error:"Hospital portal request rejected"},[400,401,403,404,409,413,415,503].includes(e.status)?e.status:500);}}
 async function body(req,limit=65536,sameOrigin=true){
  if(sameOrigin&&(req.headers.get("origin")!==expected||req.headers.get("sec-fetch-site")==="cross-site"))throw Object.assign(Error("Origin rejected"),{status:403});
  if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")throw Object.assign(Error("JSON required"),{status:415});
  if(!req.body)throw Object.assign(Error("Body required"),{status:400});
  const reader=req.body.getReader();let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Object.assign(Error("Body too large"),{status:413});chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  try{const x=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(!x||Array.isArray(x)||typeof x!=="object")throw Error();return x;}catch{throw Object.assign(Error("Malformed body"),{status:400});}
 }
 const IMAGE_BODY=36*1024*1024;
 function binary(f){return new Response(f.data,{status:200,headers:{"Content-Type":f.mime,"Content-Disposition":"inline; filename=\""+f.filename.replace(/[^\w.\- ]/g,"_")+"\"","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}});}
 return Object.freeze({
  imagingUpload(req){return wrap(async()=>{const auth=await authorized(req),x=await body(req,IMAGE_BODY);if(typeof x.key!=="string"||!/^[a-f0-9-]{36}$/.test(x.key))return json({error:"Request key required"},400);return json(await getImaging().upload(auth,x,x.key),201);});},
  imagingFile(req){return wrap(async()=>{const auth=await authorized(req),u=new URL(req.url);return binary(await getImaging().file(auth,u.searchParams.get("id"),u.searchParams.get("preview")==="1"));});},
  imagingIngest(req){return wrap(async()=>{if(req.headers.has("cookie")&&!req.headers.get("x-device-key"))return json({error:"Device key required"},401);const x=await body(req,IMAGE_BODY,false);return json(await getImaging().ingest(req.headers.get("x-device-key"),x),201);});},
  clinicalRead(req){return wrap(async()=>{const auth=await authorized(req);const url=new URL(req.url),number=url.searchParams.get("number"),enc=url.searchParams.get("encounter");if(number!==null&&enc!==null)return json({error:"One query required"},400);const svc=getClinical();return json(enc!==null?await svc.encounter(auth,enc):await svc.read(auth,number));});},
  clinicalAction(req){return wrap(async()=>{const auth=await authorized(req),x=await body(req),svc=getClinical(),keys=Object.keys(x).sort().join(",");
   if(x.action==="DEPARTMENT"&&keys==="action,key,op,values"){
    const staff=(await getPortal().hospitals(auth.authorization)).find(row=>row.id===auth.hospitalId);
    return json(await svc.department(auth,staff,x.op,x.values,x.key));
   }
   if(x.action==="MATCH"&&keys==="action,first,last")return json(await svc.matches(auth,x.first,x.last));
   if(x.action==="REGISTER"&&keys==="action,confirmed,data,key"&&typeof x.key==="string"&&typeof x.confirmed==="boolean"){
    const result=await svc.register(auth,x.data,x.key,x.confirmed);
    return json(result,result.possible||result.replayed?200:201);
   }
   if(x.action==="REGISTER"&&keys==="action,data")return json(await svc.register(auth,x.data),201);
   if(x.action==="CHECK_IN"&&keys==="action,data")return json(await svc.checkIn(auth,x.data),201);
   if(x.action==="TRIAGE"&&keys==="action,data,id")return json(await svc.triage(auth,x.id,x.data));
   if(x.action==="START"&&keys==="action,id")return json(await svc.start(auth,x.id),201);
   if(x.action==="SAVE_DRAFT"&&keys==="action,data,id")return json(await svc.draft(auth,x.id,x.data));
   return json({error:"Unsupported clinical action"},400);
  });},
  hospitals(req){return wrap(async()=>{const auth=await authorized(req);return json({hospitals:await getPortal().hospitals(auth.authorization)});});},
  overview(req){return wrap(async()=>{const auth=await authorized(req);return json(await getPortal().overview(auth));});},
  action(req){return wrap(async()=>{const auth=await authorized(req),x=await body(req),p=getPortal();
   const keys=Object.keys(x).sort().join(",");
   if(x.action==="UPDATE_PROFILE"&&keys==="action,profile,revision"&&Number.isInteger(x.revision)&&x.revision>=0&&x.revision<2147483647&&x.profile&&typeof x.profile==="object"&&!Array.isArray(x.profile))return json(await p.updateProfile(auth,x.revision,x.profile));
   if(x.action==="INVITE"&&keys==="action,email,first,last,role"&&["NURSE","RECEPTIONIST","DOCTOR","CASHIER","LAB_SCIENTIST","LAB_TECHNICIAN","PHARMACIST","PHYSIOTHERAPIST","ACCOUNTANT","RADIOLOGIST"].includes(x.role)&&[x.first,x.last,x.email].every(v=>typeof v==="string"&&v.trim()&&v.length<=254))return json(await p.invite(auth,{...x,email:x.email.toLowerCase().trim()}),201);
   if(x.action==="REISSUE"&&keys==="action,staffId"&&typeof x.staffId==="string"&&x.staffId.length>0&&x.staffId.length<=120)return json(await p.invite(auth,x),201);
   if(x.action==="SELECT_PLAN"&&keys==="action,code"&&typeof x.code==="string"&&x.code.length>0&&x.code.length<=80)return json(await p.selectPlan(auth,x.code));
   if(x.action==="STAFF_HOLD"&&Object.keys(x).sort().join(",")==="action,paused,staffId"&&typeof x.paused==="boolean"&&typeof x.staffId==="string"&&x.staffId.length>0&&x.staffId.length<=120)return json(await p.hold(auth,x.staffId,x.paused));
   if(x.action==="EXPORT"&&Object.keys(x).sort().join(",")==="action")return json(await p.export(auth,randomUUID()));
   if(x.action==="OFFBOARD_REQUEST"&&Object.keys(x).sort().join(",")==="action,confirmation,reason,reference"&&x.confirmation===true)return json(await p.request(auth,x.reason,x.reference,randomUUID()),201);
   return json({error:"Explicit supported action required"},400);
  });}
 });
}
module.exports={createPortalHttp};
