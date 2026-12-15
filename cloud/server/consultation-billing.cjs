// Candidate-only consultation submission and routine full cash clearance.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createConsultationBilling(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid billing fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Billing permission denied");if(c==="P0002")throw new CloudError(404,"Eligible record not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid consultation billing input");if(c==="23505")throw new CloudError(409,"Consultation billing conflict");}throw e;}}
 return Object.freeze({
 submit(auth,encounter,v){return ctx.run(auth,tx=>{shape(v,["consultationServiceId"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.submit_consultation(${id(encounter)},${id(v.consultationServiceId)}) AS result`);});},
 settle(auth,v){return ctx.run(auth,tx=>{shape(v,["invoiceId","amount","requestId"]);if(typeof v.amount!=="string"||!/^\d{1,10}(\.\d{1,2})?$/.test(v.amount)||typeof v.requestId!=="string"||!UUID.test(v.requestId))throw new CloudError(400,"Exact decimal amount and request UUID required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.settle_consultation_cash(${id(v.invoiceId)},${v.amount}::numeric,${v.requestId}::uuid) AS result`);});}
 });
}
module.exports={createConsultationBilling};
