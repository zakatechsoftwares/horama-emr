// Isolated inpatient admission and ward observation candidate.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createInpatient(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function id(v){return text(v,128);}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid inpatient fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Inpatient permission denied");if(c==="P0002")throw new CloudError(404,"Eligible inpatient record not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid inpatient input");if(c==="23505")throw new CloudError(409,"Admission or bed conflict");}throw e;}}
 return Object.freeze({
 request(auth,enc,d){return ctx.run(auth,tx=>{shape(d,["wardId","diagnosis"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.request_admission(${id(enc)},${id(d.wardId)},${text(d.diagnosis,2000)}) AS result`);});},
 list(auth){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.ward_worklist() AS result`));},
 beds(auth,ward){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.available_ward_beds(${id(ward)}) AS result`));},
 allocate(auth,admission,d){return ctx.run(auth,tx=>{shape(d,["bedId"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.allocate_admission_bed(${id(admission)},${id(d.bedId)}) AS result`);});},
 vitals(auth,admission,d){return ctx.run(auth,tx=>{
  shape(d,["systolic","diastolic","pulse","respiratoryRate","temperature","spo2","note"]);
  for(const k of ["systolic","diastolic","pulse","respiratoryRate"])if(!Number.isInteger(d[k])||d[k]<1||d[k]>350)throw new CloudError(400,"Invalid integer observation");
  for(const k of ["temperature","spo2"])if(typeof d[k]!=="number"||!Number.isFinite(d[k]))throw new CloudError(400,"Invalid observation");
  if(typeof d.note!=="string"||d.note.length>4000)throw new CloudError(400,"Invalid note");
  return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_inpatient_vitals(${id(admission)},${d.systolic}::int,${d.diastolic}::int,${d.pulse}::int,${d.respiratoryRate}::int,${d.temperature}::numeric,${d.spo2}::numeric,${d.note}) AS result`);
 });},
 readVitals(auth,admission){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_inpatient_vitals(${id(admission)}) AS result`));}
 });
}
module.exports={createInpatient};
