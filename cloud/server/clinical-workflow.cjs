// Isolated actual-schema workflow; not mounted in legacy EMR.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createClinicalWorkflow(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid record identifier");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid clinical fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Clinical permission denied");if(c==="P0002")throw new CloudError(404,"Clinical record not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid clinical input");if(c==="23505")throw new CloudError(409,"Clinical workflow conflict");}throw e;}}
 return Object.freeze({
 triage(auth,visit,d){return ctx.run(auth,tx=>{
  shape(d,["systolic","diastolic","pulse","respiratoryRate","temperature","spo2","weight","height"]);
  for(const k of ["systolic","diastolic","pulse","respiratoryRate"])if(!Number.isInteger(d[k])||d[k]<1||d[k]>350)throw new CloudError(400,"Invalid integer observation");
  for(const k of ["temperature","spo2"])if(typeof d[k]!=="number"||!Number.isFinite(d[k]))throw new CloudError(400,"Invalid observation");
  for(const k of ["weight","height"])if(d[k]!=null&&(typeof d[k]!=="number"||!Number.isFinite(d[k])))throw new CloudError(400,"Invalid measurement");
  return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_triage(${id(visit)},${d.systolic}::int,${d.diastolic}::int,${d.pulse}::int,${d.respiratoryRate}::int,${d.temperature}::numeric,${d.spo2}::numeric,${d.weight??null}::numeric,${d.height??null}::numeric) AS result`);
 });},
 start(auth,visit){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.start_consultation(${id(visit)}) AS result`));},
 save(auth,encounter,d){return ctx.run(auth,tx=>{shape(d,["history","plan"]);if(typeof d.history!=="string"||typeof d.plan!=="string")throw new CloudError(400,"Invalid draft");return execute(()=>tx.$queryRaw`SELECT cloud_emr.save_consultation_draft(${id(encounter)},${d.history},${d.plan}) AS result`);});},
 read(auth,encounter){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_owned_consultation(${id(encounter)}) AS result`));}
 });
}
module.exports={createClinicalWorkflow};
