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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A);
 async function booking(reg,nurse,doc,service,gravida){
  const p=await desk.register(reg,{firstName:"Fictional",lastName:"ANCInitialAssessment"}),v=await desk.checkIn(reg,{patientId:p.id,registrationServiceId:service});
  await clinical.triage(nurse,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});
  const enc=await clinical.start(doc,v.id);
  return anc.book(doc,enc.encounterId,{gravida,para:gravida===1?0:1,miscarriages:gravida===1?0:1,livingChildren:gravida===1?0:2,lmp:null,edd:null,egaAtBooking:null});
 }
 const x=await booking(a,na,da,"free-a",3),y=await booking(b,nb,docB,"free-b",1);
 const data={
  medicalHistory:{hypertension:true,hypertensionDetails:"Fictional recorded history",diabetesMellitus:false,asthma:null,fhMultiplePregnancy:true,fhMultipleRelation:"Fictional relative",redFlag:"Synthetic flag"},
  previousPregnancies:[{outcomeType:"LIVE_BIRTH",modeOfDelivery:"Fictional delivery",babies:[{birthWeight:"2.5 kg",sex:"Female",statusOfChild:"Alive"},{birthWeight:"2.8 kg",sex:"Male",statusOfChild:"Alive"}]},{outcomeType:"MISCARRIAGE",managementDetails:"Fictional historical outcome"}],
  primaryAssessment:{heightCm:160,weightKg:64,noOfFetuses:2,fetalHeartSounds:"Synthetic documented findings",riskAssessmentStatus:"Clinician documented",riskAssessmentComments:"Synthetic risk note",managementPlan:"Fictional management plan"}
 };
 assert.equal((await assessment.read(da,x.id)).medicalHistory,null);
 await assert.rejects(()=>assessment.record(na,x.id,data),e=>e.status===403);
 await assert.rejects(()=>assessment.record(other,x.id,data),e=>e.status===404);
 await assert.rejects(()=>assessment.record(docB,x.id,data),e=>e.status===404);
 await assert.rejects(()=>assessment.record(da,x.id,{...data,medicalHistory:{hypertension:"false"}}),e=>e.status===400);
 await assert.rejects(()=>assessment.record(da,x.id,{...data,primaryAssessment:{...data.primaryAssessment,noOfFetuses:1.5}}),e=>e.status===400);
 await assert.rejects(()=>assessment.record(da,x.id,{...data,primaryAssessment:{...data.primaryAssessment,bmi:99}}),e=>e.status===400);
 await assert.rejects(()=>assessment.record(da,x.id,{...data,previousPregnancies:[data.previousPregnancies[0],{outcomeType:"MISCARRIAGE",babies:[{sex:"Female"}]}]}),e=>e.status===400);
 const empty=await assessment.read(da,x.id);assert.equal(empty.medicalHistory,null);assert.equal(empty.primaryAssessment,null);assert.equal(empty.previousPregnancies.length,0);
 await assert.rejects(()=>assessment.record(da,x.id,{...data,previousPregnancies:[{...data.previousPregnancies[0],birthWeight:"incorrect duplicate field"}]}),e=>e.status===400);
 const race=await Promise.allSettled([assessment.record(da,x.id,data),assessment.record(da,x.id,data)]);
 assert.equal(race.filter(r=>r.status==="fulfilled").length,1);assert.equal(race.find(r=>r.status==="rejected").reason.status,409);
 assert.equal(race.find(r=>r.status==="fulfilled").value.previousPregnancyCount,2);
 const view=await assessment.read(da,x.id);assert.equal(view.medicalHistory.hypertension,true);assert.equal(view.medicalHistory.diabetesMellitus,false);assert.equal(view.medicalHistory.asthma,null);assert.equal(view.medicalHistory.epilepsy,null);
 assert.equal(view.previousPregnancies[0].babies.length,2);assert.equal(view.previousPregnancies[0].birthWeight,"2.5 kg");assert.equal(view.previousPregnancies[0].babies[1].birthWeight,"2.8 kg");assert.equal(view.previousPregnancies[1].outcomeType,"MISCARRIAGE");assert.equal(view.primaryAssessment.bmi,25);assert.equal(view.primaryAssessment.noOfFetuses,2);
 await assert.rejects(()=>assessment.record(docB,y.id,{...data,previousPregnancies:[data.previousPregnancies[0]]}),e=>e.status===400);
 await assessment.record(docB,y.id,{medicalHistory:{},previousPregnancies:[],primaryAssessment:{managementPlan:"Fictional B plan"}});
 const vb=await assessment.read(docB,y.id);assert.equal(vb.primaryAssessment.noOfFetuses,null);assert.equal(vb.primaryAssessment.bmi,null);assert.equal(vb.medicalHistory.hypertension,null);
 await assert.rejects(()=>assessment.read(other,x.id),e=>e.status===404);
 await assert.rejects(()=>assessment.read(docB,x.id),e=>e.status===404);
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`UPDATE cloud_emr.anc_medical_history SET hypertension=false WHERE "bookingId"=${x.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-anc-assessment] PASS structured history, null preservation, multiple birth outcomes, atomic rollback, BMI, role and tenant isolation");
}
main().catch(e=>{console.error("[cloud-anc-assessment] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
