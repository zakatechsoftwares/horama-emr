const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createNewbornObservations(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid outcome");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Observation permission denied");if(c==="P0002")throw new CloudError(404,"Assigned newborn not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid observation");if(c==="23505")throw new CloudError(409,"Observation conflict");}throw e;}}
 return Object.freeze({
 record(auth,o,at,d,r){return ctx.run(auth,tx=>{if(typeof at!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)||!Number.isFinite(Date.parse(at))||!d||typeof d!=="object"||Array.isArray(d)||typeof r!=="string"||!UUID.test(r))throw new CloudError(400,"Explicit observation time and request required");const s=JSON.stringify(d);if(Buffer.byteLength(s)>20000)throw new CloudError(400,"Observation too large");return run(()=>tx.$queryRaw`SELECT cloud_emr.record_newborn_observation(${id(o)},${at}::timestamptz,${s}::jsonb,${r}::uuid) AS result`);});},
 read(auth,o){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_newborn_observations(${id(o)}) AS result`));}
 });
}
module.exports={createNewbornObservations};
