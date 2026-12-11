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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A),ca=actor(86,A),cb=actor(87,B),ta=actor(71,A),sa=actor(72,A),tb=actor(74,B),sb=actor(75,B),phA=actor(61,A),phB=actor(64,B);
 const p={firstName:"Fictional",lastName:"OutpatientCompletion"};
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 async function setup(reg,nurse,doc,free,svc,drug,labSvc){
  const patient=await desk.register(reg,p),visit=await desk.checkIn(reg,{patientId:patient.id,registrationServiceId:free});
  await clinical.triage(nurse,visit.id,vital);
  const e=(await clinical.start(doc,visit.id)).encounterId;
  await clinical.save(doc,e,{history:"Fictional history",plan:"Synthetic plan"});
  const ids=[];
  if(labSvc)for(let i=0;i<(drug?2:1);i++)ids.push((await orders.lab(doc,e,{serviceId:labSvc,urgency:"ROUTINE",clinicalDetails:"Synthetic",requestId:randomUUID()})).id);
  if(drug)await orders.prescribe(doc,e,{lines:[{drugItemId:drug,dose:"Synthetic",frequency:"Synthetic",duration:"Synthetic",route:"Synthetic",quantity:2}],requestId:randomUUID()});
  const invoice=await consult.submit(doc,e,{consultationServiceId:svc});
  return {e,ids,invoice};
 }
 const x=await setup(a,na,da,"free-a","consult-a","drug-a","lab-a"),y=await setup(b,nb,docB,"free-b","consult-b",null,"lab-b"),z=await setup(a,na,da,"free-a","consult-a","drug-a",null);
 async function pay(cash,r){return consult.settle(cash,{invoiceId:r.invoice.invoiceId,amount:r.invoice.amount,requestId:randomUUID()});}
 const note={note:"Fictional completion only"};
 const review={investigationIds:x.ids,note:"Fictional review",criticalAcknowledged:true};
 await assert.rejects(()=>close.complete(da,x.e,note),e=>e.status===409);
 await pay(ca,x);await pay(cb,y);await pay(ca,z);
 await assert.rejects(()=>close.review(other,x.e,review),e=>e.status===404);
 await assert.rejects(()=>close.review(docB,x.e,review),e=>e.status===404);
 await assert.rejects(()=>close.review(na,x.e,review),e=>e.status===403);
 await assert.rejects(()=>close.review(da,x.e,review),e=>e.status===409);
 assert.ok(!(await pharm.list(phA)).some(l=>l.encounterId===x.e));
 async function verify(tech,scientist,id,critical){await lab.collect(tech,id,{specimenType:"Synthetic",specimenSource:"Synthetic"});await lab.enter(tech,id,{result:"Fictional result",method:"Synthetic",critical});const r=await lab.review(scientist,id);await lab.verify(scientist,id,{reviewedResult:r.result});}
 await verify(ta,sa,x.ids[0],false);
 await assert.rejects(()=>close.review(da,x.e,review),e=>e.status===409);
 await verify(ta,sa,x.ids[1],true);
 await assert.rejects(()=>close.review(da,x.e,{...review,investigationIds:[x.ids[0]]}),e=>e.status===400);
 await assert.rejects(()=>close.review(da,x.e,{...review,criticalAcknowledged:false}),e=>e.status===400);
 assert.equal((await close.review(da,x.e,review)).visitStatus,"WAITING_PHARMACY");
 await assert.rejects(()=>close.review(da,x.e,review),e=>e.status===409);
 await assert.rejects(()=>close.complete(da,x.e,note),e=>e.status===409);
 const lx=(await pharm.list(phA)).find(l=>l.encounterId===x.e);assert.ok(lx);
 await pharm.dispense(phA,lx.id,{lotId:"lot-a",quantity:1,requestId:randomUUID()});
 await assert.rejects(()=>close.complete(da,x.e,note),e=>e.status===409);
 await pharm.dispense(phA,lx.id,{lotId:"lot-a",quantity:1,requestId:randomUUID()});
 const future=new Date(Date.now()+7*86400000).toISOString();
 const follow={...note,followupAt:future,followupReason:"Fictional follow-up"};
 await assert.rejects(()=>close.complete(other,x.e,follow),e=>e.status===404);
 const race=await Promise.allSettled([close.complete(da,x.e,follow),close.complete(da,x.e,follow)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,404);
 const done=race.find(v=>v.status==="fulfilled").value;
 assert.equal(done.encounterStatus,"LOCKED");assert.equal(done.appointmentStatus,"PENDING");assert.ok(done.appointmentId);
 await assert.rejects(()=>clinical.save(da,x.e,{history:"Changed",plan:"Changed"}),e=>e.status===404);
 await verify(tb,sb,y.ids[0],false);
 await close.review(docB,y.e,{investigationIds:y.ids,note:"Fictional review B",criticalAcknowledged:false});
 assert.equal((await close.complete(docB,y.e,note)).visitStatus,"COMPLETED");
 const lz=(await pharm.list(phA)).find(l=>l.encounterId===z.e);assert.ok(lz);
 await pharm.dispense(phA,lz.id,{lotId:"lot-a",quantity:2,requestId:randomUUID()});
 await assert.rejects(()=>close.complete(da,z.e,follow),e=>e.status===409);
 assert.equal((await clinical.read(da,z.e)).status,"SUBMITTED");
 assert.equal((await close.complete(da,z.e,note)).visitStatus,"COMPLETED");
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`UPDATE cloud_emr.appointments SET status='CONFIRMED' WHERE id=${done.appointmentId}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-close] PASS all-result review, critical acknowledgment, pharmacy gate, partial dispense denial, locked completion and atomic appointment collision rollback");
}
main().catch(e=>{console.error("[cloud-close] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
