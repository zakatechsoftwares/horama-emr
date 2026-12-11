const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createNativeAnaesthesia(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid case");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Documentation object required");const s=JSON.stringify(v);if(Buffer.byteLength(s)>10000)throw new CloudError(400,"Documentation too large");return s;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Theatre permission denied");if(c==="P0002")throw new CloudError(404,"Assigned case not found");if(["22023","22P02","23514"].includes(c))throw new CloudError(400,"Invalid documentation");if(c==="23505")throw new CloudError(409,"Theatre stage conflict");}throw e;}}
 return Object.freeze({
 start(auth,c,d){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_native_anaesthesia_start(${id(c)},${json(d)}::jsonb) AS result`));},
 timeOut(auth,c,d){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.native_theatre_time_out(${id(c)},${json(d)}::jsonb) AS result`));}
 });
}
module.exports={createNativeAnaesthesia};
