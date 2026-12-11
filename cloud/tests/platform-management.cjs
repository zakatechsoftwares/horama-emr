const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("@prisma/client");
const {createProvisioning,ISSUER,AUDIENCE}=require("../server/provisioning.cjs");
const {ISSUER:TI,AUDIENCE:TA}=require("../server/tenant-context.cjs");
const u=new URL(process.env.CLOUD_CI_PROVISION_URL||""),r=new URL(process.env.CLOUD_CI_RUNTIME_URL||""),c=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[u,r,c].some(x=>x.hostname!=="127.0.0.1"||x.port!=="5432"||x.pathname!=="/zakatech_cloud_ci")||u.username!=="zak_ci_provision"||r.username!=="zak_ci_runtime"||c.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:u.toString()}),runtime=new PrismaClient({datasourceUrl:r.toString()}),control=new PrismaClient({datasourceUrl:c.toString()});
const secret=randomBytes(48).toString("hex"),tenantSecret=randomBytes(48).toString("hex"),app=createProvisioning(db,{secret,tenantSecret});
const op=n=>"60000000-0000-4000-8000-00000000000"+n,sess=n=>"61000000-0000-4000-8000-00000000000"+n;
function token(n,s=n,key=secret,issuer=ISSUER,audience=AUDIENCE){return "Bearer "+jwt.sign({sub:op(n),jti:sess(s)},key,{algorithm:"HS256",issuer,audience,expiresIn:240});}
const denied=e=>e.code==="P2010"&&String(e.meta?.code)==="42501";
const {createTenantContext}=require("../server/tenant-context.cjs"),tenant=createTenantContext(runtime,{secret:tenantSecret});
const identity=n=>"20000000-0000-4000-8000-000000000"+n,tsession=n=>"30000000-0000-4000-8000-000000000"+n;
function tenantAuth(h,n){return {hospitalId:h,authorization:"Bearer "+jwt.sign({sub:identity(n),jti:tsession(n)},tenantSecret,{algorithm:"HS256",issuer:TI,audience:TA,expiresIn:240})};}
async function main(){
 const a=token(1),b=token(2);
 await assert.rejects(()=>app.publishPlan(b,"SYNTHETIC","Synthetic",0,"120000","Synthetic"),e=>e.status===403);
 const v1=await app.publishPlan(a,"SYNTHETIC","Synthetic monthly",0,"120000","Synthetic pricing review"),v2=await app.publishPlan(a,"SYNTHETIC","Synthetic monthly revised",1,"140000","Synthetic revision");
 assert.equal(v1.code,"SYNTHETIC_V1");assert.equal(v2.monthlyKobo,"140000");
 await assert.rejects(()=>app.publishPlan(a,"SYNTHETIC","Stale",1,"150000","Synthetic"),e=>e.status===409);
 const d={slug:"fictional-platform-68",name:"Fictional Platform Hospital",contactEmail:"onboard-admin@example.invalid",planCode:v1.code,reference:"SYN-68",requestId:randomUUID()},h=(await app.request(a,d)).hospitalId;
 const admin={email:"onboard-admin@example.invalid",firstName:"Synthetic",lastName:"Admin",role:"ADMIN",reference:"SYN-IDENTITY-ATTESTATION"};
 await assert.rejects(()=>app.activate(a,h,"Synthetic"),e=>e.status===409);
 await assert.rejects(()=>app.link(b,h,identity(167),admin,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>app.link(a,h,identity(168),admin,randomUUID()),e=>e.status===404);
 await app.link(a,h,identity(167),admin,randomUUID());
 await assert.rejects(()=>tenant.run(tenantAuth(h,167),()=>true),e=>e.status===403);
 const profile={displayName:"Fictional Hospital",address:"Synthetic",email:"onboard-admin@example.invalid",phone:"Synthetic",tagline:"Synthetic",primaryColor:"#123456",timezone:"Africa/Lagos"};
 await app.profile(a,h,0,profile);
 await assert.rejects(()=>app.profile(a,h,0,profile),e=>e.status===409);
 await app.profile(a,h,1,{...profile,tagline:"Revised"});
 await app.activate(a,h,"Synthetic readiness review");
 assert.equal(await tenant.run({...tenantAuth(h,167),role:"HOSPITAL_ADMIN"},async(tx)=>{const r=await tx.$queryRaw`SELECT revision FROM cloud_core.hospital_profiles`;return r[0].revision;}),2);
 await app.link(a,h,identity(168),{...admin,email:"onboard-staff@example.invalid",role:"RECEPTIONIST"},randomUUID());
 assert.equal(await tenant.run(tenantAuth(h,168),async(tx,scope)=>scope.role),"STAFF");
 await assert.rejects(()=>app.deactivate(a,h,identity(167),"Synthetic",randomUUID()),e=>e.status===404);
 await app.deactivate(a,h,identity(168),"Synthetic handover review",randomUUID());
 await assert.rejects(()=>tenant.run(tenantAuth(h,168),()=>true),e=>e.status===403);
 assert.equal(await tenant.run(tenantAuth(h,167),async(tx,scope)=>scope.role),"HOSPITAL_ADMIN");
 console.log("[cloud-platform] PASS role mapping, tenant-scoped deactivation, profile versions and immutable pricing");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
