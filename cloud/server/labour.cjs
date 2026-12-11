// Isolated labour documentation. Not a clinical alert engine.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createLabour(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function id(v){return text(v,128);}
 function date(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw new CloudError(400,"Explicit timezone-qualified time required");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid labour fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Labour permission denied");if(c==="P0002")throw new CloudError(404,"Eligible labour record not found");if(["22023","22003","22007","22008","22P02","22001"].includes(c))throw new CloudError(400,"Invalid clinical documentation");if(c==="23505")throw new CloudError(409,"Duplicate or conflicting record");}throw e;}}
 return Object.freeze({
 start(auth,a,d){return ctx.run(auth,tx=>{shape(d,["bookingId","onsetAt","activeAt","onsetType","parity","riskFactors","fetusCount"]);if(!Number.isInteger(d.fetusCount)||d.fetusCount<1||d.fetusCount>20||(d.riskFactors!=null&&(typeof d.riskFactors!=="string"||d.riskFactors.length>12000)))throw new CloudError(400,"Explicit fetus count and valid risk note required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.start_labour(${id(a)},${id(d.bookingId)},${date(d.onsetAt)}::timestamptz,${date(d.activeAt)}::timestamptz,${text(d.onsetType,50)},${text(d.parity,20)},${d.riskFactors??null}::text,${d.fetusCount}::int) AS result`);});},
 observe(auth,r,d){return ctx.run(auth,tx=>{shape(d,["observationAt","findings","fetuses","requestId"]);if(!d.findings||typeof d.findings!=="object"||Array.isArray(d.findings)||typeof d.requestId!=="string"||!UUID.test(d.requestId))throw new CloudError(400,"Explicit observations required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_labour_observation(${id(r)},${date(d.observationAt)}::timestamptz,${JSON.stringify(d.findings)}::jsonb,${JSON.stringify(d.fetuses??null)}::jsonb,${d.requestId}::uuid) AS result`);});},
 deliver(auth,r,babies){return ctx.run(auth,tx=>{if(!Array.isArray(babies)||babies.length<1||babies.length>20)throw new CloudError(400,"Explicit outcomes required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_labour_delivery(${id(r)},${JSON.stringify(babies)}::jsonb) AS result`);});},
 read(auth,r){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_labour(${id(r)}) AS result`));}
 });
}
module.exports={createLabour};
