// Candidate only: no external money movement.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createRegistrationBilling(db,options){
 const ctx=createTenantContext(db,options);
 function input(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid billing fields");}
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function map(e){const code=String(e.meta?.code||"");if(e.code==="P2010"){if(code==="42501")throw new CloudError(403,"Billing permission denied");if(code==="P0002")throw new CloudError(404,"Eligible registration record not found");if(code==="22023")throw new CloudError(400,"Invalid registration fee or payment amount");if(code==="23505")throw new CloudError(409,"Registration or settlement conflict");}throw e;}
 return Object.freeze({
  issue(auth,v){return ctx.run(auth,async tx=>{input(v,["patientId","registrationServiceId"]);try{return (await tx.$queryRaw`SELECT cloud_emr.issue_registration_fee(${id(v.patientId)},${id(v.registrationServiceId)}) AS result`)[0].result;}catch(e){map(e);}});},
  settle(auth,v){return ctx.run(auth,async tx=>{input(v,["invoiceId","amount","requestId"]);if(typeof v.amount!=="string"||!/^\d{1,10}(\.\d{1,2})?$/.test(v.amount)||typeof v.requestId!=="string"||!UUID.test(v.requestId))throw new CloudError(400,"Exact decimal amount and request UUID required");try{return (await tx.$queryRaw`SELECT cloud_emr.settle_registration_cash(${id(v.invoiceId)},${v.amount}::numeric,${v.requestId}::uuid) AS result`)[0].result;}catch(e){map(e);}});}
 });
}
module.exports={createRegistrationBilling};
