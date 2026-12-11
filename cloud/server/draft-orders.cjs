// Candidate-only draft order operations. No order release or financial mutation.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createDraftOrders(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid order fields");}
 function request(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Order permission denied");if(c==="P0002")throw new CloudError(404,"Editable consultation not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid order input");if(c==="23505")throw new CloudError(409,"Order request already recorded");}throw e;}}
 return Object.freeze({
 lab(auth,encounter,d){return ctx.run(auth,tx=>{shape(d,["serviceId","urgency","clinicalDetails","requestId"]);if(typeof d.urgency!=="string"||typeof d.clinicalDetails!=="string")throw new CloudError(400,"Invalid investigation");return execute(()=>tx.$queryRaw`SELECT cloud_emr.draft_lab_order(${id(encounter)},${id(d.serviceId)},${d.urgency},${d.clinicalDetails},${request(d.requestId)}::uuid) AS result`);});},
 prescribe(auth,encounter,d){return ctx.run(auth,tx=>{shape(d,["lines","requestId"]);if(!Array.isArray(d.lines)||d.lines.length<1||d.lines.length>20)throw new CloudError(400,"Invalid lines");return execute(()=>tx.$queryRaw`SELECT cloud_emr.draft_prescription(${id(encounter)},${JSON.stringify(d.lines)}::jsonb,${request(d.requestId)}::uuid) AS result`);});},
 read(auth,encounter){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_draft_orders(${id(encounter)}) AS result`));}
 });
}
module.exports={createDraftOrders};
