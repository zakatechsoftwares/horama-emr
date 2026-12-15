const {createTenantContext,CloudError}=require("./tenant-context.cjs");
function createHospitalExport(db,options){
 const ctx=createTenantContext(db,options),UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Valid request UUID required");return v;}
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 async function run(fn){try{return (await fn())[0].result;}catch(e){if(e instanceof CloudError)throw e;const status=({"42501":403,"22023":400,"23505":409,"P0002":404})[String(e.meta?.code||"")];if(status)throw new CloudError(status,"Export or offboarding request rejected");throw new CloudError(500,"Hospital export operation failed");}}
 return Object.freeze({
  export(auth,req){return ctx.run({...auth,role:"HOSPITAL_ADMIN"},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.export_hospital_administration(${uuid(req)}::uuid) AS result`));},
  request(auth,reason,reference,req){return ctx.run({...auth,role:"HOSPITAL_ADMIN"},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.request_hospital_offboarding(${field(reason,2000)},${field(reference,250)},${uuid(req)}::uuid) AS result`));},
  status(auth){return ctx.run({...auth,role:"HOSPITAL_ADMIN"},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.read_hospital_offboarding() AS result`));}
 });
}
module.exports={createHospitalExport};
