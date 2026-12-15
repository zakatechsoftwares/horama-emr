const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createTheatreNative(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Theatre permission denied");if(c==="P0002")throw new CloudError(404,"Assigned case not found");if(["22023","22003","22P02","23514"].includes(c))throw new CloudError(400,"Invalid clinical field");if(c==="23505")throw new CloudError(409,"Theatre reconciliation conflict");}throw e;}}
 return Object.freeze({
 cancel(auth,c,reason){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.cancel_theatre(${field(c,128)},${field(reason,2000)}) AS result`));},
 observe(auth,c,data,requestId){return ctx.run(auth,tx=>{if(!data||typeof data!=="object"||Array.isArray(data)||typeof requestId!=="string"||!UUID.test(requestId))throw new CloudError(400,"Invalid observation input");const json=JSON.stringify(data);if(Buffer.byteLength(json)>10000)throw new CloudError(400,"Observation too large");return run(()=>tx.$queryRaw`SELECT cloud_emr.record_preop_observation(${field(c,128)},${json}::jsonb,${requestId}::uuid) AS result`);});},
 observations(auth,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_preop_observations(${field(c,128)}) AS result`));}
 });
}
module.exports={createTheatreNative};
