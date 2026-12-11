// Isolated inpatient order/accounting repository, no administration or payment collection.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createInpatientMedication(db,options){
 const ctx=createTenantContext(db,options);
 return Object.freeze({prescribe(auth,round,d){return ctx.run(auth,async tx=>{
  if(typeof round!=="string"||!round.trim()||round.length>128||!d||typeof d!=="object"||Array.isArray(d)||Object.keys(d).some(k=>!["lines","requestId"].includes(k))||!Array.isArray(d.lines)||d.lines.length<1||d.lines.length>20||typeof d.requestId!=="string"||!UUID.test(d.requestId))throw new CloudError(400,"Invalid inpatient prescription");
  try{return (await tx.$queryRaw`SELECT cloud_emr.prescribe_inpatient(${round},${JSON.stringify(d.lines)}::jsonb,${d.requestId}::uuid) AS result`)[0].result;}
  catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Prescribing permission denied");if(c==="P0002")throw new CloudError(404,"Eligible ward round not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid prescription");if(c==="23505")throw new CloudError(409,"Prescription conflict");}throw e;}
 });}});
}
module.exports={createInpatientMedication};
