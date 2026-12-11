// Isolated routine outpatient completion repository.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createOutpatientCompletion(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid note");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid completion fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Permission denied");if(c==="P0002")throw new CloudError(404,"Eligible encounter not found");if(["22023","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid completion input");if(c==="23505")throw new CloudError(409,"Outstanding care or scheduling conflict");}throw e;}}
 return Object.freeze({
  review(auth,enc,d){return ctx.run(auth,tx=>{shape(d,["investigationIds","note","criticalAcknowledged"]);if(!Array.isArray(d.investigationIds)||d.investigationIds.length<1||d.investigationIds.length>200||typeof d.criticalAcknowledged!=="boolean")throw new CloudError(400,"Explicit result list and acknowledgment required");d.investigationIds.forEach(id);return execute(()=>tx.$queryRaw`SELECT cloud_emr.review_outpatient_labs(${id(enc)},${JSON.stringify(d.investigationIds)}::jsonb,${text(d.note,12000)},${d.criticalAcknowledged}::boolean) AS result`);});},
  complete(auth,enc,d){return ctx.run(auth,tx=>{shape(d,["note","followupAt","followupReason"]);let at=null,reason=null;if(d.followupAt!=null){if(typeof d.followupAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(d.followupAt)||!Number.isFinite(Date.parse(d.followupAt)))throw new CloudError(400,"Timezone-qualified follow-up required");at=d.followupAt;reason=text(d.followupReason,500);}else if(d.followupReason!=null)throw new CloudError(400,"Follow-up date required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.complete_outpatient(${id(enc)},${text(d.note,12000)},${at}::timestamptz,${reason}::text) AS result`);});}
 });
}
module.exports={createOutpatientCompletion};
