const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createLCGShadow(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"LCG permission denied");if(c==="P0002")throw new CloudError(404,"Assigned record not found");if(["22023","22003","22P02","23514"].includes(c))throw new CloudError(400,"Invalid documentation");if(c==="23505")throw new CloudError(409,"Review conflict");}throw e;}}
 return Object.freeze({
 evaluate(auth,o){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.evaluate_lcg_shadow(${field(o,128)}) AS result`));},
 review(auth,a,assessment,action,escalated){return ctx.run(auth,tx=>{if(typeof escalated!=="boolean")throw new CloudError(400,"Explicit escalation attestation required");return run(()=>tx.$queryRaw`SELECT cloud_emr.review_lcg_shadow(${field(a,128)},${field(assessment,12000)},${field(action,12000)},${escalated}::boolean) AS result`);});},
 read(auth,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_lcg_shadow(${field(r,128)}) AS result`));}
 });
}
module.exports={createLCGShadow};
