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
 const na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A);
 const {createSCBU}=require("../server/scbu.cjs"),scbu=createSCBU(db,{secret});
 const x=(await postList(da))[0],y=(await postList(docB))[0],va=await labour.read(da,x.id),vb=await labour.read(docB,y.id);
 const first=va.deliveries[0],second=va.deliveries[1],b=vb.deliveries[0];
 const req=(a,o,w)=>scbu.request(a,o,w,"Synthetic admission diagnosis","Synthetic plan");
 await assert.rejects(()=>req(na,first.id,"scbu-a"),e=>e.status===403);
 await assert.rejects(()=>req(docB,first.id,"scbu-b"),e=>e.status===404);
 await assert.rejects(()=>req(da,second.id,"scbu-a"),e=>e.status===409);
 await assert.rejects(()=>req(da,first.id,"maternity-a"),e=>e.status===400);
 const race=await Promise.allSettled([req(da,first.id,"scbu-a"),req(da,first.id,"scbu-a")]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const n=race.find(v=>v.status==="fulfilled").value,m=await req(docB,b.id,"scbu-b");
 assert.notEqual(n.admissionId,va.record.admissionId);
 await assert.rejects(()=>scbu.allocate(nb,n.admissionId,"cot-b"),e=>e.status===404);
 await assert.rejects(()=>scbu.allocate(na,n.admissionId,"cot-b"),e=>e.status===409);
 await scbu.allocate(na,n.admissionId,"cot-a");await scbu.allocate(nb,m.admissionId,"cot-b");
 const obs={temperature:36.8,heartRate:130,spo2:98,urine:false,notes:"Synthetic neonatal observation"},at=()=>new Date().toISOString(),request=randomUUID();
 await assert.rejects(()=>scbu.record(na,va.record.admissionId,at(),obs,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>scbu.record(nb,n.admissionId,at(),obs,randomUUID()),e=>e.status===404);
 await assert.rejects(()=>scbu.record(na,n.admissionId,at(),{...obs,spo2:101},randomUUID()),e=>e.status===400);
 const o=await scbu.record(na,n.admissionId,at(),obs,request);assert.equal(o.newbornId,n.newbornId);
 await assert.rejects(()=>scbu.record(na,n.admissionId,at(),obs,request),e=>e.status===409);
 await scbu.record(docB,m.admissionId,at(),{spo2:0,notes:"Synthetic measurement"},randomUUID());
 const av=await scbu.read(da,n.admissionId),bv=await scbu.read(nb,m.admissionId);
 assert.equal(av.observations[0].urine,false);assert.equal(bv.observations[0].spo2,0);assert.equal(bv.observations[0].temperature,null);
 await assert.rejects(()=>scbu.read(nb,n.admissionId),e=>e.status===404);
 await assert.rejects(()=>direct(na,tx=>tx.$executeRaw`DELETE FROM cloud_emr.neonatal_observations WHERE id=${o.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-scbu] PASS separate admissions, cot allocation, native observations and isolation");
}
async function postList(auth){return direct(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.delivered_labour_worklist() AS result`)[0].result);}
main().catch(e=>{console.error("[cloud-scbu] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
