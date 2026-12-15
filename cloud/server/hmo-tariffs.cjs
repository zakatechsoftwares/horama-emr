const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createHmoTariffs(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Invalid documentation");const s=JSON.stringify(v);if(Buffer.byteLength(s)>16000)throw new CloudError(400,"Documentation too large");return s;}
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"HMO permission denied");if(c==="P0002")throw new CloudError(404,"HMO record not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid HMO documentation");if(c==="23505")throw new CloudError(409,"HMO record conflict");}throw e;}}
 return Object.freeze({
 configure(auth,p,s,d){return ctx.run({...auth,role:"HOSPITAL_ADMIN",write:true},tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.configure_hmo_tariff(${field(p,128)},${field(s,128)},${json(d)}::jsonb) AS result`));},
 quote(auth,e,s){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.quote_hmo_service(${field(e,128)},${field(s,128)}) AS result`));}
 });
}
module.exports={createHmoTariffs};
