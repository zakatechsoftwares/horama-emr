const {createHash,createHmac}=require("node:crypto");
const {CloudError}=require("./tenant-context.cjs");
const sha256=value=>createHash("sha256").update(value).digest("hex");
const hmac=(key,value)=>createHmac("sha256",key).update(value).digest();
const MAX=26214400;
function createObjectStorage(env,{fetchImpl=fetch,clock=()=>new Date()}={}){
 const {CLOUD_IMAGE_BUCKET:bucket,CLOUD_IMAGE_ENDPOINT:endpoint,CLOUD_IMAGE_REGION:region,
  CLOUD_IMAGE_ACCESS_KEY_ID:accessKey,CLOUD_IMAGE_SECRET_ACCESS_KEY:secret}=env;
 if(![bucket,endpoint,region,accessKey,secret].some(Boolean))return null;
 const base=new URL(endpoint);
 if(!/^cloud-imaging-staging-[a-z0-9-]+$/.test(bucket||"")||base.protocol!=="https:"||
    !/^[a-z0-9-]+\.storageapi\.dev$/.test(base.host)||base.username||base.password||
    base.pathname!=="/"||base.search||base.hash||!/^[a-z0-9-]+$/.test(region||"")||!accessKey||!secret){
  throw Error("Invalid Cloud imaging bucket configuration");
 }
 base.hostname=bucket+"."+base.hostname;
 async function request(method,key,data,consume){
  if(!/^imaging\/v1\/[0-9a-f-]{36}$/.test(key||""))throw new CloudError(503,"Invalid image storage reference");
  const dayTime=clock().toISOString().replace(/[-:]|\.\d{3}/g,""),day=dayTime.slice(0,8);
  const url=new URL("/"+key,base),scope=day+"/"+region+"/s3/aws4_request";
  const digest=sha256(data??""),signed="host;x-amz-content-sha256;x-amz-date";
  const canonical=[method,url.pathname,"","host:"+url.host+"\nx-amz-content-sha256:"+digest+"\nx-amz-date:"+dayTime+"\n",signed,digest].join("\n");
  const signingKey=hmac(hmac(hmac(hmac("AWS4"+secret,day),region),"s3"),"aws4_request");
  const signature=hmac(signingKey,["AWS4-HMAC-SHA256",dayTime,scope,sha256(canonical)].join("\n")).toString("hex");
  try{
   const r=await fetchImpl(url,{method,redirect:"error",signal:AbortSignal.timeout(15000),headers:{
    authorization:"AWS4-HMAC-SHA256 Credential="+accessKey+"/"+scope+", SignedHeaders="+signed+", Signature="+signature,
    "x-amz-content-sha256":digest,"x-amz-date":dayTime,
    ...(method==="PUT"?{"Content-Type":"application/octet-stream"}:{})
   },...(data?{body:data}:{})});
   if(!r.ok){await r.body?.cancel().catch(()=>{});throw Error("Bucket response rejected");}
   return await consume(r);
  }catch{throw new CloudError(503,"Image storage temporarily unavailable");}
 }
 return Object.freeze({
  put(key,bytes){return request("PUT",key,bytes,async r=>{await r.body?.cancel()});},
  get(key,size,sha){
   if(!Number.isInteger(size)||size<1||size>MAX||!/^[a-f0-9]{64}$/.test(sha||""))throw new CloudError(503,"Invalid stored image metadata");
   return request("GET",key,null,async r=>{
    const reader=r.body.getReader(),chunks=[];let count=0;
    try{
     for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      count+=value.length;
      if(count>size)throw Error("Image is larger than expected");
      chunks.push(value);
     }
    }finally{await reader.cancel().catch(()=>{});}
    const bytes=Buffer.concat(chunks,count);
    if(count!==size||sha256(bytes)!==sha)throw Error("Image integrity check failed");
    return bytes;
   });
  }
 });
}
module.exports={createObjectStorage,sha256};
