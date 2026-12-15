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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),other=actor(94,A),ca=actor(86,A),cb=actor(87,B);
 const p={firstName:"Fictional",lastName:"ConsultationBilling"};
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 async function encounter(reg,nurse,doctor,service){const patient=await desk.register(reg,p),visit=await desk.checkIn(reg,{patientId:patient.id,registrationServiceId:service});await clinical.triage(nurse,visit.id,vital);return (await clinical.start(doctor,visit.id)).encounterId;}
 const ea=await encounter(a,na,da,"free-a"),eb=await encounter(b,nb,docB,"free-b"),urgent=await encounter(a,na,da,"free-a");
 const feeA={consultationServiceId:"consult-a"},feeB={consultationServiceId:"consult-b"};
 const draft={history:"Fictional history",plan:"Fictional plan"};
 const lab={serviceId:"lab-a",urgency:"ROUTINE",clinicalDetails:"Synthetic only",requestId:randomUUID()};
 const rx={drugItemId:"drug-a",dose:"Synthetic",frequency:"Synthetic",duration:"Synthetic",route:"Synthetic",quantity:3};
 await assert.rejects(()=>consult.submit(da,ea,feeA),e=>e.status===400);
 await clinical.save(da,ea,draft);await clinical.save(docB,eb,draft);await clinical.save(da,urgent,draft);
 await orders.lab(da,ea,lab);
 await orders.prescribe(da,ea,{lines:[rx],requestId:randomUUID()});
 await orders.prescribe(docB,eb,{lines:[{...rx,drugItemId:"drug-b",quantity:2}],requestId:randomUUID()});
 await orders.lab(da,urgent,{...lab,urgency:"URGENT",requestId:randomUUID()});
 await assert.rejects(()=>consult.submit(da,urgent,feeA),e=>e.status===400);
 await assert.rejects(()=>consult.submit(other,ea,feeA),e=>e.status===404);
 await assert.rejects(()=>consult.submit(na,ea,feeA),e=>e.status===403);
 await assert.rejects(()=>consult.submit(da,eb,feeA),e=>e.status===404);
 await assert.rejects(()=>consult.submit(da,ea,feeB),e=>e.status===400);
 await assert.rejects(()=>consult.submit(da,ea,{...feeA,amount:"1.00"}),e=>e.status===400);
 const race=await Promise.allSettled([consult.submit(da,ea,feeA),consult.submit(da,ea,feeA)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
 assert.ok([404,409].includes(race.find(x=>x.status==="rejected").reason.status));
 const ia=race.find(x=>x.status==="fulfilled").value,ib=await consult.submit(docB,eb,feeB);
 assert.equal(ia.amount,"2050.75");assert.equal(ia.lineCount,3);assert.equal(ib.amount,"1400.00");assert.equal(ib.lineCount,2);
 assert.equal((await clinical.read(da,ea)).status,"SUBMITTED");
 await assert.rejects(()=>clinical.save(da,ea,draft),e=>e.status===404);
 await assert.rejects(()=>orders.lab(da,ea,{...lab,requestId:randomUUID()}),e=>e.status===404);
 const payment={invoiceId:ia.invoiceId,amount:ia.amount,requestId:randomUUID()};
 await assert.rejects(()=>consult.settle(da,payment),e=>e.status===403);
 await assert.rejects(()=>consult.settle(cb,payment),e=>e.status===404);
 await assert.rejects(()=>consult.settle(ca,{...payment,amount:"2050.74"}),e=>e.status===400);
 await assert.rejects(()=>consult.settle(ca,{...payment,amount:"2050.76"}),e=>e.status===400);
 const pay=await Promise.all([consult.settle(ca,payment),consult.settle(ca,payment)]);
 assert.equal(pay[0].receiptNo,pay[1].receiptNo);assert.equal(pay.filter(x=>x.replayed).length,1);
 assert.equal(pay.find(x=>!x.replayed).visitStatus,"WAITING_RESULTS");
 await assert.rejects(()=>consult.settle(ca,{...payment,requestId:randomUUID()}),e=>e.status===409);
 const payB=await consult.settle(cb,{invoiceId:ib.invoiceId,amount:ib.amount,requestId:payment.requestId});
 assert.equal(payB.visitStatus,"WAITING_PHARMACY");
 await assert.rejects(()=>billing.settle(ca,payment),e=>e.status===404);
 await assert.rejects(()=>direct(ca,tx=>tx.$executeRaw`UPDATE cloud_emr.invoices SET "balanceDue"=0 WHERE id=${ia.invoiceId}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-consult-billing] PASS submission, exact catalog totals, draft freeze, urgent rejection, tenant/role checks, cash idempotency and queue routing");
}
main().catch(e=>{console.error("[cloud-consult-billing] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
