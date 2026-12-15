const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createNativeAnaestheticLog(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid case");return v;}
 function args(d,at,request){if(!d||typeof d!=="object"||Array.isArray(d)||typeof at!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)||!Number.isFinite(Date.parse(at))||typeof request!=="string"||!UUID.test(request))throw new CloudError(400,"Explicit event time and request UUID required");const s=JSON.stringify(d);if(Buffer.byteLength(s)>10000)throw new CloudError(400,"Documentation too large");return s;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Anaesthesia permission denied");if(c==="P0002")throw new CloudError(404,"Assigned case not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid documentation");if(c==="23505")throw new CloudError(409,"Anaesthesia documentation conflict");}throw e;}}
 return Object.freeze({
 observe(auth,c,d,at,request){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_intraop_observation(${id(c)},${args(d,at,request)}::jsonb,${at}::timestamptz,${request}::uuid) AS result`));},
 event(auth,c,d,at,request){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_native_anaesthetic_event(${id(c)},${args(d,at,request)}::jsonb,${at}::timestamptz,${request}::uuid) AS result`));},
 read(auth,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_native_anaesthetic_log(${id(c)}) AS result`));}
 });
}
module.exports={createNativeAnaestheticLog};
