const {createTenantContext,CloudError}=require("./tenant-context.cjs");
const {createHospitalExport}=require("./hospital-export.cjs");
function createHospitalPortal(runtimeDb,authDb,{secret}){
 const ctx=createTenantContext(runtimeDb,{secret}),exp=createHospitalExport(runtimeDb,{secret});
 async function run(fn){try{return (await fn())[0].result;}catch(e){if(e instanceof CloudError)throw e;const status=({"28000":401,"42501":403,"22023":400,"23505":409,"P0002":404})[String(e.meta?.code||"")];throw new CloudError(status||500,"Hospital portal operation rejected");}}
 return Object.freeze({
  hospitals(authorization){const p=ctx.authenticate(authorization);return run(()=>authDb.$queryRaw`SELECT cloud_core.list_authenticated_hospitals(${p.identityId}::uuid,${p.sessionId}::uuid) AS result`);},
  overview(auth){return ctx.run({...auth,role:"HOSPITAL_ADMIN"},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.read_hospital_admin_portal() AS result`));},
  export:exp.export,request:exp.request
 });
}
module.exports={createHospitalPortal};
