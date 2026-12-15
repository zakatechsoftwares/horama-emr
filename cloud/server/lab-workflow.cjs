// Isolated laboratory operations. No live notification or clinical deployment.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createLabWorkflow(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid laboratory field");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Unexpected laboratory field");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Laboratory permission denied");if(c==="P0002")throw new CloudError(404,"Eligible laboratory record not found");if(c==="22023")throw new CloudError(400,"Invalid laboratory input");if(c==="23505")throw new CloudError(409,"Laboratory conflict");}throw e;}}
 return Object.freeze({
 list(auth){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.lab_worklist() AS result`));},
 collect(auth,id,v){return ctx.run(auth,tx=>{shape(v,["specimenType","specimenSource"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.collect_lab_specimen(${text(id,128)},${text(v.specimenType,120)},${text(v.specimenSource,120)}) AS result`);});},
 enter(auth,id,v){return ctx.run(auth,tx=>{shape(v,["result","method","critical"]);if(typeof v.critical!=="boolean")throw new CloudError(400,"Explicit critical-result flag required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.enter_lab_result(${text(id,128)},${text(v.result,12000)},${text(v.method,200)},${v.critical}::boolean) AS result`);});},
 review(auth,id){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.lab_review_result(${text(id,128)}) AS result`));},
 verify(auth,id,v){return ctx.run(auth,tx=>{shape(v,["reviewedResult"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.verify_lab_result(${text(id,128)},${text(v.reviewedResult,12000)}) AS result`);});},
 read(auth,id){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_verified_lab_result(${text(id,128)}) AS result`));}
 });
}
module.exports={createLabWorkflow};
