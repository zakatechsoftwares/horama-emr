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
const {createInpatientMedication}=require("../server/inpatient-medication.cjs"),ip=createInpatientMedication(db,{secret});
const {createMAR}=require("../server/mar.cjs"),mar=createMAR(db,{secret});
const {createInpatientLifecycle}=require("../server/inpatient-lifecycle.cjs"),life=createInpatientLifecycle(db,{secret});
const {createDischargeReconciliation}=require("../server/discharge-reconciliation.cjs"),reconcile=createDischargeReconciliation(db,{secret});
const {createANC}=require("../server/anc.cjs"),anc=createANC(db,{secret});
const {createAncAssessment}=require("../server/anc-assessment.cjs"),assessment=createAncAssessment(db,{secret});
const {createAncExtras}=require("../server/anc-extras.cjs"),extra=createAncExtras(db,{secret});
const {createLabour}=require("../server/labour.cjs"),labour=createLabour(db,{secret});
const {createTheatre}=require("../server/theatre.cjs"),theatre=createTheatre(db,{secret});
async function main(){
 const a=actor(81,A),na=actor(90,A),nb=actor(91,B),da=actor(92,A),an=actor(94,A),docB=actor(93,B),receiving=actor(95,A),cash=actor(86,A);
 async function setup(doc,bed){
  const p=await desk.register(a,{firstName:"Fictional",lastName:"TheatreCandidate"}),v=await desk.checkIn(a,{patientId:p.id,registrationServiceId:"free-a"});
  await clinical.triage(na,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});
  const e=(await clinical.start(doc,v.id)).encounterId;
  await clinical.save(doc,e,{history:"Fictional history",plan:"Synthetic plan"});
  const adm=await ward.request(doc,e,{wardId:"ward-a",diagnosis:"Synthetic admission"});
  await ward.allocate(na,adm.admissionId,{bedId:bed});
  return (await rounds.round(doc,adm.admissionId,{intervalEvents:"Synthetic ward round",managementPlan:"Fictional procedure plan",requestId:randomUUID()})).id;
 }
 const x=await setup(da,"bed-a1"),y=await setup(an,"bed-a2");
 const future=Date.now()+86400000,at=delta=>new Date(future+delta).toISOString();
 const req={roomId:"theatre-a1",serviceId:"surgery-a",startAt:at(0),endAt:at(3600000),anaesthetistId:"clinical-94",scrubNurseId:"clinical-90",circulatingNurseId:"clinical-95",requestId:randomUUID()};
 await assert.rejects(()=>theatre.book(na,x,req),e=>e.status===403);
 await assert.rejects(()=>theatre.book(docB,x,req),e=>e.status===403);
 await assert.rejects(()=>theatre.book(da,y,req),e=>e.status===404);
 await assert.rejects(()=>theatre.book(da,x,{...req,roomId:"theatre-b1"}),e=>e.status===404);
 await assert.rejects(()=>theatre.book(da,x,{...req,serviceId:"surgery-b"}),e=>e.status===404);
 await assert.rejects(()=>theatre.book(da,x,{...req,anaesthetistId:"clinical-93"}),e=>e.status===400);
 await assert.rejects(()=>theatre.book(da,x,{...req,anaesthetistId:"clinical-92"}),e=>e.status===400);
 const other={...req,anaesthetistId:"clinical-92",roomId:"theatre-a2",requestId:randomUUID()};
 const race=await Promise.allSettled([theatre.book(da,x,req),theatre.book(an,y,other)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const first=race.findIndex(v=>v.status==="fulfilled"),c1=race[first].value;
 const c2=first===0?await theatre.book(an,y,{...other,startAt:at(3600000),endAt:at(7200000)}):await theatre.book(da,x,{...req,startAt:at(3600000),endAt:at(7200000)});
 const caseA=first===0?c1:c2;
 assert.equal(caseA.status,"SCHEDULED");assert.equal(caseA.financialClearancePending,true);
 assert.equal((await theatre.read(da,caseA.id)).preoperativeAssessment,null);
 assert.equal((await theatre.read(na,caseA.id)).case.procedureName,"Fictional Surgical Service");
 await assert.rejects(()=>theatre.read(nb,caseA.id),e=>e.status===404);
 await assert.rejects(()=>theatre.read(cash,caseA.id),e=>e.status===403);
 const p={asaGrade:"II",notes:"Synthetic preoperative assessment, no clearance"};
 await assert.rejects(()=>theatre.preop(da,caseA.id,p),e=>e.status===404);
 await assert.rejects(()=>theatre.preop(receiving,caseA.id,p),e=>e.status===403);
 await assert.rejects(()=>theatre.preop(an,caseA.id,{...p,asaGrade:"Unknown invented grade"}),e=>e.status===400);
 const r=await Promise.allSettled([theatre.preop(an,caseA.id,p),theatre.preop(an,caseA.id,p)]);
 assert.equal(r.filter(v=>v.status==="fulfilled").length,1);assert.equal(r.find(v=>v.status==="rejected").reason.status,409);
 const view=await theatre.read(da,caseA.id);assert.equal(view.case.status,"SCHEDULED");assert.equal(view.preoperativeAssessment.status,"PREOP");assert.equal(view.preoperativeAssessment.anaesthesiaStartTime,null);assert.equal(view.clinicalClearanceGranted,false);
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`UPDATE cloud_emr.theater_cases SET status='READY' WHERE id=${caseA.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-theatre] PASS assigned surgeon booking, room/team schedule conflict, preoperative documentation and isolation");
}
main().catch(e=>{console.error("[cloud-theatre] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
