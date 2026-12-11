const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createHmoConfiguration}=require("../server/hmo-configuration.cjs"),hmo=createHmoConfiguration(db,{secret});
const {createHmoEligibility}=require("../server/hmo-eligibility.cjs"),elig=createHmoEligibility(db,{secret});
const {createHmoTariffs}=require("../server/hmo-tariffs.cjs"),tariff=createHmoTariffs(db,{secret});
const {createHmoClaims}=require("../server/hmo-claims.cjs"),claims=createHmoClaims(db,{secret});
const {createHmoConsultation}=require("../server/hmo-consultation.cjs"),insured=createHmoConsultation(db,{secret});
const {createClinicalWorkflow}=require("../server/clinical-workflow.cjs"),clinical=createClinicalWorkflow(db,{secret});
const {createDraftOrders}=require("../server/draft-orders.cjs"),orders=createDraftOrders(db,{secret});
const {createConsultationBilling}=require("../server/consultation-billing.cjs"),consult=createConsultationBilling(db,{secret});
async function main(){
 const admin=actor(96,A),adminB=actor(82,B),staff=actor(81,A),doc=actor(92,A),nurse=actor(90,A),cash=actor(86,A),cashB=actor(87,B);
 const plan=(await hmo.list(admin)).plans[0],date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 async function setup(tag){
  const p=await desk.register(staff,{firstName:"Fictional",lastName:"HmoLedger"+tag});
  const e=await elig.enrol(staff,p.id,plan.id,{membershipNo:"SYN-5960-"+tag,memberSuffix:"",relationship:"PRINCIPAL",principalId:null,validFrom:date(-2),validUntil:date(30)});
  await elig.verify(staff,e.id,{decision:"VERIFIED",source:"MANUAL",reference:"SYN-V-"+tag,notes:"Synthetic",validUntil:date(5)});
  const a=await elig.request(staff,e.id,"consult-a","Synthetic",randomUUID());await elig.decision(admin,a.id,{decision:"APPROVED",reference:"SYN-A-"+tag,notes:"Synthetic",expiresAt:new Date(Date.now()+86400000).toISOString()});
  const v=await desk.checkIn(staff,{patientId:p.id,registrationServiceId:"free-a"});await clinical.triage(nurse,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});
  const enc=(await clinical.start(doc,v.id)).encounterId;await clinical.save(doc,enc,{history:"Synthetic",plan:"Synthetic"});await insured.complete(doc,enc,"consult-a","Synthetic");
  const i=await insured.issue(admin,enc,e.id,a.id,true);await insured.copay(cash,i.invoiceId,"100.00",randomUUID());
  const c=await claims.draft(admin,i.invoiceId,e.id,"SYN-SOURCE-"+tag,"Synthetic");await claims.stage(admin,c.id,"SUBMITTED","SYN-SUB-"+tag,"Synthetic");return c;
 }
 const p=await setup("PARTIAL"),f=await setup("FULL"),r=await setup("REJECT");
 await assert.rejects(()=>claims.partialApproval(staff,p.id,"250.00","SYN-PARTIAL","Synthetic"),x=>x.status===403);
 await assert.rejects(()=>claims.partialApproval(adminB,p.id,"250.00","SYN-PARTIAL","Synthetic"),x=>x.status===404);
 await assert.rejects(()=>claims.partialApproval(admin,p.id,"400.00","SYN-PARTIAL","Synthetic"),x=>x.status===400);
 const a=await claims.partialApproval(admin,p.id,"250.00","SYN-PARTIAL","Synthetic disputed amount");assert.equal(a.disputedAmount,"150.00");
 await assert.rejects(()=>claims.settle(cash,p.id,"400.00","SYN-LEGACY","Synthetic",randomUUID()),x=>x.status===409);
 await assert.rejects(()=>claims.installment(cash,p.id,"251.00","SYN-EXCESS","Synthetic",randomUUID()),x=>x.status===400);
 await assert.rejects(()=>claims.installment(cashB,p.id,"100.00","SYN-XTENANT","Synthetic",randomUUID()),x=>x.status===404);
 const request=randomUUID(),one=await claims.installment(cash,p.id,"100.00","SYN-P1","Synthetic",request);assert.equal(one.approvedOutstanding,"150.00");
 assert.equal((await claims.installment(cash,p.id,"100.00","SYN-P1","Synthetic",request)).replayed,true);
 await assert.rejects(()=>claims.settle(cash,p.id,"100.00","SYN-P1","Synthetic",request),x=>x.status===409);
 await claims.installment(cash,p.id,"150.00","SYN-P2","Synthetic",randomUUID());
 const pv=await claims.read(staff,p.id);assert.equal(pv.status,"APPROVED");assert.equal(pv.amountReceived,"250.00");assert.equal(pv.approvedOutstanding,"0.00");assert.equal(pv.disputedAmount,"150.00");assert.equal(pv.financialReviewRequired,true);
 await assert.rejects(()=>claims.installment(cash,p.id,"1.00","SYN-NO","Synthetic",randomUUID()),x=>x.status===409);
 await claims.stage(admin,f.id,"APPROVED","SYN-FULL-APP","Synthetic","400.00");
 const race=await Promise.allSettled([claims.installment(cash,f.id,"250.00","SYN-F1","Synthetic",randomUUID()),claims.installment(cash,f.id,"250.00","SYN-F2","Synthetic",randomUUID())]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(race.find(x=>x.status==="rejected").reason.status,400);
 await claims.installment(cash,f.id,"150.00","SYN-F3","Synthetic",randomUUID());assert.equal((await claims.read(staff,f.id)).status,"PAID");
 await claims.stage(admin,r.id,"REJECTED","SYN-REJ-1","Synthetic missing supporting document");
 await assert.rejects(()=>claims.resubmit(staff,r.id,1,"SYN-CORR","Synthetic","SYN-RSUB-2"),x=>x.status===403);
 await assert.rejects(()=>claims.resubmit(adminB,r.id,1,"SYN-CORR","Synthetic","SYN-RSUB-2"),x=>x.status===404);
 const rev=await claims.resubmit(admin,r.id,1,"SYN-CORR-2","Synthetic corrected supporting evidence","SYN-RSUB-2");
 assert.equal(rev.submissionAttempt,2);assert.equal(rev.claimAmount,"400.00");
 await assert.rejects(()=>claims.resubmit(admin,r.id,1,"SYN-CORR","Synthetic","SYN-RSUB-2"),x=>x.status===409);
 await assert.rejects(()=>claims.stage(admin,r.id,"APPROVED","SYN-STALE-1","Synthetic","400.00"),x=>x.status===409);
 await assert.rejects(()=>claims.stageAttempt(admin,r.id,1,"APPROVED","SYN-STALE-2","Synthetic","400.00"),x=>x.status===409);
 await assert.rejects(()=>claims.partialApprovalAttempt(admin,r.id,1,"300.00","SYN-STALE-3","Synthetic"),x=>x.status===409);
 await claims.stageAttempt(admin,r.id,2,"ACKNOWLEDGED","SYN-ACK-2","Synthetic");
 await claims.stageAttempt(admin,r.id,2,"REJECTED","SYN-REJ-2","Synthetic second rejection");
 await assert.rejects(()=>claims.resubmit(admin,r.id,1,"SYN-CORR","Synthetic","SYN-RSUB-3"),x=>x.status===409);
 await claims.resubmit(admin,r.id,2,"SYN-CORR-3","Synthetic revised supporting evidence","SYN-RSUB-3");
 await claims.stageAttempt(admin,r.id,3,"APPROVED","SYN-APP-3","Synthetic","400.00");
 await claims.settle(cash,r.id,"400.00","SYN-REV-BANK","Synthetic",randomUUID());
 const rv=await claims.read(staff,r.id);assert.equal(rv.submissionAttempt,3);assert.equal(rv.status,"PAID");assert.equal(rv.history.filter(x=>x.stage==="REJECTED").length,2);assert.equal(rv.history.find(x=>x.stage==="PAID").attempt,3);
 const history=await claims.revisions(staff,r.id);assert.equal(history.revisions.length,2);assert.equal(history.revisions[0].prior_rejection_reason,"Synthetic missing supporting document");
 await assert.rejects(()=>claims.resubmit(admin,r.id,3,"SYN-CORR","Synthetic","SYN-RSUB-4"),x=>x.status===409);
 await assert.rejects(()=>direct(admin,tx=>tx.$executeRaw`DELETE FROM cloud_emr.cloud_hmo_claim_revisions WHERE claim_id=${r.id}`),x=>x.code==="P2010"&&String(x.meta?.code)==="42501");
 console.log("[cloud-hmo-ledger] PASS partial adjudication, concurrent installments, outstanding disputes and versioned resubmission");
}
main().catch(e=>{console.error("[cloud-hmo-ledger] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
