const {randomBytes,createHash}=require('node:crypto');
const {createTenantContext,CloudError}=require("./tenant-context.cjs");
const {deliverInvitation}=require("./invitation-mail.cjs");
const {createHospitalExport}=require("./hospital-export.cjs");
function createHospitalPortal(runtimeDb,authDb,{secret}){
 const ctx=createTenantContext(runtimeDb,{secret}),exp=createHospitalExport(runtimeDb,{secret});
 async function run(fn){try{return (await fn())[0].result;}catch(e){if(e instanceof CloudError)throw e;const status=({"28000":401,"42501":403,"22023":400,"22P02":400,"23505":409,"P0002":404})[String(e.meta?.code||"")];throw new CloudError(status||500,"Hospital portal operation rejected");}}
 return Object.freeze({
  hospitals(authorization){const p=ctx.authenticate(authorization);return run(()=>authDb.$queryRaw`SELECT cloud_core.list_authenticated_hospitals(${p.identityId}::uuid,${p.sessionId}::uuid) AS result`);},
  overview(auth){return ctx.run({...auth,role:"HOSPITAL_ADMIN"},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.read_hospital_admin_portal() || jsonb_build_object('pausedStaff',cloud_core.staff_holds(),'pending',cloud_core.admin_pending_invites()) || cloud_core.admin_plans(NULL::text) AS result`));},
  updateProfile(auth,revision,profile){
   return ctx.run({...auth,role:"HOSPITAL_ADMIN",write:true},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.update_my_hospital_profile(${revision}::int,${JSON.stringify(profile)}::jsonb) AS result`));
  },
  hold(auth,staffId,paused){
   return ctx.run({...auth,role:"HOSPITAL_ADMIN",write:true},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.set_staff_hold(${staffId}::text,${paused}::boolean) AS result`));
  },
  async invite(auth,{first=null,last=null,email=null,role=null,staffId=null}){
   const code=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(code).digest('hex');
   const invitation=await ctx.run({...auth,role:"HOSPITAL_ADMIN",write:true},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.admin_invite_delivery(${first}::text,${last}::text,${email}::text,${role}::text,${staffId}::text,${hash}::text,${process.env.CLOUD_BRIDGE_ISSUER}::text) AS result`));
   return deliverInvitation(invitation,code);
  },
  selectPlan(auth,code){return ctx.run({...auth,role:"HOSPITAL_ADMIN",write:true},tx=>run(()=>tx.$queryRaw`SELECT cloud_core.admin_plans(${code}::text) AS result`));},
  export:exp.export,request:exp.request
 });
}
module.exports={createHospitalPortal};
