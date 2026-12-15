const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createHmoConfiguration}=require("../server/hmo-configuration.cjs"),hmo=createHmoConfiguration(db,{secret});
const {createHmoEligibility}=require("../server/hmo-eligibility.cjs"),elig=createHmoEligibility(db,{secret});
const {createHmoTariffs}=require("../server/hmo-tariffs.cjs"),tariff=createHmoTariffs(db,{secret});
async function main(){
 const adminA=actor(96,A),adminB=actor(82,B),staff=actor(81,A),doc=actor(92,A);
 const p=(await hmo.list(adminA)).plans[0],person=await desk.register(staff,{firstName:"Fictional",lastName:"Tariff",gender:"MALE"});
 const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const e=await elig.enrol(staff,person.id,p.id,{membershipNo:"SYN-50",memberSuffix:"",relationship:"PRINCIPAL",principalId:null,validFrom:date(-2),validUntil:date(30)});
 await elig.verify(staff,e.id,{decision:"VERIFIED",source:"MANUAL",reference:"SYN-50-V",notes:"Synthetic verification",validUntil:date(5)});
 assert.equal((await tariff.quote(staff,e.id,"surgery-a")).status,"TARIFF_REVIEW_REQUIRED");
 const d={effectiveFrom:date(-1),effectiveUntil:date(15),gross:"1000.00",covered:"800.00",copay:"200.00",authorizationRequired:false,contractReference:"SYN-CONTRACT-50"};
 await assert.rejects(()=>tariff.configure(staff,p.id,"surgery-a",d),e=>e.status===403);
 await assert.rejects(()=>tariff.configure(adminB,p.id,"surgery-b",d),e=>e.status===404);
 await assert.rejects(()=>tariff.configure(adminA,p.id,"surgery-a",{...d,copay:"199.99"}),e=>e.status===400);
 const race=await Promise.allSettled([tariff.configure(adminA,p.id,"surgery-a",d),tariff.configure(adminA,p.id,"surgery-a",d)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const q=await tariff.quote(staff,e.id,"surgery-a");assert.equal(q.covered,"800.00");assert.equal(q.copay,"200.00");assert.equal(q.authorizationRequired,true);assert.equal(q.chargeCreated,false);
 await tariff.configure(adminA,p.id,"surgery-a",{...d,effectiveFrom:date(16),effectiveUntil:date(30),gross:"1200.00",covered:"1000.00"});
 assert.equal((await tariff.quote(staff,e.id,"surgery-a")).gross,"1000.00");
 await assert.rejects(()=>tariff.quote(adminB,e.id,"surgery-b"),e=>e.status===404);
 await assert.rejects(()=>tariff.quote(doc,e.id,"surgery-a"),e=>e.status===403);
 // Prepare distinct attested authorizations for subsequent synthetic invoice fixtures.
 for(const label of ["SYN-CLAIM-1","SYN-CLAIM-2"]){
  const a=await elig.request(staff,e.id,"surgery-a","Synthetic service request",randomUUID());
  await elig.decision(adminA,a.id,{decision:"APPROVED",reference:label,notes:"Synthetic approval",expiresAt:new Date(Date.now()+86400000).toISOString()});
 }
 console.log("[cloud-hmo-tariff] PASS tariff versions, exact NGN split, plan authorization default and tenant isolation");
}
main().catch(e=>{console.error("[cloud-hmo-tariff] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
