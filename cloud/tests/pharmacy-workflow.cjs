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
async function main(){
 const a=actor(81,A),b=actor(82,B),na=actor(90,A),nb=actor(91,B),da=actor(92,A),docB=actor(93,B),ca=actor(86,A),cb=actor(87,B),phA=actor(61,A),phA2=actor(62,A),tech=actor(63,A),phB=actor(64,B);
 const p={firstName:"Fictional",lastName:"PharmacyWorkflow"};
 const vital={systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98};
 const sample={dose:"Synthetic",frequency:"Synthetic",duration:"Synthetic",route:"Synthetic"};
 async function setup(reg,nurse,doctor,service,drug,quantity){
  const patient=await desk.register(reg,p),visit=await desk.checkIn(reg,{patientId:patient.id,registrationServiceId:service});
  await clinical.triage(nurse,visit.id,vital);
  const e=(await clinical.start(doctor,visit.id)).encounterId;
  await clinical.save(doctor,e,{history:"Fictional history",plan:"Synthetic plan"});
  const rx=await orders.prescribe(doctor,e,{lines:[{...sample,drugItemId:drug,quantity}],requestId:randomUUID()});
  return {e,rx:rx.id};
 }
 const x=await setup(a,na,da,"free-a","drug-a",3),y=await setup(a,na,da,"free-a","drug-a",2),z=await setup(a,na,da,"free-a","drug-a",2),w=await setup(b,nb,docB,"free-b","drug-b",2),unpaid=await setup(a,na,da,"free-a","drug-a",1);
 async function pay(doc,cash,r,svc){const i=await consult.submit(doc,r.e,{consultationServiceId:svc});return consult.settle(cash,{invoiceId:i.invoiceId,amount:i.amount,requestId:randomUUID()});}
 assert.ok(!(await pharm.list(phA)).some(l=>l.encounterId===x.e));
 await pay(da,ca,x,"consult-a");await pay(da,ca,y,"consult-a");await pay(da,ca,z,"consult-a");await pay(docB,cb,w,"consult-b");
 await consult.submit(da,unpaid.e,{consultationServiceId:"consult-a"});
 const listA=await pharm.list(phA),listB=await pharm.list(phB);
 const lx=listA.find(l=>l.encounterId===x.e),ly=listA.find(l=>l.encounterId===y.e),lz=listA.find(l=>l.encounterId===z.e),lw=listB.find(l=>l.encounterId===w.e);
 assert.ok(lx&&ly&&lz&&lw);assert.ok(!listA.some(l=>l.encounterId===w.e||l.encounterId===unpaid.e));
 await assert.rejects(()=>pharm.list(tech),e=>e.status===403);
 await assert.rejects(()=>pharm.list(da),e=>e.status===403);
 const lots=await pharm.lots(phA,lx.id);assert.deepEqual(lots.map(l=>l.id),["lot-a"]);
 const request={lotId:"lot-a",quantity:1,requestId:randomUUID()};
 await assert.rejects(()=>pharm.dispense(phB,lx.id,request),e=>e.status===404);
 await assert.rejects(()=>pharm.dispense(tech,lx.id,request),e=>e.status===403);
 await assert.rejects(()=>pharm.dispense(phA,lx.id,{...request,lotId:"lot-b"}),e=>e.status===400);
 await assert.rejects(()=>pharm.dispense(phA,lx.id,{...request,lotId:"lot-expired"}),e=>e.status===400);
 await assert.rejects(()=>pharm.dispense(phA,lx.id,{...request,quantity:4}),e=>e.status===409);
 const replay=await Promise.all([pharm.dispense(phA,lx.id,request),pharm.dispense(phA,lx.id,request)]);
 assert.equal(replay[0].dispenseId,replay[1].dispenseId);assert.equal(replay.filter(v=>v.replayed).length,1);
 assert.equal(replay.find(v=>!v.replayed).prescriptionStatus,"PARTIAL");
 await assert.rejects(()=>pharm.dispense(phA,lx.id,{...request,quantity:2}),e=>e.status===409);
 const full=await pharm.dispense(phA,lx.id,{lotId:"lot-a",quantity:2,requestId:randomUUID()});assert.equal(full.prescriptionStatus,"DISPENSED");
 const race=await Promise.allSettled([pharm.dispense(phA,ly.id,{lotId:"lot-a",quantity:1,requestId:randomUUID()}),pharm.dispense(phA2,lz.id,{lotId:"lot-a",quantity:1,requestId:randomUUID()})]);
 assert.equal(race.filter(v=>v.status==="fulfilled").length,1);assert.equal(race.find(v=>v.status==="rejected").reason.status,409);
 assert.equal((await pharm.dispense(phB,lw.id,{lotId:"lot-b",quantity:2,requestId:randomUUID()})).prescriptionStatus,"DISPENSED");
 assert.ok(!(await pharm.list(phA)).some(l=>l.id===lx.id));
 await assert.rejects(()=>direct(phA,tx=>tx.$executeRaw`UPDATE cloud_emr.shop_stock SET quantity=999 WHERE id='stock-a'`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(phA,tx=>tx.$queryRaw`SELECT id FROM cloud_emr.dispenses`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-pharmacy] PASS paid worklist, pharmacist authorization, batch expiry, partial/full dispense, idempotency and concurrent stock exhaustion");
}
main().catch(e=>{console.error("[cloud-pharmacy] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
