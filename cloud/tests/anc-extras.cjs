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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A),ca=actor(86,A);
 async function booking(reg,nurse,doc,free,count){
  const p=await desk.register(reg,{firstName:"Fictional",lastName:"ANCExtras"}),v=await desk.checkIn(reg,{patientId:p.id,registrationServiceId:free});
  await clinical.triage(nurse,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});
  const enc=await clinical.start(doc,v.id),bk=await anc.book(doc,enc.encounterId,{gravida:1,para:0,miscarriages:0,livingChildren:0});
  await assessment.record(doc,bk.id,{medicalHistory:{},previousPregnancies:[],primaryAssessment:{noOfFetuses:count,managementPlan:"Synthetic"}});
  return bk;
 }
 const x=await booking(a,na,da,"free-a",2),y=await booking(b,nb,docB,"free-b",1);
 const p={overallAssessment:"Fictional examination",sacrum:null};
 await assert.rejects(()=>extra.pelvic(other,x.id,p),e=>e.status===404);
 await assert.rejects(()=>extra.pelvic(na,x.id,p),e=>e.status===403);
 await assert.rejects(()=>extra.pelvic(da,x.id,{...p,assessedByName:"Forged"}),e=>e.status===400);
 await extra.pelvic(da,x.id,p);
 await assert.rejects(()=>extra.pelvic(da,x.id,p),e=>e.status===409);
 const fs=[{fetusNumber:1,presentation:"Synthetic A",fetalHeartSounds:null},{fetusNumber:2,presentation:"Synthetic B",fetalHeartSounds:"Synthetic finding"}];
 await assert.rejects(()=>extra.fetuses(da,x.id,[fs[0]]),e=>e.status===400);
 await assert.rejects(()=>extra.fetuses(da,x.id,[fs[0],fs[0]]),e=>e.status===400);
 await assert.rejects(()=>extra.fetuses(docB,x.id,fs),e=>e.status===404);
 await extra.fetuses(da,x.id,fs);
 await assert.rejects(()=>extra.fetuses(da,x.id,fs),e=>e.status===409);
 await assert.rejects(()=>extra.fee(da,x.id,"ALL_INCLUSIVE"),e=>e.status===400);
 await assert.rejects(()=>extra.fee(other,x.id,"PAY_AS_YOU_GO"),e=>e.status===404);
 const race=await Promise.allSettled([extra.fee(da,x.id,"PAY_AS_YOU_GO"),extra.fee(da,x.id,"PAY_AS_YOU_GO")]);
 assert.equal(race.filter(r=>r.status==="fulfilled").length,1);assert.equal(race.find(r=>r.status==="rejected").reason.status,409);
 const fee=race.find(r=>r.status==="fulfilled").value;assert.equal(fee.amount,"1500.25");
 assert.equal((await extra.fee(docB,y.id,"ALL_INCLUSIVE")).amount,"5000.00");
 await assert.rejects(()=>billing.settle(ca,{invoiceId:fee.invoiceId,amount:fee.amount,requestId:randomUUID()}),e=>e.status===404);
 const view=await extra.read(da,x.id);assert.equal(view.fetalFindings.length,2);assert.equal(view.fetalFindings[0].fetalHeartSounds,null);assert.equal(view.invoice.status,"ISSUED");assert.equal((await extra.read(docB,y.id)).billingPlan,"ALL_INCLUSIVE");
 await assert.rejects(()=>extra.read(docB,x.id),e=>e.status===404);
 console.log("[cloud-anc-extras] PASS pelvic documentation, fetus identities, configured fee, duplicate protection and plan isolation");
}
main().catch(e=>{console.error("[cloud-anc-extras] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
