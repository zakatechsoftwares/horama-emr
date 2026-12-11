const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createImplants(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Invalid documentation");const s=JSON.stringify(v);if(Buffer.byteLength(s)>16000)throw new CloudError(400,"Documentation too large");return s;}
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Implant permission denied");if(c==="P0002")throw new CloudError(404,"Implant record not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid Implant documentation");if(c==="23505")throw new CloudError(409,"Implant record conflict");}throw e;}}
 function instant(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw new CloudError(400,"Explicit injury time with timezone required");return v;}
 return Object.freeze({
 create(auth,d){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.create_native_implant(${json(d)}::jsonb) AS result`));},
 receive(auth,i,d,expiry,req){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.receive_native_implant(${field(i,128)},${json(d)}::jsonb,${expiry===null?null:field(expiry,10)}::date,${uuid(req)}::uuid) AS result`));},
 use(auth,c,r,at,d,req){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_native_implant_use(${field(c,128)},${field(r,128)},${instant(at)}::timestamptz,${json(d)}::jsonb,${uuid(req)}::uuid) AS result`));},
 read(auth,i){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_native_implant_inventory(${field(i,128)}) AS result`));}
 });
}
module.exports={createImplants};
