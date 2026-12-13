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
const {createPostnatal}=require("../server/postnatal.cjs"),post=createPostnatal(db,{secret});
async function main(){
 const department=require('../server/departments.cjs').departments(db,{secret});
 const actions=require('../server/department-actions.json').flatMap(g=>g.actions);
 function submit(auth,op,record){
  const values=actions.find(a=>a.op===op).fields.map(f=>record[f.split(':')[0]]??null);
  return department(auth,{status:'ACTIVE',staffRole:'DOCTOR'},op,values,require('node:crypto').randomUUID());
 }
 const na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A);
 // Create a narrow read worklist through fixed labour read using known test record IDs from fixture audit (separate test runner below).
 const listA=await postList(da),listB=await postList(docB);
 const x=listA[0],y=listB[0];assert.ok(x&&y);
 const va=await labour.read(da,x.id),vb=await labour.read(docB,y.id);
 const first=va.deliveries[0],second=va.deliveries[1],b=vb.deliveries[0];
 const names={firstName:"Fictional Baby",lastName:"Synthetic",liveBirthConfirmed:true};
 await assert.rejects(()=>post.newborn(na,first.id,names),e=>e.status===403);
 await assert.rejects(()=>post.newborn(docB,first.id,names),e=>e.status===404);
 await assert.rejects(()=>post.newborn(other,first.id,names),e=>e.status===404);
 await assert.rejects(()=>post.newborn(da,second.id,names),e=>e.status===400);
 const race=await Promise.allSettled([post.newborn(da,first.id,names),post.newborn(da,first.id,names)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 await submit(docB,'post.newborn',{outcomeId:b.id,...names});
 const now=new Date().toISOString(),finding={postnatalBp:"120/80",postnatalManagementPlan:"Fictional plan"};
 await assert.rejects(()=>post.mother(other,x.id,now,finding),e=>e.status===404);
 await assert.rejects(()=>post.mother(da,x.id,new Date(Date.now()-86400000).toISOString(),finding),e=>e.status===400);
 await post.mother(da,x.id,now,finding);await submit(docB,'post.mother',{labourId:y.id,assessmentAt:now,conditionOfMother:"Synthetic review",...finding});
 await assert.rejects(()=>post.mother(da,x.id,now,finding),e=>e.status===409);
 const v=await extra.read(da,va.record.ancBookingId);assert.equal(v.pelvic.assessmentDate,null);assert.equal(v.pelvic.postnatalManagementPlan,finding.postnatalManagementPlan);
 const {createNewbornObservations}=require("../server/newborn-observations.cjs"),neo=createNewbornObservations(db,{secret});
 const obs={temperature:36.8,heartRate:140,respiratoryRate:40,spo2:98,bloodGlucose:3.5,weightG:3100,feedType:"Fictional feed",urine:false,apnoea:false,notes:"Synthetic newborn observation"};
 const at=()=>new Date().toISOString(),req=randomUUID();
 await assert.rejects(()=>neo.record(docB,first.id,at(),obs,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>neo.record(other,first.id,at(),obs,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>neo.record(da,second.id,at(),obs,randomUUID()),e=>e.status===409);
 await assert.rejects(()=>neo.record(da,first.id,"2000-01-01T00:00:00Z",obs,randomUUID()),e=>e.status===400);
 await assert.rejects(()=>neo.record(da,first.id,at(),{...obs,spo2:101},randomUUID()),e=>e.status===400);
 const n=await neo.record(da,first.id,at(),obs,req);
 assert.equal(n.newbornId,race.find(v=>v.status==="fulfilled").value.patientId);
 await assert.rejects(()=>neo.record(da,first.id,at(),obs,req),e=>e.status===409);
 await neo.record(docB,b.id,at(),{spo2:0,apnoea:true,notes:"Synthetic record only"},randomUUID());
 const av=await neo.read(da,first.id),bv=await neo.read(docB,b.id);
 assert.equal(av.observations.length,1);assert.equal(av.observations[0].findings.urine,false);
 assert.equal(bv.observations[0].findings.spo2,0);assert.equal(bv.observations[0].findings.temperature,undefined);
 await assert.rejects(()=>neo.read(nb,first.id),e=>e.status===404);
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`DELETE FROM cloud_emr.cloud_newborn_observations WHERE id=${n.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-newborn-observations] PASS exact newborn linkage, timestamps, missing values, audit and tenant isolation");
 console.log("[cloud-postnatal] PASS live-birth linkage, stillbirth rejection, postnatal documentation and tenant isolation");
}
async function postList(auth){return direct(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.delivered_labour_worklist() AS result`)[0].result);}
main().catch(e=>{console.error("[cloud-postnatal] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
