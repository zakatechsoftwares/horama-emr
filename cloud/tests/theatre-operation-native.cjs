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
 const {createNativeAnaesthesia}=require("../server/theatre-anaesthesia-native.cjs"),ana=createNativeAnaesthesia(db,{secret});
 const sign={identitySiteProcedureConsent:true,siteMarking:true,anaesthesiaSafetyAndOximetry:true,allergyReview:true,airwayAspirationReview:true,bloodLossRiskReview:true,notes:"Synthetic sign in"};
 const startData={techniques:["SPINAL"],monitors:["ECG","SpO2"],airway:"Synthetic airway documentation",notes:"Synthetic anaesthesia start",actualStartConfirmed:true};
 const out={teamIntroductions:true,teamIdentitySiteProcedure:true,criticalEventsReview:true,antibioticReview:true,imagingReview:true,notes:"Synthetic team time-out"};
 async function booked(bed,offset){
  const enc=await setup(da,bed),start=Date.now()+offset*86400000;
  const c=await theatre.book(da,enc,{roomId:"theatre-a1",serviceId:"surgery-a",startAt:new Date(start).toISOString(),endAt:new Date(start+3600000).toISOString(),anaesthetistId:"clinical-94",scrubNurseId:"clinical-90",circulatingNurseId:"clinical-95",requestId:randomUUID()});
  await theatre.preop(an,c.id,{asaGrade:"II",notes:"Synthetic assessment"});
  await consent.draft(da,c.id,{details:"Synthetic discussion",risks:"Synthetic risks",alternatives:"Synthetic alternatives",patientName:"Fictional patient"});
  const reference="SYNTHETIC-38-"+offset;
  await consent.decide(da,c.id,{decision:"PAPER_VERIFIED",reference,notes:"Synthetic attestation"});
  await check.review(an,c.id,reference,"Synthetic independent review");
  return c.id;
 }
 const {createNativeOperation}=require("../server/theatre-operation-native.cjs"),op=createNativeOperation(db,{secret});
 const {createNativeAnaestheticLog}=require("../server/theatre-anaesthetic-log.cjs"),log=createNativeAnaestheticLog(db,{secret});
 const id=await booked("bed-theatre-40a",10);
 await check.signIn(da,id,sign);await ana.start(an,id,startData);await ana.timeOut(receiving,id,out);
 const note={outcome:"INTERRUPTED",notes:"Synthetic interrupted case",preOpDiagnosis:"Synthetic preop",postOpDiagnosis:"Synthetic postop",procedure:"Fictional partial procedure",findings:"Synthetic findings",details:"Synthetic details",specimen:"No specimen in fixture",bloodLossMl:null};
 const exit={procedureRecorded:true,counts:"DISCREPANCY_ESCALATED",specimens:"Synthetic specimen status",equipment:"Synthetic equipment review",recoveryConcerns:"Synthetic discrepancy handover",actualTransferConfirmed:true,notes:"Synthetic documented transfer"};
 await assert.rejects(()=>op.signOut(receiving,id,exit),e=>e.status===409);
 await assert.rejects(()=>op.outcome(an,id,note),e=>e.status===404);
 await assert.rejects(()=>op.outcome(docB,id,note),e=>e.status===403);
 await check.withdraw(na,id,"Synthetic withdrawal after time-out");
 const race=await Promise.allSettled([op.outcome(da,id,note),op.outcome(da,id,note)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(race.find(x=>x.status==="rejected").reason.status,409);
 const recorded=race.find(x=>x.status==="fulfilled").value;assert.ok(recorded.operationNoteId);
 await assert.rejects(()=>op.signOut(na,id,exit),e=>e.status===403);
 await assert.rejects(()=>op.signOut(receiving,id,{...exit,counts:"NOT_APPLICABLE"}),e=>e.status===400);
 await assert.rejects(()=>op.signOut(receiving,id,{...exit,actualTransferConfirmed:false}),e=>e.status===400);
 const s=await op.signOut(receiving,id,exit);assert.equal(s.status,"RECOVERY");assert.equal(s.dischargeEnabled,false);
 const view=await op.read(receiving,id);assert.equal(view.outcome.outcome,"INTERRUPTED");assert.equal(view.operationNote.estimatedBloodLossMl,null);
 await assert.rejects(()=>op.read(nb,id),e=>e.status===404);
 await log.observe(an,id,{pulse:80,notes:"Synthetic ongoing anaesthesia in recovery"},new Date().toISOString(),randomUUID());
 const v=await theatre.read(da,id);assert.equal(v.preoperativeAssessment.anaesthesiaEndTime,null);assert.equal(v.case.signOutData.counts,"DISCREPANCY_ESCALATED");
 await assert.rejects(()=>life.requestDischarge(da,v.case.admissionId,{finalDiagnosis:"Synthetic",summary:"Synthetic"}),e=>e.status===409);
 const notPerformed=await booked("bed-theatre-40b",11);
 await check.signIn(da,notPerformed,sign);await ana.start(an,notPerformed,startData);
 await check.withdraw(receiving,notPerformed,"Synthetic withdrawal before time-out");
 await assert.rejects(()=>op.outcome(da,notPerformed,note),e=>e.status===409);
 const no=await op.outcome(da,notPerformed,{outcome:"NOT_PERFORMED",notes:"Synthetic abandoned before procedure"});assert.equal(no.operationNoteId,null);
 await op.signOut(receiving,notPerformed,{...exit,counts:"NOT_APPLICABLE",notes:"Synthetic no procedure, transfer documented"});
 const noView=await op.read(da,notPerformed);assert.equal(noView.status,"RECOVERY");assert.equal(noView.operationNote,null);assert.equal(noView.outcome.outcome,"NOT_PERFORMED");
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`DELETE FROM cloud_emr.operation_notes WHERE id=${recorded.operationNoteId}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-native-operation] PASS native operative note, interrupted/no procedure outcomes, sign-out and ongoing anaesthesia log");
}
main().catch(e=>{console.error("[cloud-native-operation] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
