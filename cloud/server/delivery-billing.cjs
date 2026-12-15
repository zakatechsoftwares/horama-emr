const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createDeliveryBilling(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function yes(v){if(v!==true)throw new CloudError(400,"Explicit charge confirmation required");return v;}
 function money(v){if(typeof v!=="string"||!/^\d{1,10}(?:\.\d{1,2})?$/.test(v))throw new CloudError(400,"Exact decimal required");return v;}
 function request(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Billing permission denied");if(c==="P0002")throw new CloudError(404,"Eligible record not found");if(["22023","22003","22P02","23514"].includes(c))throw new CloudError(400,"Invalid charge or payment");if(c==="23505")throw new CloudError(409,"Delivery billing conflict");}throw e;}}
 return Object.freeze({
 issue(auth,r,confirmed){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.issue_delivery_invoice(${id(r)},${yes(confirmed)}::boolean) AS result`));},
 settle(auth,i,amount,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.settle_delivery_cash(${id(i)},${money(amount)}::numeric,${request(r)}::uuid) AS result`));},
 read(auth,i){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_delivery_invoice(${id(i)}) AS result`));}
 });
}
module.exports={createDeliveryBilling};
