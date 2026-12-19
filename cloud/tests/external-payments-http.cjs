// Real restricted Prisma/PostgreSQL and loopback HTTP; fictional users/amounts, in-memory OTP email.
// Never run against a non-disposable database.
const assert=require("node:assert/strict");
const {randomUUID,randomBytes}=require("node:crypto");
const {once}=require("node:events");
const path=require("node:path");
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
assert.equal(process.env.DATABASE_URL,"postgresql://zak_ci_horama:ci-horama-disposable-only@127.0.0.1:5432/zakatech_cloud_ci?schema=cloud_emr");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),
 CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",JWT_SECRET:randomBytes(32).toString("hex"),
 RESEND_API_KEY:"test-only-not-a-key",CLOUD_INVITE_FROM:"Zakatech CI <ci@example.test>"});
require("ts-node/register/transpile-only");
const root="../../packages/emr-backend/src/";
const {tenantMiddleware,runInHospital}=require(root+"lib/tenant");
const prisma=require(root+"lib/prisma").default;
const email=require(root+"services/cloudEmail");
const legacy=require(root+"services/emailService");
legacy.sendEmail=async()=>{throw new Error("Cloud must not use the Enterprise Gmail helper");};
const messages=new Map();
// Stub before mounting the real authenticated finance router. No real email/provider calls.
email.sendCloudEmail=async(to,subject,body,seed)=>{
 assert.match(seed,/^external-payment:[0-9a-f-]{36}$/);
 assert.equal(subject,"Confirm external payment recording");
 assert.match(to,/@example\.test$/);
 const otp=body.match(/Your code: (\d{6})/);
 assert(otp);messages.set(to,otp[1]);return {messageId:"fictional-delivery"};
};
const express=require("express"),jwt=require("jsonwebtoken");
const finance=require(root+"controllers/financeController").default;
const requisitions=require(root+"controllers/requisitionsController").default;
const hA="10000000-0000-4000-8000-000000000001",hB="10000000-0000-4000-8000-000000000002";
const a={id:"ci-external-http-a",email:"external-a@example.test",role:"PROPRIETOR",h:hA};
const b={id:"ci-external-http-b",email:"external-b@example.test",role:"PROPRIETOR",h:hB};
const accountant={id:"ci-external-http-accountant",email:"external-accountant@example.test",role:"ACCOUNTANT",h:hA};
const inactive={id:"ci-external-http-inactive",email:"external-inactive@example.test",role:"PROPRIETOR",h:hA};
const makeToken=(s,role=s.role)=>jwt.sign({sub:s.id,hid:s.h,role,email:s.email,firstName:"Fictional",lastName:"Test"},process.env.JWT_SECRET,{expiresIn:"30m"});
async function staff(s,isActive=true){
 await runInHospital(s.h,()=>prisma.user.create({data:{id:s.id,staffId:s.id,email:s.email,passwordHash:"DISABLED",firstName:"Fictional",lastName:"Test",role:s.role,isActive}}));
}
async function expense(id,amount="123.45"){
 await runInHospital(hA,()=>prisma.expense.create({data:{id,amount,category:"SUPPLIES",description:"Fictional external expense",recordedById:a.id,status:"DRAFT"}}));
 return {kind:"EXPENSE",id,amount,method:"BANK_TRANSFER",reference:"CI-EXT-"+id};
}
async function payroll(id,userId,amount="200.00"){
 await runInHospital(hA,()=>prisma.payroll.create({data:{id,userId,monthYear:"2030-01",baseSalary:amount,netPay:amount,status:"DRAFT"}}));
 return {kind:"PAYROLL",id,amount,method:"CASH",reference:"CI-EXT-"+id};
}
async function state(e){
 return runInHospital(hA,async()=>{
  const row=e.kind==="EXPENSE"?await prisma.expense.findUnique({where:{id:e.id}}):await prisma.payroll.findUnique({where:{id:e.id}});
  const [audit]=await prisma.$queryRaw`SELECT reference,amount::text,method,actor_id FROM cloud_core.horama_external_payments WHERE expense_id=${e.id} OR payroll_id=${e.id}`;
  return {status:row.status,audit};
 });
}
async function countReceipts(h){
 const [row]=await runInHospital(h,()=>prisma.$queryRaw`SELECT count(*)::int AS n FROM cloud_core.horama_external_payments`);
 return row.n;
}
const wrongCode=otp=>otp==="000000"?"111111":"000000";
(async()=>{
 for(const s of [a,b,accountant,inactive])await staff(s,s!==inactive);
 const e1=await expense(randomUUID()),e2=await expense(randomUUID()),e3=await expense(randomUUID());
 const p1=await payroll(randomUUID(),accountant.id),p2=await payroll(randomUUID(),a.id);
 const app=express();app.use(express.json(),tenantMiddleware);app.use("/api/finance",finance);app.use("/api/requisitions",requisitions);
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/";
 const call=async(route,actor,body,method="POST",role)=>{
  const headers={"Content-Type":"application/json"};
  if(actor)headers.Authorization="Bearer "+makeToken(actor,role);
  const r=await fetch(base+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,data:await r.json()};
 };
 const challenge=(actor,entries,role)=>call("finance/cloud/external-payments/challenge",actor,{entries,paidOutsideEmr:true},"POST",role);
 const confirm=(actor,entries,id,otp)=>call("finance/cloud/external-payments/confirm",actor,{entries,challengeId:id,otp,paidOutsideEmr:true});
 async function start(entries){
  const r=await challenge(a,entries);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.otp,undefined);
  const otp=messages.get(a.email);assert.match(otp,/^\d{6}$/);return [r.data.challengeId,otp];
 }
 try{
  assert.equal((await challenge(null,[e1])).status,401);
  assert.equal((await challenge(accountant,[e1])).status,403);
  assert.equal((await challenge(accountant,[e1],"PROPRIETOR")).status,403); // stale/incorrect role in signed token
  assert.equal((await challenge(inactive,[e1])).status,403);
  assert.equal((await challenge(b,[e1])).status,409);
  assert.equal((await call("finance/expenses/bulk-pay",a,{expenseIds:[e1.id],otp:"123456"})).status,403);
  assert.equal((await call("finance/payroll/2030-01/pay",a,{otp:"123456"})).status,403);
  assert.equal((await call("finance/payroll/validate-account",a,{bankName:"fictional",accountNumber:"0000000000"})).status,403);
  assert.equal((await call("finance/wallet-balance",a,undefined,"GET")).status,403);
  const before=await countReceipts(hA);
  const [id,otp]=await start([e1,e2]);
  assert.equal((await confirm(a,[e1,e2],id,wrongCode(otp))).status,401);
  assert.equal((await confirm(a,[{...e1,reference:"CHANGED-REF"},e2],id,otp)).status,409);
  assert.equal((await confirm(b,[e1,e2],id,otp)).status,409);
  assert.equal((await state(e1)).status,"DRAFT");
  const concurrent=await Promise.all([confirm(a,[e1,e2],id,otp),confirm(a,[e1,e2],id,otp)]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
  assert.equal(concurrent.find(r=>r.status===200).data.transferInitiated,false);
  for(const e of [e1,e2]){
   const row=await state(e);assert.equal(row.status,"PAID");assert.equal(row.audit.reference,e.reference.toUpperCase());assert.equal(row.audit.amount,e.amount);assert.equal(row.audit.actor_id,a.id);
  }
  assert.equal(await countReceipts(hA),before+2);assert.equal(await countReceipts(hB),0);
  assert.equal((await challenge(a,[{...e3,reference:e1.reference}])).status,409);
  const [payId,payOtp]=await start([p1,p2]);
  await runInHospital(hA,()=>prisma.payroll.update({where:{id:p2.id},data:{netPay:"201.00"}}));
  assert.equal((await confirm(a,[p1,p2],payId,payOtp)).status,409);
  assert.equal((await state(p1)).status,"DRAFT");assert.equal((await state(p2)).status,"DRAFT");assert.equal(await countReceipts(hA),before+2);
  await runInHospital(hA,()=>prisma.payroll.update({where:{id:p2.id},data:{netPay:p2.amount}}));
  assert.equal((await confirm(a,[p1,p2],payId,payOtp)).status,200);
  const [lockedId,lockedOtp]=await start([e3]);
  for(let n=0;n<5;n++)assert.equal((await confirm(a,[e3],lockedId,wrongCode(lockedOtp))).status,401);
  assert.equal((await confirm(a,[e3],lockedId,lockedOtp)).status,409);
  assert.equal((await challenge(a,[e3])).status,429);
  assert.equal((await state(e3)).status,"DRAFT");
  const requisitionId=randomUUID();
  await runInHospital(hA,()=>prisma.purchaseRequisition.create({data:{id:requisitionId,requestedById:accountant.id,department:"ADMIN",itemDescription:"Fictional supplies",quantity:1,estimatedCost:"130.00",status:"REVIEWED"}}));
  const approved=await call("requisitions/"+requisitionId+"/status",a,{status:"APPROVED",reviewNotes:"Fictional approval"},"PATCH");
  assert.equal(approved.status,200,JSON.stringify(approved.data));assert(approved.data.expenseId);
  const linked=await state({kind:"EXPENSE",id:approved.data.expenseId});assert.equal(linked.status,"DRAFT");assert.equal(linked.audit,undefined);
  assert.equal((await call("requisitions/"+requisitionId+"/status",a,{status:"APPROVED"},"PATCH")).status,400);
  console.log("PASS external finance HTTP: restricted tenant DB, real JWT roles, mocked email, exact batch, replay/race, lockout, rollback, legacy guard and pending requisition");
 }finally{server.close();}
})().then(()=>process.exit(0),error=>{console.error(error);process.exit(1);});
