// Candidate ward rounds and measured fluid intervals only.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createWardRounds(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function id(v){return text(v,128);}
 function request(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 function date(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw new CloudError(400,"Timezone-qualified interval required");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid ward fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Ward permission denied");if(c==="P0002")throw new CloudError(404,"Eligible admission not found");if(["22023","22003","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid observation");if(c==="23505")throw new CloudError(409,"Duplicate request or overlapping interval");}throw e;}}
 return Object.freeze({
 round(auth,a,d){return ctx.run(auth,tx=>{shape(d,["intervalEvents","managementPlan","requestId"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_ward_round(${id(a)},${text(d.intervalEvents,12000)},${text(d.managementPlan,12000)},${request(d.requestId)}::uuid) AS result`);});},
 rounds(auth,a){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_ward_rounds(${id(a)}) AS result`));},
 fluid(auth,a,d){return ctx.run(auth,tx=>{shape(d,["startAt","endAt","oralFluid","ivFluid","urineOutput","drainOutput","note","requestId"]);
  for(const k of ["oralFluid","ivFluid","urineOutput","drainOutput"])if(d[k]!=null&&(!Number.isInteger(d[k])||d[k]<0||d[k]>100000))throw new CloudError(400,"Invalid measured volume");
  if(typeof d.note!=="string"||d.note.length>4000)throw new CloudError(400,"Invalid note");
  return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_fluid_interval(${id(a)},${date(d.startAt)}::timestamptz,${date(d.endAt)}::timestamptz,${d.oralFluid??null}::int,${d.ivFluid??null}::int,${d.urineOutput??null}::int,${d.drainOutput??null}::int,${d.note},${request(d.requestId)}::uuid) AS result`);
 });},
 fluids(auth,a){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_fluid_intervals(${id(a)}) AS result`));}
 });
}
module.exports={createWardRounds};
