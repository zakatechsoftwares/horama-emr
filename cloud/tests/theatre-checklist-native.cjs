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

 const {createTheatreConsent}=require("../server/theatre-consent.cjs"),consent=createTheatreConsent(db,{secret});
 const {createNativeChecklist}=require("../server/theatre-checklist-native.cjs"),check=createNativeChecklist(db,{secret});
 const e=await setup(da,"bed-theatre-native");
 const start=Date.now()+7*86400000;
 const c=await theatre.book(da,e,{roomId:"theatre-a1",serviceId:"surgery-a",startAt:new Date(start).toISOString(),endAt:new Date(start+3600000).toISOString(),anaesthetistId:"clinical-94",scrubNurseId:"clinical-90",circulatingNurseId:"clinical-95",requestId:randomUUID()});
 const id=c.id, data={identitySiteProcedureConsent:true,siteMarking:true,anaesthesiaSafetyAndOximetry:true,allergyReview:true,airwayAspirationReview:true,bloodLossRiskReview:true,notes:"Synthetic documentation only"};
 await theatre.preop(an,id,{asaGrade:"II",notes:"Synthetic assessment"});
 await assert.rejects(()=>check.signIn(da,id,data),e=>e.status===409);
 await consent.draft(da,id,{details:"Synthetic discussion",risks:"Synthetic risks",alternatives:"Synthetic alternatives",patientName:"Fictional patient"});
 await consent.decide(da,id,{decision:"PAPER_VERIFIED",reference:"SYNTHETIC-37",notes:"Synthetic paper attestation"});
 await assert.rejects(()=>check.signIn(da,id,data),e=>e.status===409);
 await assert.rejects(()=>check.review(an,id,"WRONG","Synthetic review"),e=>e.status===409);
 await assert.rejects(()=>check.review(da,id,"SYNTHETIC-37","Synthetic review"),e=>e.status===404);
 await assert.rejects(()=>check.review(docB,id,"SYNTHETIC-37","Synthetic review"),e=>e.status===403);
 await check.review(an,id,"SYNTHETIC-37","Synthetic independent review");
 await assert.rejects(()=>check.signIn(da,id,{...data,allergyReview:false}),e=>e.status===400);
 await assert.rejects(()=>check.signIn(an,id,data),e=>e.status===404);
 const race=await Promise.allSettled([check.signIn(da,id,data),check.signIn(da,id,data)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(race.find(x=>x.status==="rejected").reason.status,409);
 assert.equal(race.find(x=>x.status==="fulfilled").value.inductionEnabled,false);
 let v=await theatre.read(da,id);assert.equal(v.case.status,"CHECKED_IN");assert.equal(v.case.signInData.allergyReview,true);assert.equal(v.case.timeOutConfirmedAt,null);assert.equal(v.preoperativeAssessment.anaesthesiaStartTime,null);
 await assert.rejects(()=>check.withdraw(nb,id,"Synthetic withdrawal"),e=>e.status===404);
 await check.withdraw(receiving,id,"Synthetic report of withdrawal");
 await assert.rejects(()=>check.withdraw(na,id,"Duplicate withdrawal"),e=>e.status===409);
 await assert.rejects(()=>check.abort(da,id,"Synthetic abort",false),e=>e.status===400);
 const aborted=await check.abort(da,id,"Synthetic preinduction abort",true);assert.equal(aborted.releasedSlots,5);
 v=await theatre.read(da,id);assert.equal(v.case.status,"CANCELLED");assert.notEqual(v.case.signInConfirmedAt,null);assert.equal(v.preoperativeAssessment.anaesthesiaStartTime,null);
 console.log("[cloud-native-signin] PASS independent review, native check-in, team withdrawal and preinduction abort");
}
main().catch(e=>{console.error("[cloud-native-signin] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
