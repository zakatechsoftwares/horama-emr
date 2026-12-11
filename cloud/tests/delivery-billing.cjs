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
 const cash=actor(86,A),{createDeliveryBilling}=require("../server/delivery-billing.cjs"),bill=createDeliveryBilling(db,{secret});
 const x=(await postList(da))[0],y=(await postList(docB))[0];
 await assert.rejects(()=>bill.issue(na,x.id,true),e=>e.status===403);
 await assert.rejects(()=>bill.issue(docB,x.id,true),e=>e.status===404);
 const pkg=await bill.issue(docB,y.id,true);assert.equal(pkg.status,"PACKAGE_REVIEW_REQUIRED");assert.equal(pkg.invoiceId,null);
 const race=await Promise.allSettled([bill.issue(da,x.id,true),bill.issue(da,x.id,true)]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 const inv=race.find(v=>v.status==="fulfilled").value;assert.equal(inv.babyCount,2);assert.equal(inv.amount,"2500.00");
 await assert.rejects(()=>bill.settle(da,inv.invoiceId,"2500.00",randomUUID()),e=>e.status===403);
 await assert.rejects(()=>bill.settle(cash,inv.invoiceId,"2499.00",randomUUID()),e=>e.status===400);
 const before=await bill.read(cash,inv.invoiceId);assert.equal(before.lines.length,1);assert.equal(before.lines[0].quantity,1);assert.equal(before.cashLedgerMatches,true);
 const req=randomUUID(),paid=await bill.settle(cash,inv.invoiceId,"2500.00",req);assert.equal(paid.status,"PAID");
 assert.equal((await bill.settle(cash,inv.invoiceId,"2500.00",req)).replayed,true);
 await assert.rejects(()=>bill.settle(cash,inv.invoiceId,"2500.00",randomUUID()),e=>e.status===409);
 assert.equal((await bill.read(cash,inv.invoiceId)).cashLedgerMatches,true);assert.equal((await bill.read(cash,inv.invoiceId)).balance,"0.00");
 await assert.rejects(()=>bill.read(docB,inv.invoiceId),e=>e.status===404);
 console.log("[cloud-delivery-billing] PASS one charge for twins, package review hold, settlement, replay and isolation");
}
async function postList(auth){return direct(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.delivered_labour_worklist() AS result`)[0].result);}
main().catch(e=>{console.error("[cloud-delivery-billing] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
