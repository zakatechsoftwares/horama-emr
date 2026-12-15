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
async function main(){
 const a=token(1),b=token(2),d={slug:"fictional-onboarding-67",name:"Fictional Onboarding Hospital",contactEmail:"new-hospital@example.invalid",planCode:"CI_PLAN",reference:"SYN-VERIFICATION-67",requestId:randomUUID()};
 assert.throws(()=>createProvisioning(db,{secret,tenantSecret:secret}));
 await assert.rejects(async()=>app.request(token(1,1,tenantSecret,TI,TA),d),e=>e.status===401);
 await assert.rejects(()=>app.request(token(1,2),d),e=>e.status===401);
 await assert.rejects(()=>app.request(token(1,4),d),e=>e.status===401);
 await assert.rejects(()=>app.request(token(3),d),e=>e.status===401);
 await assert.rejects(()=>app.request(a,{...d,slug:"admin"}),e=>e.status===400);
 await assert.rejects(()=>app.request(a,{...d,planCode:"MISSING"}),e=>e.status===400);
 const race=await Promise.all([app.request(a,d),app.request(a,d)]);
 assert.equal(race[0].hospitalId,race[1].hospitalId);assert.equal(race.filter(x=>x.replayed).length,1);
 const h=race[0].hospitalId;assert.equal(race[0].status,"PROVISIONING");assert.equal(race[0].administratorCreated,false);
 await assert.rejects(()=>app.request(a,{...d,name:"Changed"}),e=>e.status===409);
 await assert.rejects(()=>app.request(b,d),e=>e.status===409);
 await assert.rejects(()=>app.request(a,{...d,requestId:randomUUID()}),e=>e.status===409);
 assert.equal((await app.read(a,h)).requestedPlanCode,"CI_PLAN");
 await assert.rejects(()=>app.read(b,h),e=>e.status===404);
 await assert.rejects(()=>app.read(a,"10000000-0000-4000-8000-000000000001"),e=>e.status===404);
 await assert.rejects(()=>runtime.$queryRaw`SELECT cloud_core.read_hospital_provisioning(${op(1)}::uuid,${sess(1)}::uuid,${h}::uuid)`,denied);
 await assert.rejects(()=>control.$queryRaw`SELECT cloud_core.read_hospital_provisioning(${op(1)}::uuid,${sess(1)}::uuid,${h}::uuid)`,denied);
 await assert.rejects(()=>db.$queryRaw`SELECT * FROM cloud_core.hospital_onboarding`,denied);
 await assert.rejects(()=>db.$queryRaw`SELECT * FROM cloud_emr.patients`,denied);
 await assert.rejects(()=>db.$executeRaw`UPDATE cloud_core.hospitals SET status='ACTIVE' WHERE id=${h}::uuid`,denied);
 console.log("[cloud-provisioning] PASS independent operator authentication, duplicate prevention, no clinical access or activation");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
