// WhatsApp outbox for Zakatech EMR Cloud. Access tokens are encrypted with AES-256-GCM under a key derived from the
// tenant secret (HKDF, purpose-bound) and never returned to browsers. Sending happens only when CLOUD_WHATSAPP_SEND=on;
// otherwise messages are marked NOT_SENT_STAGING. Text messages only (WhatsApp Cloud API).
const {createTenantContext,CloudError}=require("./tenant-context.cjs");
const crypto=require("node:crypto");
function keyFrom(secret){return Buffer.from(crypto.hkdfSync("sha256",Buffer.from(String(secret)),Buffer.from("zakatech-cloud"),Buffer.from("whatsapp-token-v1"),32));}
function encrypt(token,secret){const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",keyFrom(secret),iv);const data=Buffer.concat([c.update(String(token),"utf8"),c.final()]);return "v1."+iv.toString("base64")+"."+c.getAuthTag().toString("base64")+"."+data.toString("base64");}
function decrypt(blob,secret){const [v,iv,tag,data]=String(blob).split(".");if(v!=="v1")throw Error("Unknown token format");const d=crypto.createDecipheriv("aes-256-gcm",keyFrom(secret),Buffer.from(iv,"base64"));d.setAuthTag(Buffer.from(tag,"base64"));return Buffer.concat([d.update(Buffer.from(data,"base64")),d.final()]).toString("utf8");}
const CLIENT_TASKS=new Set(["settings.read","settings.save","queue","reminders.queue","outbox","cancel","send"]);
function createMessaging(db,options,{fetchImpl=globalThis.fetch,env=process.env}={}){
 const ctx=createTenantContext(db,options),secret=options.secret;
 const call=(auth,task,data,key)=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.messaging(${task}::text,${JSON.stringify(data)}::jsonb,${key}::uuid) AS result`)[0].result);
 async function deliver(auth,messageId){
  const batch=await call(auth,"dispatch",messageId?{messageId}:{},null);
  const live=env.CLOUD_WHATSAPP_SEND==="on"&&batch.enabled&&batch.tokenCiphertext&&batch.phoneNumberId;
  const results=[];
  for(const m of batch.messages){
   if(!live){results.push(await call(auth,"mark",{messageId:m.messageId,status:"NOT_SENT_STAGING",error:env.CLOUD_WHATSAPP_SEND==="on"?"WhatsApp not configured or disabled for this hospital":"Sending disabled in this environment"},null));continue;}
   try{
    const token=decrypt(batch.tokenCiphertext,secret);
    const r=await fetchImpl("https://graph.facebook.com/v19.0/"+encodeURIComponent(batch.phoneNumberId)+"/messages",{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:m.to,type:"text",text:{preview_url:false,body:m.body}}),signal:AbortSignal.timeout(15000)});
    const body=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(body?.error?.message||("HTTP "+r.status));
    results.push(await call(auth,"mark",{messageId:m.messageId,status:"SENT",providerMessageId:body?.messages?.[0]?.id||null},null));
   }catch(e){results.push(await call(auth,"mark",{messageId:m.messageId,status:"FAILED",error:String(e.message||e).slice(0,400)},null));}
  }
  return results;
 }
 return Object.freeze({
  async handle(auth,task,data,key){
   if(!CLIENT_TASKS.has(task))throw new CloudError(400,"Unsupported messaging task");
   if(task==="settings.save"){
    const {token,...rest}=data;if(token!==undefined&&(typeof token!=="string"||token.length<20||token.length>1000))throw new CloudError(400,"Invalid token");
    return call(auth,"settings.save",{...rest,tokenCiphertext:token?encrypt(token,secret):null},key);
   }
   if(task==="send")return {results:await deliver(auth,data.messageId||null)};
   const out=await call(auth,task,data,key);
   if(task==="queue"&&out?.messageId){const [r]=await deliver(auth,out.messageId);return {...out,status:r?.status||"QUEUED"};}
   if(task==="reminders.queue"&&out?.queued>0)return {...out,results:await deliver(auth,null)};
   return out;
  },
 });
}
module.exports={createMessaging,encrypt,decrypt};
