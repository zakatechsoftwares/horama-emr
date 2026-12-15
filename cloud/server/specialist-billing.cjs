const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createSpecialistBilling(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Invalid documentation");const s=JSON.stringify(v);if(Buffer.byteLength(s)>16000)throw new CloudError(400,"Documentation too large");return s;}
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"HMO permission denied");if(c==="P0002")throw new CloudError(404,"HMO record not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid HMO documentation");if(c==="23505")throw new CloudError(409,"HMO record conflict");}throw e;}}
 function money(v){if(typeof v!=="string"||!/^\d{1,10}(?:\.\d{1,2})?$/.test(v))throw new CloudError(400,"Exact decimal required");return v;}
 function yes(v){if(v!==true)throw new CloudError(400,"Explicit confirmation required");return v;}
 return Object.freeze({
 map(auth,k,i,s){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.configure_specialist_service(${field(k,30)},${field(i,128)},${field(s,128)}) AS result`));},
 review(auth,k,s,r,n,confirmed){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.review_specialist_source(${field(k,30)},${field(s,128)},${field(r,250)},${field(n,4000)},${yes(confirmed)}::boolean) AS result`));},
 cash(auth,s,confirmed){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.issue_specialist_cash(${field(s,128)},${yes(confirmed)}::boolean) AS result`));},
 settle(auth,i,a,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.settle_specialist_cash(${field(i,128)},${money(a)}::numeric,${uuid(r)}::uuid) AS result`));},
 issue(auth,s,e,a,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.issue_hmo_specialist_invoice(${field(s,128)},${field(e,128)},${a===null?null:field(a,128)}::text,${yes(c)}::boolean) AS result`));},
 copay(auth,i,a,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_hmo_specialist_copay(${field(i,128)},${money(a)}::numeric,${uuid(r)}::uuid) AS result`));}
 });
}
module.exports={createSpecialistBilling};
