// Disposable completed-course reconciliation; not a prescription or pharmacy returns API.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createDischargeReconciliation(db,options){
 const ctx=createTenantContext(db,options);
 function txt(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid reconciliation fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Reconciliation permission denied");if(c==="P0002")throw new CloudError(404,"Eligible admission not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid reconciliation input");if(c==="23505")throw new CloudError(409,"Unresolved medication or custody discrepancy");}throw e;}}
 return Object.freeze({
 request(auth,a,d){return ctx.run(auth,tx=>{shape(d,["finalDiagnosis","summary","plans"]);if(!Array.isArray(d.plans)||d.plans.length<1||d.plans.length>100)throw new CloudError(400,"Explicit medication plans required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.request_reconciled_discharge(${txt(a,128)},${txt(d.finalDiagnosis,2000)},${txt(d.summary,12000)},${JSON.stringify(d.plans)}::jsonb) AS result`);});},
 custody(auth,a,d){return ctx.run(auth,tx=>{shape(d,["counts","note"]);if(!Array.isArray(d.counts)||d.counts.length<1||d.counts.length>1000)throw new CloudError(400,"Explicit physical batch counts required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.confirm_discharge_custody(${txt(a,128)},${JSON.stringify(d.counts)}::jsonb,${txt(d.note,4000)}) AS result`);});}
 });
}
module.exports={createDischargeReconciliation};
