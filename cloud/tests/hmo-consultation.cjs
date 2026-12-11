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
 const admin=actor(96,A),adminB=actor(82,B),staff=actor(81,A),doc=actor(92,A),other=actor(94,A),nurse=actor(90,A),cash=actor(86,A),cashB=actor(87,B);
 const plan=(await hmo.list(admin)).plans[0],date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const patient=await desk.register(staff,{firstName:"Fictional",lastName:"InsuredConsultation"});
 const e=await elig.enrol(staff,patient.id,plan.id,{membershipNo:"SYN-55",memberSuffix:"",relationship:"PRINCIPAL",principalId:null,validFrom:date(-2),validUntil:date(30)});
 await elig.verify(staff,e.id,{decision:"VERIFIED",source:"MANUAL",reference:"SYN-55-V",notes:"Synthetic",validUntil:date(5)});
 await tariff.configure(admin,plan.id,"consult-a",{effectiveFrom:date(-1),effectiveUntil:date(15),gross:"500.00",covered:"400.00",copay:"100.00",authorizationRequired:true,contractReference:"SYN-55-T"});
 const a=await elig.request(staff,e.id,"consult-a","Synthetic",randomUUID());
 await elig.decision(admin,a.id,{decision:"APPROVED",reference:"SYN-55-A",notes:"Synthetic",expiresAt:new Date(Date.now()+86400000).toISOString()});
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 async function visit(p){const v=await desk.checkIn(staff,{patientId:p.id,registrationServiceId:"free-a"});await clinical.triage(nurse,v.id,vital);const enc=(await clinical.start(doc,v.id)).encounterId;await clinical.save(doc,enc,{history:"Fictional history",plan:"Fictional plan"});return enc;}
 const enc=await visit(patient);
 await assert.rejects(()=>insured.issue(admin,enc,e.id,a.id,true),x=>x.status===404);
 await assert.rejects(()=>insured.complete(other,enc,"consult-a","Synthetic"),x=>x.status===404);
 const completed=await insured.complete(doc,enc,"consult-a","Synthetic consultation complete");assert.equal(completed.status,"LOCKED");
 await assert.rejects(()=>consult.submit(doc,enc,{consultationServiceId:"consult-a"}),x=>[404,409].includes(x.status));
 await assert.rejects(()=>insured.issue(adminB,enc,e.id,a.id,true),x=>x.status===404);
 await assert.rejects(()=>insured.issue(admin,enc,e.id,null,true),x=>x.status===409);
 const race=await Promise.allSettled([insured.issue(admin,enc,e.id,a.id,true),insured.issue(admin,enc,e.id,a.id,true)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);const i=race.find(x=>x.status==="fulfilled").value;assert.equal(i.covered,"400.00");
 await assert.rejects(()=>claims.draft(admin,i.invoiceId,e.id,"Synthetic","Synthetic"),x=>x.status===409);
 await assert.rejects(()=>insured.copay(cashB,i.invoiceId,"100.00",randomUUID()),x=>x.status===404);
 await assert.rejects(()=>insured.copay(cash,i.invoiceId,"99.00",randomUUID()),x=>x.status===400);
 const req=randomUUID(),p=await insured.copay(cash,i.invoiceId,"100.00",req);assert.equal(p.remainingInsurerBalance,"400.00");
 assert.equal((await insured.copay(cash,i.invoiceId,"100.00",req)).replayed,true);
 const c=await claims.draft(admin,i.invoiceId,e.id,"Synthetic source reconciliation","Synthetic");assert.equal(c.amount,"400.00");
 await claims.stage(admin,c.id,"SUBMITTED","SYN-SUB-55","Synthetic");await claims.stage(admin,c.id,"APPROVED","SYN-APP-55","Synthetic","400.00");
 await claims.settle(cash,c.id,"400.00","SYN-BANK-55","Synthetic",randomUUID());assert.equal((await claims.read(staff,c.id)).status,"PAID");
 // Clinical closure needs no eligibility, payment or insurer approval.
 const p2=await desk.register(staff,{firstName:"Fictional",lastName:"Unverified"}),enc2=await visit(p2);
 assert.equal((await insured.complete(doc,enc2,"consult-a","Synthetic independent closure")).status,"LOCKED");
 await assert.rejects(()=>insured.issue(admin,enc2,e.id,a.id,true),x=>x.status===404);
 const p3=await desk.register(staff,{firstName:"Fictional",lastName:"OrderReview"}),enc3=await visit(p3);
 await orders.lab(doc,enc3,{serviceId:"lab-a",urgency:"ROUTINE",clinicalDetails:"Synthetic",requestId:randomUUID()});
 await assert.rejects(()=>insured.complete(doc,enc3,"consult-a","Synthetic"),x=>x.status===409);
 assert.equal((await clinical.read(doc,enc3)).status,"DRAFT");
 console.log("[cloud-hmo-consult] PASS actual consultation, no payment gate, native invoice, copay, claim and remittance");
}
main().catch(e=>{console.error("[cloud-hmo-consult] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
