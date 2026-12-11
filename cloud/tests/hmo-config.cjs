const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createHmoConfiguration}=require("../server/hmo-configuration.cjs"),hmo=createHmoConfiguration(db,{secret});
async function main(){
 const adminA=actor(96,A),adminB=actor(82,B),staff=actor(81,A),doc=actor(92,A);
 const company={code:"SYN_HMO",name:"Fictional HMO",contactEmail:"contact@example.invalid",whatsappNumber:null,active:true};
 const plan={code:"STANDARD",name:"Fictional plan",verificationMode:"MANUAL",authorizationRequired:true,active:true};
 await assert.rejects(()=>hmo.company(staff,null,0,company),e=>e.status===403);
 await assert.rejects(()=>hmo.list(doc),e=>e.status===403);
 await assert.rejects(()=>hmo.company(adminA,null,0,{...company,contactEmail:"invalid"}),e=>e.status===400);
 const race=await Promise.allSettled([hmo.company(adminA,null,0,company),hmo.company(adminA,null,0,company)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const a=race.find(v=>v.status==="fulfilled").value,b=await hmo.company(adminB,null,0,company);
 assert.notEqual(a.id,b.id);
 await assert.rejects(()=>hmo.plan(adminB,a.id,null,0,plan),e=>e.status===404);
 const p=await hmo.plan(adminA,a.id,null,0,plan),q=await hmo.plan(adminB,b.id,null,0,plan);
 assert.notEqual(p.id,q.id);
 await assert.rejects(()=>hmo.company(adminA,a.id,1,{...company,active:false}),e=>e.status===409);
 await assert.rejects(()=>hmo.plan(adminA,a.id,p.id,1,{...plan,code:"OTHER"}),e=>e.status===409);
 const edited=await hmo.plan(adminA,a.id,p.id,1,{...plan,active:false});assert.equal(edited.revision,2);
 await assert.rejects(()=>hmo.plan(adminA,a.id,p.id,1,plan),e=>e.status===409);
 const disabled=await hmo.company(adminA,a.id,1,{...company,active:false});assert.equal(disabled.cloud_revision,2);
 await assert.rejects(()=>hmo.plan(adminA,a.id,p.id,2,plan),e=>e.status===409);
 const av=await hmo.list(adminA),bv=await hmo.list(adminB);
 assert.equal(av.companies.length,1);assert.equal(bv.companies.length,1);assert.equal(av.plans[0].active,false);assert.equal(bv.plans[0].active,true);
 await assert.rejects(()=>direct(adminA,tx=>tx.$executeRaw`DELETE FROM cloud_emr.hmo_companies WHERE id=${a.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-hmo-config] PASS administrator authorization, plan lifecycle, revision conflicts and tenant isolation");
}
main().catch(e=>{console.error("[cloud-hmo-config] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
