const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
async function main(){
 const a=actor(81,A),b=actor(82,B),ca=actor(86,A),cb=actor(87,B);
 const p={firstName:"Fictional",lastName:"CashBilling"};
 const pa=await desk.register(a,p),pb=await desk.register(b,p),pending=await desk.register(a,p);
 const ia={patientId:pa.id,registrationServiceId:"paid-a"},ib={patientId:pb.id,registrationServiceId:"paid-b"};
 await assert.rejects(()=>billing.issue(ca,ia),e=>e.status===403);
 await assert.rejects(()=>billing.issue(a,{...ia,patientId:pb.id}),e=>e.status===404);
 await assert.rejects(()=>billing.issue(a,{...ia,registrationServiceId:"paid-b"}),e=>e.status===400);
 await assert.rejects(()=>billing.issue(a,{...ia,registrationServiceId:"free-a"}),e=>e.status===400);
 const race=await Promise.allSettled([billing.issue(a,ia),billing.issue(a,ia)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(race.find(x=>x.status==="rejected").reason.status,409);
 const inv=race.find(x=>x.status==="fulfilled").value,invB=await billing.issue(b,ib);
 assert.equal(inv.amount,"1500.00");assert.equal(invB.amount,"2500.75");assert.equal(inv.status,"WAITING_PAYMENT");
 await billing.issue(a,{patientId:pending.id,registrationServiceId:"paid-a"});
 const cash={invoiceId:inv.invoiceId,amount:"1500.00",requestId:randomUUID()};
 await assert.rejects(()=>billing.settle(a,cash),e=>e.status===403);
 await assert.rejects(()=>billing.settle(cb,cash),e=>e.status===404);
 await assert.rejects(()=>billing.settle(ca,{...cash,amount:"1499.99"}),e=>e.status===400);
 await assert.rejects(()=>billing.settle(ca,{...cash,amount:"1500.01"}),e=>e.status===400);
 await assert.rejects(()=>billing.settle(ca,{...cash,amount:"1500.001"}),e=>e.status===400);
 const payments=await Promise.all([billing.settle(ca,cash),billing.settle(ca,cash)]);
 assert.equal(payments[0].paymentId,payments[1].paymentId);assert.equal(payments[0].receiptNo,payments[1].receiptNo);assert.equal(payments.filter(x=>x.replayed).length,1);
 await assert.rejects(()=>billing.settle(ca,{...cash,requestId:randomUUID()}),e=>e.status===409);
 const second=await billing.settle(cb,{invoiceId:invB.invoiceId,amount:"2500.75",requestId:cash.requestId});
 assert.notEqual(second.paymentId,payments[0].paymentId);
 await assert.rejects(()=>direct(ca,tx=>tx.$executeRaw`UPDATE cloud_emr.invoices SET "paidAmount"=0 WHERE id=${inv.invoiceId}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(ca,tx=>tx.$queryRaw`SELECT id FROM cloud_emr.payments`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>db.$queryRaw`SELECT cloud_emr.issue_registration_fee(${pa.id},'paid-a')`,e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-billing] PASS atomic invoice issuance, exact cash, cashier role, cross-tenant denial, duplicate race and idempotent receipt");
}
main().catch(e=>{console.error("[cloud-billing] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
