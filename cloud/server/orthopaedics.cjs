const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createOrthopaedics(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Invalid documentation");const s=JSON.stringify(v);if(Buffer.byteLength(s)>16000)throw new CloudError(400,"Documentation too large");return s;}
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Orthopaedic permission denied");if(c==="P0002")throw new CloudError(404,"Orthopaedic record not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid Orthopaedic documentation");if(c==="23505")throw new CloudError(409,"Orthopaedic record conflict");}throw e;}}
 function instant(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw new CloudError(400,"Explicit injury time with timezone required");return v;}
 return Object.freeze({
 followup(auth,f,e,d,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.followup_native_fracture(${field(f,128)},${field(e,128)},${json(d)}::jsonb,${uuid(r)}::uuid) AS result`));},
 followups(auth,f){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_fracture_followups(${field(f,128)}) AS result`));},
 refer(auth,e,t,d,until,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.refer_native_physio(${field(e,128)},${field(t,128)},${json(d)}::jsonb,${field(until,10)}::date,${uuid(r)}::uuid) AS result`));},
 session(auth,f,d,at,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_native_physio_session(${field(f,128)},${json(d)}::jsonb,${instant(at)}::timestamptz,${uuid(r)}::uuid) AS result`));},
 physio(auth,f){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_native_physio(${field(f,128)}) AS result`));},
 fracture(auth,e,d,at,req){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.chart_native_fracture(${field(e,128)},${json(d)}::jsonb,${instant(at)}::timestamptz,${uuid(req)}::uuid) AS result`));},
 assess(auth,e,d,req){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_native_ortho_assessment(${field(e,128)},${json(d)}::jsonb,${uuid(req)}::uuid) AS result`));},
 read(auth,e){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_native_ortho(${field(e,128)}) AS result`));}
 });
}
module.exports={createOrthopaedics};
