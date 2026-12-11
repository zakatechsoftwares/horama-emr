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
const {createHmoClaims}=require("../server/hmo-claims.cjs"),claims=createHmoClaims(db,{secret});
async function main(){
 const adminA=actor(96,A),adminB=actor(82,B),staff=actor(81,A),cash=actor(86,A),cashB=actor(87,B),doc=actor(92,A);
 const config=await hmo.list(adminA),company=config.companies[0];
 // Fixture enrolment is returned via separate scoped test-only function, not runtime table grant.
 const e=(await direct(adminA,tx=>tx.$queryRaw`SELECT cloud_emr.ci_hmo_claim_enrolment() AS result`))[0].result;
 const draft=(a,i)=>claims.draft(a,i,e,"Synthetic source reconciliation","Synthetic service evidence");
 await assert.rejects(()=>draft(staff,"hmo-inv-a1"),e=>e.status===403);
 await assert.rejects(()=>draft(adminB,"hmo-inv-a1"),e=>e.status===404);
 await assert.rejects(()=>draft(adminA,"not-an-insurance-invoice"),e=>e.status===404);
 const race=await Promise.allSettled([draft(adminA,"hmo-inv-a1"),draft(adminA,"hmo-inv-a1")]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const c=race.find(v=>v.status==="fulfilled").value,d=await draft(adminA,"hmo-inv-a2");
 assert.equal(c.amount,"800.00");assert.equal(d.status,"DRAFT");
 await assert.rejects(()=>claims.batch(adminB,company.id,[c.id],randomUUID()),e=>e.status===404);
 await assert.rejects(()=>claims.batch(adminA,company.id,[c.id,c.id],randomUUID()),e=>e.status===400);
 const batch=await claims.batch(adminA,company.id,[c.id,d.id],randomUUID());assert.equal(batch.claims.length,2);assert.equal(batch.sentToInsurer,false);assert.equal(batch.claims[0].memberNo,"SYN-50");
 const stage=(a,id,s,amount=null)=>claims.stage(a,id,s,"SYN-"+s+"-"+id,"Synthetic external stage evidence",amount);
 await assert.rejects(()=>stage(adminA,c.id,"APPROVED","800.00"),e=>e.status===409);
 await assert.rejects(()=>claims.settle(cash,c.id,"800.00","SYN-BANK","Synthetic",randomUUID()),e=>e.status===409);
 await stage(adminA,c.id,"SUBMITTED");await stage(adminA,c.id,"ACKNOWLEDGED");
 await assert.rejects(()=>stage(adminA,c.id,"APPROVED","799.00"),e=>e.status===400);
 await stage(adminA,c.id,"APPROVED","800.00");
 await stage(adminA,d.id,"SUBMITTED");await stage(adminA,d.id,"REJECTED");
 await assert.rejects(()=>claims.settle(cash,d.id,"800.00","SYN-BANK-2","Synthetic",randomUUID()),e=>e.status===409);
 await assert.rejects(()=>claims.settle(cashB,c.id,"800.00","SYN-BANK","Synthetic",randomUUID()),e=>e.status===404);
 await assert.rejects(()=>claims.settle(cash,c.id,"799.00","SYN-BANK","Synthetic",randomUUID()),e=>e.status===400);
 const req=randomUUID(),paid=await claims.settle(cash,c.id,"800.00","SYN-BANK","Synthetic remittance",req);assert.equal(paid.status,"PAID");
 assert.equal((await claims.settle(cash,c.id,"800.00","SYN-BANK","Synthetic remittance",req)).replayed,true);
 await assert.rejects(()=>claims.settle(cash,c.id,"800.00","SYN-BANK","Synthetic",randomUUID()),e=>e.status===409);
 const read=await claims.read(staff,c.id);assert.equal(read.amountReceived,"800.00");assert.equal(read.history.length,5);
 assert.equal((await claims.read(cash,d.id)).status,"REJECTED");
 await assert.rejects(()=>claims.read(doc,c.id),e=>e.status===403);
 await assert.rejects(()=>direct(adminA,tx=>tx.$executeRaw`DELETE FROM cloud_emr.insurance_claims WHERE id=${c.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-hmo-claims] PASS native claim snapshot, external-stage attestations, batch preparation and full remittance");
}
main().catch(e=>{console.error("[cloud-hmo-claims] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
