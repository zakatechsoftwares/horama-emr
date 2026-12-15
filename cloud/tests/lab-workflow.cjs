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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A),ca=actor(86,A),cb=actor(87,B),ta=actor(71,A),sa=actor(72,A),sa2=actor(73,A),tb=actor(74,B),sb=actor(75,B);
 const p={firstName:"Fictional",lastName:"LabWorkflow"};
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 async function encounter(reg,nurse,doctor,service,labService){const patient=await desk.register(reg,p),visit=await desk.checkIn(reg,{patientId:patient.id,registrationServiceId:service});await clinical.triage(nurse,visit.id,vital);const e=(await clinical.start(doctor,visit.id)).encounterId;await clinical.save(doctor,e,{history:"Fictional history",plan:"Synthetic plan"});const i=await orders.lab(doctor,e,{serviceId:labService,urgency:"ROUTINE",clinicalDetails:"Fictional only",requestId:randomUUID()});return {e,i:i.id};}
 const x=await encounter(a,na,da,"free-a","lab-a"),y=await encounter(b,nb,docB,"free-b","lab-b"),z=await encounter(a,na,da,"free-a","lab-a");
 const specimen={specimenType:"Synthetic specimen",specimenSource:"Synthetic source"};
 const result={result:"Fictional result A",method:"Fictional method",critical:false};
 assert.ok(!(await lab.list(ta)).some(v=>v.id===x.i));
 await assert.rejects(()=>lab.collect(ta,x.i,specimen),e=>e.status===404);
 const ia=await consult.submit(da,x.e,{consultationServiceId:"consult-a"}),ib=await consult.submit(docB,y.e,{consultationServiceId:"consult-b"});
 await assert.rejects(()=>billing.settle(ca,{invoiceId:ia.invoiceId,amount:ia.amount,requestId:randomUUID()}),e=>e.status===404);
 await assert.rejects(()=>lab.collect(ta,x.i,specimen),e=>e.status===404);
 await consult.settle(ca,{invoiceId:ia.invoiceId,amount:ia.amount,requestId:randomUUID()});
 await consult.settle(cb,{invoiceId:ib.invoiceId,amount:ib.amount,requestId:randomUUID()});
 const listA=await lab.list(ta),listB=await lab.list(tb);
 assert.ok(listA.some(v=>v.id===x.i));assert.ok(!listA.some(v=>v.id===y.i||v.id===z.i));assert.ok(listB.some(v=>v.id===y.i));assert.ok(!listB.some(v=>v.id===x.i));
 await assert.rejects(()=>lab.list(da),e=>e.status===403);
 await assert.rejects(()=>lab.collect(tb,x.i,specimen),e=>e.status===404);
 await assert.rejects(()=>lab.enter(ta,x.i,result),e=>e.status===404);
 const race=await Promise.allSettled([lab.collect(sa,x.i,specimen),lab.collect(sa2,x.i,specimen)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,404);
 const recorder=race[0].status==="fulfilled"?sa:sa2,verifier=recorder===sa?sa2:sa;
 await assert.rejects(()=>lab.enter(ta,x.i,result),e=>e.status===404);
 await lab.enter(recorder,x.i,result);
 await assert.rejects(()=>lab.read(da,x.i),e=>e.status===404);
 await assert.rejects(()=>lab.verify(ta,x.i,{reviewedResult:result.result}),e=>e.status===403);
 await assert.rejects(()=>lab.review(recorder,x.i),e=>e.status===404);
 await assert.rejects(()=>lab.verify(recorder,x.i,{reviewedResult:result.result}),e=>e.status===404);
 await assert.rejects(()=>lab.review(sb,x.i),e=>e.status===404);
 const review=await lab.review(verifier,x.i);assert.equal(review.result,result.result);
 await assert.rejects(()=>lab.verify(verifier,x.i,{reviewedResult:"different"}),e=>e.status===404);
 await lab.verify(verifier,x.i,{reviewedResult:review.result});
 assert.equal((await lab.read(da,x.i)).result,result.result);
 await assert.rejects(()=>lab.read(other,x.i),e=>e.status===404);
 await assert.rejects(()=>lab.read(docB,x.i),e=>e.status===404);
 await lab.collect(tb,y.i,specimen);await lab.enter(tb,y.i,{...result,result:"Fictional result B",critical:true});
 const r=await lab.review(sb,y.i);assert.equal(r.critical,true);await lab.verify(sb,y.i,{reviewedResult:r.result});
 assert.equal((await lab.read(docB,y.i)).critical,true);
 await assert.rejects(()=>direct(ta,tx=>tx.$executeRaw`UPDATE cloud_emr.investigations SET status='COMPLETED' WHERE id=${x.i}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 assert.ok(!(await lab.list(ta)).some(v=>v.id===x.i));
 console.log("[cloud-lab] PASS paid-only worklist, assigned specimen/result, independent scientist verification, critical flag, doctor-only result access and tenant isolation");
}
main().catch(e=>{console.error("[cloud-lab] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
