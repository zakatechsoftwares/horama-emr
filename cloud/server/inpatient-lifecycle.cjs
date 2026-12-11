// Isolated inpatient administrative handover and uncomplicated discharge.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createInpatientLifecycle(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function id(v){return text(v,128);}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid lifecycle fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Lifecycle permission denied");if(c==="P0002")throw new CloudError(404,"Eligible admission not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid lifecycle input");if(c==="23505")throw new CloudError(409,"Handover or discharge conflict");}throw e;}}
 return Object.freeze({
 requestMove(auth,a,d){return ctx.run(auth,tx=>{shape(d,["wardId","reason"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.request_ward_move(${id(a)},${id(d.wardId)},${text(d.reason,2000)}) AS result`);});},
 moves(auth){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.pending_ward_moves() AS result`));},
 completeMove(auth,m,d){return ctx.run(auth,tx=>{shape(d,["bedId","handoverConfirmed"]);if(d.handoverConfirmed!==true)throw new CloudError(400,"Actual handover and source bed readiness confirmation required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.complete_ward_move(${id(m)},${id(d.bedId)},${d.handoverConfirmed}::boolean) AS result`);});},
 requestDischarge(auth,a,d){return ctx.run(auth,tx=>{shape(d,["finalDiagnosis","summary"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.request_discharge(${id(a)},${text(d.finalDiagnosis,2000)},${text(d.summary,12000)}) AS result`);});},
 checkout(auth,a,d){return ctx.run(auth,tx=>{shape(d,["departureAndBedReady"]);if(d.departureAndBedReady!==true)throw new CloudError(400,"Departure and bed readiness confirmation required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.checkout_discharge(${id(a)},${d.departureAndBedReady}::boolean) AS result`);});},
 summary(auth,a){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_discharge_summary(${id(a)}) AS result`));}
 });
}
module.exports={createInpatientLifecycle};
