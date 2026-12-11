const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createNativeChecklist(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid checklist field");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Checklist permission denied");if(c==="P0002")throw new CloudError(404,"Assigned case not found");if(["22023","22P02","23514"].includes(c))throw new CloudError(400,"Invalid checklist input");if(c==="23505")throw new CloudError(409,"Checklist stage conflict");}throw e;}}
 return Object.freeze({
 review(auth,c,reference,notes){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.review_theatre_paper_consent(${text(c,128)},${text(reference,250)},${text(notes,4000)}) AS result`));},
 signIn(auth,c,data){return ctx.run(auth,tx=>{if(!data||typeof data!=="object"||Array.isArray(data))throw new CloudError(400,"Checklist object required");const json=JSON.stringify(data);if(Buffer.byteLength(json)>10000)throw new CloudError(400,"Checklist too large");return run(()=>tx.$queryRaw`SELECT cloud_emr.native_theatre_sign_in(${text(c,128)},${json}::jsonb) AS result`);});},
 withdraw(auth,c,notes){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.report_theatre_withdrawal(${text(c,128)},${text(notes,4000)}) AS result`));},
 abort(auth,c,reason,confirmed){return ctx.run(auth,tx=>{if(confirmed!==true)throw new CloudError(400,"Explicit preinduction abort confirmation required");return run(()=>tx.$queryRaw`SELECT cloud_emr.abort_theatre_preinduction(${text(c,128)},${text(reason,2000)},${confirmed}::boolean) AS result`);});}
 });
}
module.exports={createNativeChecklist};
