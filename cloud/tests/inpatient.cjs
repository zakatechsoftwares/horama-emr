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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A);
 const p={firstName:"Fictional",lastName:"InpatientCandidate"};
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 async function setup(reg,nurse,doc,free){
  const patient=await desk.register(reg,p),visit=await desk.checkIn(reg,{patientId:patient.id,registrationServiceId:free});
  await clinical.triage(nurse,visit.id,vital);const e=(await clinical.start(doc,visit.id)).encounterId;
  await clinical.save(doc,e,{history:"Fictional admission history",plan:"Synthetic inpatient plan"});
  return {e,patient,visit};
 }
 const x=await setup(a,na,da,"free-a"),y=await setup(a,na,da,"free-a"),z=await setup(b,nb,docB,"free-b"),w=await setup(a,na,da,"free-a");
 const req={wardId:"ward-a",diagnosis:"Fictional admission diagnosis"};
 await assert.rejects(()=>ward.request(na,x.e,req),e=>e.status===403);
 await assert.rejects(()=>ward.request(other,x.e,req),e=>e.status===404);
 await assert.rejects(()=>ward.request(da,z.e,req),e=>e.status===404);
 await assert.rejects(()=>ward.request(da,x.e,{...req,wardId:"ward-b"}),e=>e.status===404);
 await orders.lab(da,w.e,{serviceId:"lab-a",urgency:"ROUTINE",clinicalDetails:"Synthetic",requestId:randomUUID()});
 await assert.rejects(()=>ward.request(da,w.e,req),e=>e.status===409);
 const ra=await ward.request(da,x.e,req),rb=await ward.request(da,y.e,req),rc=await ward.request(docB,z.e,{...req,wardId:"ward-b"});
 assert.equal(ra.status,"PENDING_BED_ASSIGNMENT");
 assert.equal((await clinical.read(da,x.e)).status,"LOCKED");
 await assert.rejects(()=>ward.request(da,x.e,req),e=>e.status===404);
 const listA=await ward.list(na),listB=await ward.list(nb);
 assert.ok(listA.some(v=>v.id===ra.admissionId));assert.ok(!listA.some(v=>v.id===rc.admissionId));assert.ok(listB.some(v=>v.id===rc.admissionId));
 assert.deepEqual((await ward.beds(na,"ward-a")).map(v=>v.id),["bed-a1","bed-a2"]);
 await assert.rejects(()=>ward.beds(na,"ward-other"),e=>e.status===403);
 await assert.rejects(()=>ward.allocate(nb,ra.admissionId,{bedId:"bed-b1"}),e=>e.status===404);
 await assert.rejects(()=>ward.allocate(na,ra.admissionId,{bedId:"bed-other"}),e=>e.status===409);
 await assert.rejects(()=>ward.allocate(na,ra.admissionId,{bedId:"bed-maint"}),e=>e.status===409);
 await assert.rejects(()=>ward.vitals(na,ra.admissionId,{...vital,note:"Synthetic"}),e=>e.status===404);
 const race=await Promise.allSettled([ward.allocate(na,ra.admissionId,{bedId:"bed-a1"}),ward.allocate(na,rb.admissionId,{bedId:"bed-a1"})]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const first=race[0].status==="fulfilled"?ra:rb,second=first===ra?rb:ra;
 await ward.allocate(na,second.admissionId,{bedId:"bed-a2"});
 await ward.allocate(nb,rc.admissionId,{bedId:"bed-b1"});
 assert.equal((await ward.beds(na,"ward-a")).length,0);
 await assert.rejects(()=>ward.allocate(na,first.admissionId,{bedId:"bed-a1"}),e=>e.status===404);
 const obs={...vital,note:"Synthetic inpatient observation"};
 await assert.rejects(()=>ward.vitals(nb,first.admissionId,obs),e=>e.status===404);
 await assert.rejects(()=>ward.vitals(da,first.admissionId,obs),e=>e.status===403);
 await assert.rejects(()=>ward.vitals(na,first.admissionId,{...obs,systolic:70,diastolic:100}),e=>e.status===400);
 await ward.vitals(na,first.admissionId,obs);await ward.vitals(na,first.admissionId,{...obs,pulse:75});await ward.vitals(nb,rc.admissionId,obs);
 assert.equal((await ward.readVitals(da,first.admissionId)).length,2);
 assert.equal((await ward.readVitals(na,first.admissionId)).length,2);
 await assert.rejects(()=>ward.readVitals(other,first.admissionId),e=>e.status===404);
 await assert.rejects(()=>ward.readVitals(docB,first.admissionId),e=>e.status===404);
 await assert.rejects(()=>direct(na,tx=>tx.$executeRaw`UPDATE cloud_emr.beds SET status='AVAILABLE' WHERE id='bed-a1'`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-inpatient] PASS admission handoff, ward-scoped beds, concurrent allocation, repeat observations and tenant/role restrictions");
}
main().catch(e=>{console.error("[cloud-inpatient] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
