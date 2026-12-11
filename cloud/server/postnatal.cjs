const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createPostnatal(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Permission denied");if(c==="P0002")throw new CloudError(404,"Record not found");if(["22023","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid documentation");if(c==="23505")throw new CloudError(409,"Already recorded");}throw e;}}
 return Object.freeze({
 newborn(auth,o,d){return ctx.run(auth,tx=>{if(!d||Object.keys(d).some(k=>!["firstName","lastName","liveBirthConfirmed"].includes(k))||d.liveBirthConfirmed!==true)throw new CloudError(400,"Live birth confirmation required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.register_delivery_newborn(${text(o,128)},${text(d.firstName,100)},${text(d.lastName,100)},${d.liveBirthConfirmed}::boolean) AS result`);});},
 mother(auth,r,at,d){return ctx.run(auth,tx=>{if(typeof at!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)||!Number.isFinite(Date.parse(at))||!d||typeof d!=="object"||Array.isArray(d))throw new CloudError(400,"Explicit assessment time and findings required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_maternal_postnatal(${text(r,128)},${at}::timestamptz,${JSON.stringify(d)}::jsonb) AS result`);});}
 });
}
module.exports={createPostnatal};
