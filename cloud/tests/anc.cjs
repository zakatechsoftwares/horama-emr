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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A);
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 async function setup(reg,nurse,doc,service){const p=await desk.register(reg,{firstName:"Fictional",lastName:"ANC"});const v=await desk.checkIn(reg,{patientId:p.id,registrationServiceId:service});await clinical.triage(nurse,v.id,vital);return (await clinical.start(doc,v.id)).encounterId;}
 const ea=await setup(a,na,da,"free-a"),eb=await setup(b,nb,docB,"free-b");
 const d={gravida:3,para:1,miscarriages:1,livingChildren:2,lmp:null,edd:null,egaAtBooking:null};
 await assert.rejects(()=>anc.book(na,ea,d),e=>e.status===403);
 await assert.rejects(()=>anc.book(other,ea,d),e=>e.status===404);
 await assert.rejects(()=>anc.book(da,eb,d),e=>e.status===404);
 await assert.rejects(()=>anc.book(da,ea,{...d,gravida:0}),e=>e.status===400);
 const race=await Promise.allSettled([anc.book(da,ea,d),anc.book(da,ea,d)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(race.find(x=>x.status==="rejected").reason.status,409);
 const ba=race.find(x=>x.status==="fulfilled").value,bb=await anc.book(docB,eb,{...d,gravida:1,para:0,miscarriages:0,livingChildren:0});
 assert.match(ba.ancNumber,/^ANC\/\d{4}\/0001$/);assert.equal(ba.ancNumber,bb.ancNumber);
 const f={gestationalAgeDays:198,gestationalAgeByScanDays:200,fundalHeightCm:28,weightKg:70,fetalHeartSounds:"Synthetic finding",bpMmhg:"120/80",urineProtein:null,managementPlan:"Synthetic plan",presentingComplaint:"Fictional complaint"};
 await assert.rejects(()=>anc.followup(other,ba.id,f,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>anc.followup(docB,ba.id,f,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>anc.followup(na,ba.id,f,randomUUID()),e=>e.status===403);
 await assert.rejects(()=>anc.followup(da,ba.id,{...f,gestationalAgeDays:198.5},randomUUID()),e=>e.status===400);
 await assert.rejects(()=>anc.followup(da,ba.id,{...f,patientId:bb.patientId},randomUUID()),e=>e.status===400);
 const rid=randomUUID();const dup=await Promise.allSettled([anc.followup(da,ba.id,f,rid),anc.followup(da,ba.id,f,rid)]);
 assert.equal(dup.filter(x=>x.status==="fulfilled").length,1);assert.equal(dup.find(x=>x.status==="rejected").reason.status,409);
 const next=await Promise.all([anc.followup(da,ba.id,{managementPlan:"Fictional plan two"},randomUUID()),anc.followup(da,ba.id,{managementPlan:"Fictional plan three"},randomUUID())]);
 assert.deepEqual(next.map(x=>x.visitNumber).sort(),[2,3]);
 await anc.followup(docB,bb.id,{managementPlan:"Fictional B"},rid);
 const r=await anc.read(da,ba.id);assert.equal(r.booking.lmp,null);assert.equal(r.booking.livingChildren,2);assert.equal(r.visits[0].gestationalAgeByScanDays,200);assert.equal(r.visits[0].urineProtein,null);assert.equal(r.visits[1].weightKg,null);
 await assert.rejects(()=>anc.read(other,ba.id),e=>e.status===404);
 await assert.rejects(()=>anc.read(docB,ba.id),e=>e.status===404);
 await assert.rejects(()=>direct(da,tx=>tx.$executeRaw`UPDATE cloud_emr.anc_bookings SET status='DELIVERED' WHERE id=${ba.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-anc] PASS hospital booking numbers, duplicate prevention, assigned care, explicit dating, followup sequencing and unknown measurements");
}
main().catch(e=>{console.error("[cloud-anc] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
