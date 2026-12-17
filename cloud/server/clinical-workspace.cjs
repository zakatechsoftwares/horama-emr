const {createTenantContext,CloudError}=require("./tenant-context.cjs");
const {createFrontDesk}=require("./front-desk.cjs");
const {createClinicalWorkflow}=require("./clinical-workflow.cjs");
function createClinicalWorkspace(db,options){
 const ctx=createTenantContext(db,options),desk=createFrontDesk(db,options),clinical=createClinicalWorkflow(db,options);
 async function run(fn){try{return await fn();}catch(e){if(e instanceof CloudError)throw e;const status=({"42501":403,"22023":400,"23505":409,"P0002":404})[String(e.meta?.code||"")]||(e?.code==="P2028"?503:undefined);/* P2028: no pooled connection in time, busy and retryable */if(!status)console.error("[clinical-workspace] unexpected error category "+String(e?.code||e?.meta?.code||e?.name||"unknown").replace(/[^A-Za-z0-9_]/g,"").slice(0,40));throw new CloudError(status||500,"Clinical workspace request rejected");}}
 return Object.freeze({
  department:require("./departments.cjs").departments(db,options),
  read(auth,number=null){return run(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.read_clinical_workspace(${number}::text) AS result`)[0].result));},
  matches:(a,f,l)=>run(()=>desk.matches(a,f,l)),register:(a,d,k,c)=>run(()=>desk.register(a,d,k,c)),checkIn:(a,d)=>run(()=>desk.checkIn(a,d)),
  triage:(a,id,d)=>run(()=>clinical.triage(a,id,d)),start:(a,id)=>run(()=>clinical.start(a,id)),
  draft:(a,id,d)=>run(()=>clinical.save(a,id,d)),encounter:(a,id)=>run(()=>clinical.read(a,id))
 });
}
module.exports={createClinicalWorkspace};
