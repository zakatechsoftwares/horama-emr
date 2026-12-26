// Phase 6 browser rehearsal. Full Cloud Next UI + actual authentication and payment routers,
// with a disposable CI database. No Railway/database/service credentials or real providers.
"use strict";
const assert=require("node:assert/strict");
const {randomBytes,randomUUID}=require("node:crypto");
const {once}=require("node:events");
const {spawn}=require("node:child_process");
const path=require("node:path");
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
assert.equal(process.env.DATABASE_URL,"postgresql://zak_ci_horama:ci-horama-disposable-only@127.0.0.1:5432/zakatech_cloud_ci?schema=cloud_emr");
Object.assign(process.env,{
 TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),
 CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",
 JWT_SECRET:randomBytes(32).toString("hex"),JWT_REFRESH_SECRET:randomBytes(32).toString("hex"),
 CLOUD_MERCHANT_SANDBOX_MODE:"off",CLOUD_MERCHANT_TEST_CHECKOUT:"off",CLOUD_MERCHANT_TEST_WEBHOOKS:"off"
});
require("ts-node/register/transpile-only");
const {chromium}=require("playwright");
const express=require("express"),cors=require("cors"),bcrypt=require("bcryptjs");
const root="../../packages/emr-backend/src/";
const prisma=require(root+"lib/prisma").default;
const {runInHospital,tenantMiddleware,setHospitalCodeResolver,currentHospital}=require(root+"lib/tenant");
const hA="10000000-0000-4000-8000-000000000001",hB="10000000-0000-4000-8000-000000000002";
const suffix=randomUUID().slice(0,8),password=randomBytes(20).toString("hex");
const origin="http://127.0.0.1:3101";
const actor=(h,role)=>({h,role,id:"ci-browser-"+role.toLowerCase()+"-"+suffix,email:"ci-browser-"+role.toLowerCase()+"-"+suffix+"@example.test"});
const cashier=actor(hA,"CASHIER"),accountant=actor(hA,"ACCOUNTANT"),other=actor(hB,"CASHIER");
other.id+="-other";other.email="ci-browser-other-"+suffix+"@example.test";
const ids={patientId:randomUUID(),invoiceId:randomUUID(),invoiceNo:"CI-BROWSER-"+suffix,hospitalNumber:"CI-B-"+suffix};
const otherId=randomUUID();
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const ref=label=>"CI-BROWSER-"+suffix+"-"+label;
async function populate(){
 for(const a of [cashier,accountant,other]){
  await runInHospital(a.h,()=>prisma.user.create({data:{id:a.id,staffId:a.id,email:a.email,passwordHash:bcrypt.hashSync(password,4),firstName:"Fictional",lastName:"Browser "+a.role,role:a.role,isActive:true}}));
 }
 await runInHospital(hA,async()=>{
  await prisma.patient.create({data:{id:ids.patientId,hospitalNumber:ids.hospitalNumber,firstName:"Fictional",lastName:"Browser Patient",paymentType:"OUT_OF_POCKET",registeredById:cashier.id,walletBalance:"0.00"}});
  await prisma.invoice.create({data:{id:ids.invoiceId,invoiceNo:ids.invoiceNo,patientId:ids.patientId,totalAmount:"1000.00",netAmount:"1000.00",balanceDue:"1000.00",paymentType:"OUT_OF_POCKET",status:"ISSUED"}});
 });
 await runInHospital(hB,()=>prisma.patient.create({data:{id:otherId,hospitalNumber:"CI-OTHER-"+suffix,firstName:"Fictional",lastName:"Other Hospital",paymentType:"OUT_OF_POCKET",registeredById:other.id,walletBalance:"0.00"}}));
}
async function snapshot(){
 return runInHospital(hA,async()=>{
  const [p,i,w,ps]=await Promise.all([
   prisma.patient.findUnique({where:{id:ids.patientId}}),
   prisma.invoice.findUnique({where:{id:ids.invoiceId}}),
   prisma.patientWalletTransaction.findMany({where:{patientId:ids.patientId}}),
   prisma.payment.findMany({where:{invoiceId:ids.invoiceId}})
  ]);
  return {wallet:Number(p.walletBalance),paid:Number(i.paidAmount),due:Number(i.balanceDue),deposits:w.length,payments:ps.length,refs:w.map(r=>r.reference)};
 });
}
async function ready(child){
 // Wait for the child to start before navigating; the actual page is compiled by Next on request.
 const limit=Date.now()+90000;
 while(Date.now()<limit){
  assert.equal(child.exitCode,null,"Next development server exited");
  try{const result=await fetch(origin+"/login?hospital=pilot-browser-a",{signal:AbortSignal.timeout(45000)});if(result.ok)return;}catch{}
  await wait(500);
 }
 throw new Error("Cloud browser test web server not ready");
}
async function signIn(page,user,code,home){
 await page.goto(origin+"/login?hospital="+code,{timeout:90000,waitUntil:"domcontentloaded"});
 // The sign-in form is in SSR HTML before React attaches submit handlers. Wait for the
 // hospital lookup to complete in the hydrated browser before interacting.
 await page.getByRole("heading",{name:code==="pilot-browser-a"?"Fictional Payment Pilot A":"Fictional Payment Pilot B",exact:true}).waitFor({timeout:60000});
 await page.locator("#email").fill(user.id,{timeout:60000});
 await page.locator("#password").fill(password);
 const response=page.waitForResponse(r=>r.url().endsWith("/api/auth/login")&&r.request().method()==="POST");
 await page.getByRole("button",{name:"Sign In",exact:true}).click();
 assert.equal((await response).status(),200,"real sign-in must succeed");
 await page.waitForURL("**/"+home,{timeout:90000});
}
async function choose(scope,page,current,desired){
 await scope.getByRole("button",{name:current,exact:false}).click();
 const search=page.getByPlaceholder("Type to search...");
 await search.fill(desired);
 await search.press("Enter");
}
async function main(){
 await populate();
 setHospitalCodeResolver(async code=>code==="pilot-browser-a"?{id:hA,name:"Fictional Payment Pilot A"}:code==="pilot-browser-b"?{id:hB,name:"Fictional Payment Pilot B"}:null);
 const app=express();
 app.use(cors({origin}),express.json(),tenantMiddleware);
 let legacyCalls=0;
 app.use((req,res,next)=>{
  if(req.path.includes("moniepoint")||req.path.includes("monnify")||req.path.includes("whatsapp")||req.path.includes("/merchant-connections")){
   legacyCalls++;return res.status(403).json({error:"No external integration in fictional browser test"});
  }
  next();
 });
 // Hospital discovery/branding and notifications are fixture-only presentation endpoints.
 // Login, invoice queries, invoice payments and wallet posting use the actual production routers.
 app.get("/api/cloud/hospital",(req,res)=>res.json({name:currentHospital()===hB?"Fictional Payment Pilot B":"Fictional Payment Pilot A"}));
 app.get("/api/cloud/branding",(req,res)=>res.json({name:currentHospital()===hB?"Fictional Payment Pilot B":"Fictional Payment Pilot A",code:currentHospital()===hB?"pilot-browser-b":"pilot-browser-a"}));
 app.get("/api/notifications",(req,res)=>res.json({notifications:[],unreadCount:0}));
 app.use("/api/auth",require(root+"controllers/authController").default);
 app.use("/api/billing",require(root+"controllers/billingController").default);
 app.use("/api/payments",require(root+"controllers/paymentsController").default);
 app.use("/api/patient-wallet",require(root+"controllers/patientWalletController").default);
 app.use((req,res)=>res.status(404).json({error:"Not part of this focused browser rehearsal"}));
 app.use((err,req,res,next)=>{console.error("Pilot API error:",err.message);res.status(500).json({error:"Pilot API error"});});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const apiOrigin="http://127.0.0.1:"+server.address().port;
 // Exercise the actual durable Prisma throttle, not a mocked auth response. The same
 // typed ID is blocked in hospital B but may still sign in at hospital A.
 const invalidLogin=code=>fetch(apiOrigin+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({hospital:code,email:cashier.id,password:"fictional-wrong-password"})});
 assert.equal((await invalidLogin("pilot-browser-a")).status,401,"failed password must not produce a server error");
 for(let i=0;i<5;i++)assert.equal((await invalidLogin("pilot-browser-b")).status,401,"failed login must record durable failure");
 const blocked=await invalidLogin("pilot-browser-b");
 assert.equal(blocked.status,429,"durable threshold must still block the sixth attempt");
 assert.ok(Number(blocked.headers.get("retry-after"))>0,"throttle requires Retry-After");
 console.log("Pilot browser: failed login and tenant-scoped durable throttle verified");
 const nextBin=require.resolve("next/dist/bin/next");
 const child=spawn(process.execPath,[nextBin,"dev","--hostname","127.0.0.1","--port","3101"],{
  cwd:path.resolve(__dirname,"../../packages/emr-web"),stdio:["ignore","pipe","pipe"],detached:true,
  env:{...process.env,NEXT_PUBLIC_CLOUD_MODE:"on",NEXT_PUBLIC_CLOUD_PAYMENT_PILOT:"on",NEXT_PUBLIC_API_URL:apiOrigin,NEXT_PUBLIC_WS_URL:apiOrigin.replace("http:","ws:")+"/ws",NEXT_TELEMETRY_DISABLED:"1"}
 });
 child.stdout.on("data",b=>process.stdout.write(b));
 child.stderr.on("data",b=>process.stderr.write(b));
 let browser;
 try{
  await ready(child);
  browser=await chromium.launch({headless:true});
  async function newContext(){
   const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
   await ctx.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin||u.origin===apiOrigin)return route.continue();
    return route.abort();
   });
   return ctx;
  }
  const ctx=await newContext(),page=await ctx.newPage();
  page.setDefaultTimeout(30000);
  await signIn(page,cashier,"pilot-browser-a","cashier");
  console.log("Pilot browser: cashier authenticated");
  const row=page.getByRole("row").filter({hasText:ids.invoiceNo});
  await row.waitFor({timeout:90000});
  await row.getByTitle("Recharge patient wallet").click();
  const modal=page.locator(".modal-content").filter({hasText:"Recharge Wallet"});
  const amount=modal.getByPlaceholder("e.g. 20000"),reference=modal.getByPlaceholder("External payment reference or cash receipt number");
  const submit=modal.getByRole("button",{name:"Record deposit",exact:true});
  assert.equal(await modal.locator("select option[value=PAYMENT_LINK]").count(),0);
  async function deposit(value,label,status=201){
   await amount.fill(String(value));
   if(label)await reference.fill(label);
   const response=page.waitForResponse(r=>r.url().endsWith("/api/patient-wallet/"+ids.patientId+"/deposit")&&r.request().method()==="POST");
   await submit.click();
   const r=await response;assert.equal(r.status(),status,"wallet posting status");
   if(status===201){
    await page.waitForFunction(()=>document.querySelector(".modal-content input[type=number]")?.value==="");
   }
  }
  await deposit(100,ref("cash"));
  await choose(modal,page,"Cash already received","External POS");
  await amount.fill("125");
  assert.equal(await reference.evaluate(e=>e.validity.valueMissing),true,"POS reference must be required");
  await deposit(125,ref("pos"));
  await choose(modal,page,"External POS","Bank transfer");
  assert.equal(await reference.evaluate(e=>e.validity.valueMissing),true,"bank reference must be required");
  await deposit(75,ref("transfer"));
  await deposit(75,ref("transfer"),409);
  let state=await snapshot();
  assert.equal(state.wallet,300);assert.equal(state.deposits,3);
  assert.equal(state.paid,0);assert.equal(state.due,1000);
  console.log("Pilot browser: three wallet deposits and duplicate rejection verified");
  await modal.getByRole("button",{name:"Close",exact:true}).click();
  await row.getByRole("link",{name:"Process",exact:true}).click();
  await page.waitForURL("**/cashier/invoices/"+ids.invoiceId,{timeout:90000});
  const form=page.locator("form").filter({has:page.getByRole("button",{name:/Fill full balance/})});
  await form.waitFor({timeout:90000});
  const disabledCheckout=page.waitForResponse(r=>r.url().endsWith("/api/payments/pilot-checkout"));
  await page.getByRole("button",{name:"Create test link"}).click();
  assert.equal((await disabledCheckout).status(),403);
  const invoiceAmount=form.locator("input[type=number]");
  await invoiceAmount.fill("1001");
  await page.getByText(/More than the balance due/).waitFor();
  assert.equal(await form.getByRole("button",{name:/Record Payment/i}).isDisabled(),true,"overpayment must not be submitted");
  await page.getByText(/Do not reuse the external reference/).waitFor();
  await invoiceAmount.fill("200");
  await choose(form,page,"Cash","External POS");
  const invoiceRef=form.getByPlaceholder("Transaction reference...");
  assert.equal(await invoiceRef.evaluate(e=>e.validity.valueMissing),true);
  await invoiceRef.fill(ref("invoice-pos"));
  const paymentResponse=page.waitForResponse(r=>r.url().endsWith("/api/payments")&&r.request().method()==="POST");
  await form.getByRole("button",{name:"Record verified payment",exact:true}).click();
  assert.equal((await paymentResponse).status(),201);
  state=await snapshot();assert.equal(state.paid,200);assert.equal(state.due,800);assert.equal(state.wallet,300);assert.equal(state.payments,1);
  // A second authenticated role views the same invoice but cannot see collection controls.
  const acctCtx=await newContext(),acctPage=await acctCtx.newPage();
  await signIn(acctPage,accountant,"pilot-browser-a","accountant");
  await acctPage.goto(origin+"/accountant/invoices/"+ids.invoiceId,{timeout:90000,waitUntil:"domcontentloaded"});
  await acctPage.getByText("Invoice "+ids.invoiceNo,{exact:true}).first().waitFor({timeout:90000});
  assert.equal(await acctPage.getByRole("button",{name:"Record verified payment",exact:true}).count(),0);
  assert.equal(await acctPage.getByRole("button",{name:/Record Payment/i}).count(),0);
  assert.equal(await acctPage.getByRole("button",{name:/Fill full balance/}).count(),0);
  assert.equal(await acctPage.getByText("Generate Moniepoint Payment Link",{exact:false}).count(),0);
  // Using a funded wallet for the invoice is an internal deduction, not a second external receipt.
  await page.bringToFront();
  await invoiceAmount.fill("100");
  await choose(form,page,"External POS","Patient Wallet");
  await invoiceRef.waitFor({state:"hidden"});
  const walletPayment=page.waitForResponse(r=>r.url().endsWith("/api/payments")&&r.request().method()==="POST");
  await form.getByRole("button",{name:/Deduct from Patient Wallet/}).click();
  assert.equal((await walletPayment).status(),201);
  state=await snapshot();assert.equal(state.wallet,200);assert.equal(state.paid,300);assert.equal(state.due,700);assert.equal(state.payments,2);
  process.env.CLOUD_TEST_INVOICE_POSTING="on";
  await acctPage.bringToFront();
  await acctPage.goto(origin+"/accountant/payments",{timeout:90000,waitUntil:"domcontentloaded"});
  await acctPage.getByRole("button",{name:"Test reconciliation",exact:true}).click({timeout:90000});
  const matched=acctPage.getByRole("row").filter({has:acctPage.getByRole("cell",{name:"704",exact:true})});
  await matched.getByRole("cell",{name:"Matched",exact:true}).waitFor({timeout:60000});
  await matched.getByRole("button").click();
  await acctPage.getByText(/REFUND.*CANCELLED/).waitFor();
  await acctPage.getByRole("combobox",{name:"Reconciliation action",exact:true}).selectOption("REFUND");
  await acctPage.locator("input[name=amount]").fill("10.00");
  await acctPage.locator("select[name=reason]").selectOption("ERROR");
  await acctPage.getByRole("button",{name:"Record simulation"}).click();
  await matched.getByRole("cell",{name:"Awaiting statement",exact:true}).waitFor();
  await acctPage.getByText(/REFUND.*ERROR/).waitFor();
  console.log("PASS accountant history, simulated refund and settlement recheck");
  console.log("Pilot browser: invoice collection, accountant read-only and internal wallet deduction verified");
  assert.equal(legacyCalls,0,"the Cloud browser attempted a disabled integration");
  const otherWallet=await runInHospital(hB,()=>prisma.patient.findUnique({where:{id:otherId}}));
  assert.equal(Number(otherWallet.walletBalance),0);
  console.log("PASS fictional-hospital Cloud browser: real staff sign-in, cashier wallet cash/POS/transfer and reference validation, duplicate rejection, invoice overpayment guard and partial POS collection, internal wallet deduction, accountant read-only view, persisted balances, no external integration");
 }finally{
  if(browser)await browser.close();
  try{process.kill(-child.pid,"SIGTERM");}catch{}
  server.close();
  // Cloud Prisma is a strict tenant proxy; disconnect each actual fixture pool within its context.
  await Promise.allSettled([hA,hB].map(h=>runInHospital(h,()=>prisma.$disconnect())));
 }
}
main().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
