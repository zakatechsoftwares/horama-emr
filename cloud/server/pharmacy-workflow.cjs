// Isolated pharmacy candidate, no external medication delivery.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createPharmacy(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Pharmacy permission denied");if(c==="P0002")throw new CloudError(404,"Eligible prescription not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid dispense input");if(c==="23505")throw new CloudError(409,"Dispensing or stock conflict");}throw e;}}
 return Object.freeze({
  list(auth){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.pharmacy_worklist() AS result`));},
  lots(auth,line){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.pharmacy_lots(${id(line)}) AS result`));},
  dispense(auth,line,d){return ctx.run(auth,tx=>{
   if(!d||typeof d!=="object"||Array.isArray(d)||Object.keys(d).some(k=>!["lotId","quantity","requestId"].includes(k))||!Number.isInteger(d.quantity)||d.quantity<1||d.quantity>100000||typeof d.requestId!=="string"||!UUID.test(d.requestId))throw new CloudError(400,"Invalid dispensing fields");
   return execute(()=>tx.$queryRaw`SELECT cloud_emr.dispense_paid_line(${id(line)},${id(d.lotId)},${d.quantity}::int,${d.requestId}::uuid) AS result`);
  });}
 });
}
module.exports={createPharmacy};
