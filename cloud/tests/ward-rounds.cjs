const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createClinicalWorkflow}=require("../server/clinical-workflow.cjs"),clinical=createClinicalWorkflow(db,{secret});
const {createDraftOrders}=require("../server/draft-orders.cjs"),orders=createDraftOrders(db,{secret});
const {createConsultationBilling}=require("../server/consultation-billing.cjs"),consult=createConsultationBilling(db,{secret});
const {createLabWorkflow}=require("../server/lab-workflow.cjs"),lab=createLabWorkflow(db,{secret});
const {createPharmacy}=require("../server/pharmacy-workflow.cjs"),pharm=createPharmacy(db,{secret});
const {createOutpatientCompletion}=require("../server/outpatient-completion.cjs"),close=createOutpatientCompletion(db,{secret});
const {createInpatient}=require("../server/inpatient.cjs"),ward=createInpatient(db,{secret});
const {createWardRounds}=require("../server/ward-rounds.cjs"),rounds=createWardRounds(db,{secret});
async function main(){
 const na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A),cash=actor(86,A);
 const a=(await ward.list(na)).filter(x=>x.status==="ACTIVE"),b=(await ward.list(nb)).filter(x=>x.status==="ACTIVE");
 assert.equal(a.length,2);assert.equal(b.length,1);
 const x=a[0].id,y=b[0].id;
 const note={intervalEvents:"Fictional interval observations",managementPlan:"Synthetic ward plan",requestId:randomUUID()};
 await assert.rejects(()=>rounds.round(na,x,note),e=>e.status===403);
 await assert.rejects(()=>rounds.round(other,x,note),e=>e.status===404);
 await assert.rejects(()=>rounds.round(da,y,note),e=>e.status===404);
 const race=await Promise.allSettled([rounds.round(da,x,note),rounds.round(da,x,note)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const saved=race.find(v=>v.status==="fulfilled").value;assert.equal(saved.status,"LOCKED");
 await rounds.round(da,x,{...note,requestId:randomUUID(),intervalEvents:"Second fictional round"});
 await rounds.round(docB,y,note);
 assert.equal((await rounds.rounds(da,x)).length,2);assert.equal((await rounds.rounds(na,x)).length,2);
 assert.equal((await rounds.rounds(docB,y)).length,1);
 await assert.rejects(()=>rounds.rounds(other,x),e=>e.status===404);
 await assert.rejects(()=>rounds.rounds(nb,x),e=>e.status===404);
 await assert.rejects(()=>rounds.rounds(cash,x),e=>e.status===403);
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`UPDATE cloud_emr.encounters SET "managementPlan"='changed' WHERE id=${saved.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 // Use measured intervals after the synthetic fixture's admission timestamp.
 const start=Date.now();await new Promise(resolve=>setTimeout(resolve,100));
 const interval={startAt:new Date(start).toISOString(),endAt:new Date(start+20).toISOString(),oralFluid:500,ivFluid:1000,urineOutput:700,drainOutput:100,note:"Synthetic measured volume",requestId:randomUUID()};
 await assert.rejects(()=>rounds.fluid(da,x,interval),e=>e.status===403);
 await assert.rejects(()=>rounds.fluid(nb,x,interval),e=>e.status===404);
 await assert.rejects(()=>rounds.fluid(na,x,{...interval,oralFluid:-1}),e=>e.status===400);
 await assert.rejects(()=>rounds.fluid(na,x,{...interval,oralFluid:null,ivFluid:null,urineOutput:null,drainOutput:null}),e=>e.status===400);
 await assert.rejects(()=>rounds.fluid(na,x,{...interval,startAt:new Date(start-86400000).toISOString()}),e=>e.status===400);
 const fr=await Promise.allSettled([rounds.fluid(na,x,interval),rounds.fluid(na,x,{...interval,requestId:randomUUID()})]);
 assert.equal(fr.filter(v=>v.status==="fulfilled").length,1);assert.equal(fr.find(v=>v.status==="rejected").reason.status,409);
 const missing={...interval,startAt:new Date(start+20).toISOString(),endAt:new Date(start+40).toISOString(),urineOutput:null,requestId:randomUUID()};
 await rounds.fluid(na,x,missing);await rounds.fluid(nb,y,interval);
 const f=await rounds.fluids(da,x);assert.equal(f.length,2);assert.equal(f[0].recordedNetMl,700);assert.equal(f[1].recordedNetMl,null);
 assert.equal((await rounds.fluids(na,x)).length,2);assert.equal((await rounds.fluids(docB,y)).length,1);
 await assert.rejects(()=>rounds.fluids(other,x),e=>e.status===404);
 await assert.rejects(()=>rounds.fluids(nb,x),e=>e.status===404);
 console.log("[cloud-ward-rounds] PASS locked notes, role and ward isolation, duplicate/overlap rejection, measured fluids and unknown-volume preservation");
}
main().catch(e=>{console.error("[cloud-ward-rounds] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
