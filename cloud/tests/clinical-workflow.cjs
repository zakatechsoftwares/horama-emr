const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createClinicalWorkflow}=require("../server/clinical-workflow.cjs"),clinical=createClinicalWorkflow(db,{secret});
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A);
 const p={firstName:"Fictional",lastName:"ClinicalWorkflow"};
 const pa=await desk.register(a,p),pb=await desk.register(b,p),pending=await desk.register(a,p);
 const va=await desk.checkIn(a,{patientId:pa.id,registrationServiceId:"free-a"}),vb=await desk.checkIn(b,{patientId:pb.id,registrationServiceId:"free-b"});
 const unpaid=await billing.issue(a,{patientId:pending.id,registrationServiceId:"paid-a"});
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98,weight:70,height:175};
 await assert.rejects(()=>clinical.triage(a,va.id,vital),e=>e.status===403);
 await assert.rejects(()=>clinical.triage(na,vb.id,vital),e=>e.status===404);
 await assert.rejects(()=>clinical.triage(na,unpaid.visitId,vital),e=>e.status===409);
 await assert.rejects(()=>clinical.start(da,va.id),e=>e.status===409);
 await assert.rejects(()=>clinical.triage(na,va.id,{...vital,systolic:80,diastolic:120}),e=>e.status===400);
 await assert.rejects(()=>clinical.triage(na,va.id,{...vital,pulse:72.5}),e=>e.status===400);
 const t=await Promise.allSettled([clinical.triage(na,va.id,vital),clinical.triage(na,va.id,vital)]);
 assert.equal(t.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(t.find(x=>x.status==="rejected").reason.status,409);
 assert.equal(t.find(x=>x.status==="fulfilled").value.bmi,22.9);
 await clinical.triage(nb,vb.id,{...vital,pulse:83});
 await assert.rejects(()=>clinical.start(na,va.id),e=>e.status===403);
 await assert.rejects(()=>clinical.start(da,vb.id),e=>e.status===404);
 const claims=await Promise.allSettled([clinical.start(da,va.id),clinical.start(other,va.id)]);
 assert.equal(claims.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(claims.find(x=>x.status==="rejected").reason.status,409);
 const winner=claims[0].status==="fulfilled"?da:other,loser=winner===da?other:da,enc=claims.find(x=>x.status==="fulfilled").value;
 const encB=await clinical.start(docB,vb.id);
 assert.equal(enc.patientId,pa.id);assert.equal(encB.patientId,pb.id);
 const draft={history:"Fictional history A",plan:"Synthetic plan only"};
 await assert.rejects(()=>clinical.save(loser,enc.encounterId,draft),e=>e.status===404);
 await assert.rejects(()=>clinical.save(winner,encB.encounterId,draft),e=>e.status===404);
 await assert.rejects(()=>clinical.save(winner,enc.encounterId,{...draft,status:"SUBMITTED"}),e=>e.status===400);
 await clinical.save(winner,enc.encounterId,draft);
 await clinical.save(docB,encB.encounterId,{history:"Fictional history B",plan:"Synthetic B"});
 assert.equal((await clinical.read(winner,enc.encounterId)).history,draft.history);
 assert.equal((await clinical.read(docB,encB.encounterId)).history,"Fictional history B");
 await assert.rejects(()=>clinical.read(loser,enc.encounterId),e=>e.status===404);
 await assert.rejects(()=>clinical.read(na,enc.encounterId),e=>e.status===403);
 await assert.rejects(()=>direct(winner,tx=>tx.$executeRaw`UPDATE cloud_emr.encounters SET status='SUBMITTED' WHERE id=${enc.encounterId}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-workflow] PASS actual triage, routine payment gate, BMI, concurrent doctor claim, assigned doctor draft and isolation");
}
main().catch(e=>{console.error("[cloud-workflow] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
