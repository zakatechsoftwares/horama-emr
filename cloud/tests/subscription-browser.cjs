// Full browser subscription acceptance: isolated CI database, local app and fake provider only.
"use strict";
const assert=require("node:assert/strict");
const {spawn,spawnSync}=require("node:child_process");
const {randomBytes,randomUUID}=require("node:crypto");
const jwt=require("jsonwebtoken");
const {dashboard}=require("../server/operator-dashboard.cjs");
const {createProvisioning,ISSUER,AUDIENCE}=require("../server/provisioning.cjs");
const {once}=require("node:events");
const http=require("node:http");
const path=require("node:path");
const bcrypt=require("bcryptjs");
const {chromium}=require("playwright");
const {selfService}=require("../server/self-service.cjs");
const {PrismaClient}=require("@prisma/client");
const url="postgresql://zak_ci_horama:ci-horama-disposable-only@127.0.0.1:5432/zakatech_cloud_ci?schema=cloud_emr";
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
assert.equal(process.env.DATABASE_URL,url);
const web="http://127.0.0.1:3101",api="http://127.0.0.1:3102",pay="http://127.0.0.1:3103";
const suffix=randomBytes(5).toString("hex"),slug="ci-billing-"+suffix,name="Fictional Billing Acceptance "+suffix;
const email="fictional-billing-"+suffix+"@example.invalid",password=randomBytes(24).toString("hex");
const nurse="ci-billing-nurse-"+suffix;
let hospital,paidId,originalQuote,amount,backend,next,browser,paymentServer,provision;
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function sql(query,as="ci",hid){
 const passwords={ci:"ci-disposable-only",zak_ops_provision:"ci-ops-disposable-only",zak_ci_horama:"ci-horama-disposable-only"};
 const r=spawnSync("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p","5432","-d","zakatech_cloud_ci","-U",as,"-c",query],{env:{PATH:process.env.PATH,PGPASSWORD:passwords[as],...(hid?{PGOPTIONS:"-c zakatech.hospital_id="+hid}:{})},encoding:"utf8",timeout:30000});
 if(r.status!==0)throw Error("Disposable fixture database command failed: "+String(r.stderr||"").slice(0,400));
 return r.stdout.trim();
}
const ops=q=>sql(q,"zak_ops_provision");
const scope=q=>sql(q,"zak_ci_horama",hospital);
const state=()=>JSON.parse(scope("SELECT cloud_core.horama_access(false)")).status;
const link=()=>JSON.parse(scope("SELECT cloud_core.horama_pay_link()")||"null");
const receipts=()=>Number(sql("SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id="+quote(hospital)));
function syntheticSettle(token,kobo){
 const r=ops("SELECT cloud_core.horama_pay_prepare("+quote(token)+")->>'reference'");
 const t="MNFY|CI|"+r;
 ops("SELECT cloud_core.horama_pay_confirm("+[token,r,t,"https://sandbox.sdk.monnify.com/checkout/ci"].map(quote).join(",")+")");
 assert.equal(JSON.parse(ops("SELECT cloud_core.horama_pay_settle("+quote(r)+","+quote(t)+","+kobo+")")).settled,true);
}
function fixture(){
 assert.equal(sql("SELECT current_database()"),"zakatech_cloud_ci");
 const made=JSON.parse(ops("SELECT cloud_core.horama_signup("+[name,slug,email,"BASIC_V1","Fictional","Administrator"].map(quote).join(",")+",false)"));
 assert.equal(made.slug,slug);hospital=made.hospitalId;
 assert.match(hospital,/^[0-9a-f-]{36}$/);
 assert.equal(link().kind,"SETUP");syntheticSettle(link().token,30000000);
 assert.equal(link().kind,"MONTHLY");amount=Number(link().amountKobo);assert.equal(amount,10000000);syntheticSettle(link().token,amount);
 assert.equal(state(),"ACTIVE");
 // Only this newly created disposable hospital is changed, never Railway staging.
 const hash=bcrypt.hashSync(password,4);
 assert.equal(sql("SELECT count(*) FROM cloud_emr.users WHERE hospital_id="+quote(hospital)+" AND email="+quote(email)),"1");
 sql("UPDATE cloud_emr.users SET \"passwordHash\"="+quote(hash)+",\"isActive\"=true WHERE hospital_id="+quote(hospital)+" AND email="+quote(email));
 sql("INSERT INTO cloud_emr.users(hospital_id,id,\"staffId\",email,\"passwordHash\",\"firstName\",\"lastName\",role,\"isActive\",\"updatedAt\") VALUES("+[hospital,nurse,nurse,nurse+"@example.invalid",hash,"Fictional","Nurse","NURSE"].map(quote).join(",")+",true,now())");
 paidId=sql("SELECT invoice_id FROM cloud_core.subscription_receipts WHERE hospital_id="+quote(hospital));
 assert.match(paidId,/^[0-9a-f-]{36}$/);
}
function adjust(days){
 // Move the paid historical period and its unreceipted renewal quote consistently on the disposable test clock.
 assert.ok(days===1||days===8);
 const end="now()-interval '"+days+" days'";
 // Keep quote identity and exact amount; shift its dates only inside this disposable fixture.
 sql("BEGIN; UPDATE cloud_core.subscription_invoices SET period_start=("+end+")-interval '1 month',period_end="+end+" WHERE id="+quote(paidId)+" AND hospital_id="+quote(hospital)+"; UPDATE cloud_core.subscriptions SET period_start=("+end+")-interval '1 month',period_end="+end+" WHERE hospital_id="+quote(hospital)+"; UPDATE cloud_core.subscription_invoices i SET period_start="+end+",period_end=("+end+")+interval '1 month' WHERE hospital_id="+quote(hospital)+" AND id<>"+quote(paidId)+" AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id); COMMIT;");
}
function start(cmd,args,env,cwd){
 const child=spawn(cmd,args,{cwd,env,stdio:["ignore","pipe","pipe"],detached:true});
 // Hide fixture passwords/tokens, including request path tokens, from CI output.
 const sanitize=b=>String(b).replace(/\/pay\/[a-f0-9]{64}/g,"/pay/[token]").replaceAll(password,"[password]");
 child.stdout.on("data",b=>process.stdout.write(sanitize(b)));
 child.stderr.on("data",b=>process.stderr.write(sanitize(b)));
 return child;
}
async function ready(child,home){
 const deadline=Date.now()+120000;
 while(Date.now()<deadline){
  assert.equal(child.exitCode,null,"Local application exited");
  try{const r=await fetch(home,{signal:AbortSignal.timeout(45000)});if(r.ok)return;}catch{}
  await delay(500);
 }
 throw Error("Local application did not start");
}
async function main(){
 fixture();
 const env={...process.env,CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"enforce",CLOUD_TRIAL_DAYS:"14",CLOUD_SANDBOX_ACCESS:"off",CLOUD_PAY_ORIGIN:pay,JWT_SECRET:randomBytes(32).toString("hex"),JWT_REFRESH_SECRET:randomBytes(32).toString("hex"),PORT:"3102",NODE_ENV:"production",CORS_ORIGIN:web};
 backend=start(process.execPath,[path.resolve(__dirname,"../../packages/emr-backend/dist/index.js")],env,path.resolve(__dirname,"../../packages/emr-backend"));
 await ready(backend,api+"/health");
 const nextBin=require.resolve("next/dist/bin/next");
 next=start(process.execPath,[nextBin,"dev","--hostname","127.0.0.1","--port","3101"],{...env,NODE_ENV:"development",NEXT_PUBLIC_CLOUD_MODE:"on",NEXT_PUBLIC_API_URL:api,NEXT_PUBLIC_WS_URL:api.replace("http:","ws:")+"/ws",NEXT_TELEMETRY_DISABLED:"1"},path.resolve(__dirname,"../../packages/emr-web"));
 // The real self-service route runs with a restricted operator login and injected synthetic provider.
 provision=new PrismaClient({datasources:{db:{url:"postgresql://zak_ops_provision:ci-ops-disposable-only@127.0.0.1:5432/zakatech_cloud_ci?schema=cloud_core"}}});
 let intent,providerState="PENDING";
 const reply=body=>new Response(JSON.stringify({requestSuccessful:true,responseCode:"0",responseBody:body}),{headers:{"Content-Type":"application/json"}});
 const fakeFetch=async (input,options)=>{
  const u=new URL(input);assert.equal(u.origin,"https://sandbox.monnify.com");
  if(u.pathname==="/api/v1/auth/login")return reply({accessToken:"ci-synthetic"});
  if(u.pathname==="/api/v1/merchant/transactions/init-transaction"){
   assert.equal(intent,undefined,"one checkout initialization");
   const b=JSON.parse(options.body);assert.equal(b.amount,amount/100);assert.equal(b.currencyCode,"NGN");
   intent={reference:b.paymentReference,transaction:"MNFY|CI|"+b.paymentReference};
   return reply({paymentReference:intent.reference,transactionReference:intent.transaction,amount:b.amount,currencyCode:"NGN",checkoutUrl:"https://sandbox.sdk.monnify.com/checkout/ci"});
  }
  assert.equal(u.pathname,"/api/v2/merchant/transactions/query");assert.equal(u.searchParams.get("transactionReference"),intent.transaction);
  return reply({paymentReference:intent.reference,transactionReference:intent.transaction,currencyCode:"NGN",paymentStatus:providerState==="PENDING"?"PENDING":"PAID",amountPaid:providerState==="SHORT"?amount/100-1:amount/100,totalPayable:amount/100});
 };
 const service=selfService({origin:"https://ci-pay.example.invalid",signInOrigin:web,apiOrigin:api,provision,monnify:{apiKey:"MK_TEST_CI_SUITE",secretKey:"ci-disposable-fake-secret",contractCode:"1234",fetchImpl:fakeFetch}});
 paymentServer=http.createServer(async(req,res)=>{
  try{
   assert.equal(req.method,"GET");
   const out=await service.handle(new Request(pay+req.url), (markup,status=200)=>new Response("<!doctype html><html lang='en'><body>"+markup+"</body></html>",{status,headers:{"Content-Type":"text/html; charset=utf-8"}}));
   res.writeHead(out.status,Object.fromEntries(out.headers));res.end(await out.text());
  }catch(e){res.writeHead(500);res.end("Synthetic payment page failure");console.error(e.message);}
 });
 paymentServer.listen(3103,"127.0.0.1");await once(paymentServer,"listening");
 await ready(next,web+"/login?hospital="+slug);
 browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
 let doneUrl="";
 await ctx.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if([web,api,pay].includes(u.origin))return route.continue();
  return route.abort();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(35000);
 await page.goto(web+"/login?hospital="+slug,{timeout:90000,waitUntil:"domcontentloaded"});
 await page.getByRole("heading",{name,exact:true}).waitFor({timeout:60000});
 await page.locator("#email").fill(email);await page.locator("#password").fill(password);
 const login=page.waitForResponse(r=>r.url().endsWith("/api/auth/login")&&r.request().method()==="POST");
 await page.getByRole("button",{name:"Sign In",exact:true}).click();assert.equal((await login).status(),200);
 await page.waitForURL("**/admin",{timeout:90000});
 const row=page.getByRole("row").filter({hasText:nurse});
 await row.waitFor({timeout:90000});
 let staffAuthorization;
 const patch=async (label,status,readOnly=false)=>{
  const response=page.waitForResponse(r=>r.url().endsWith("/api/users/"+nurse)&&r.request().method()==="PATCH");
  await row.getByRole("button",{name:label,exact:true}).click();
  const r=await response;assert.equal(r.status(),status);staffAuthorization=(await r.request().allHeaders()).authorization;
  assert.equal(r.headers()["x-hospital-access"],readOnly?"read-only":"full");
  if(readOnly){
   assert.equal((await r.json()).code,"HOSPITAL_READ_ONLY");
   await row.getByRole("button",{name:label,exact:true}).waitFor();
  }else await row.getByRole("button",{name:label==="Deactivate"?"Activate":"Deactivate",exact:true}).waitFor();
 };
 await patch("Deactivate",200);await patch("Activate",200);
 console.log("PASS active subscription: real browser sign-in, staff read and writes");
 // Wait until the actual backend's 60-second active cache expires after advancing the disposable fixture clock.
 adjust(1);assert.equal(state(),"GRACE");
 await delay(61000);await page.reload({waitUntil:"domcontentloaded"});
 const banner=page.getByRole("status").filter({hasText:"Read-only"});
 await banner.waitFor({timeout:60000});
 await banner.getByRole("link",{name:/Pay now/}).waitFor();
 await row.waitFor();await patch("Deactivate",402,true);
 assert.equal(sql("SELECT \"isActive\" FROM cloud_emr.users WHERE hospital_id="+quote(hospital)+" AND id="+quote(nurse)),"t");
 originalQuote=sql("SELECT invoice_id FROM cloud_core.horama_charges WHERE token="+quote(link().token));
 console.log("PASS seven-day grace: red read-only banner, staff list readable, real write refused, ordinary renewal quote");
 adjust(8);assert.equal(state(),"PAST_DUE");
 await delay(6000);await page.reload({waitUntil:"domcontentloaded"});
 await banner.waitFor({timeout:60000});
 const reactivate=banner.getByRole("link",{name:/Reactivate subscription/});await reactivate.waitFor();
 await row.waitFor();await patch("Deactivate",402,true);
 assert.equal(link().reactivation,true);assert.equal(Number(link().amountKobo),amount);
 assert.equal(sql("SELECT invoice_id FROM cloud_core.horama_charges WHERE token="+quote(link().token)),originalQuote);
 const before=receipts();
 console.log("PASS post-grace: read-only continues, one unchanged quote, no arrears");
 await reactivate.click();await page.getByRole("heading",{name:/Pay ₦/}).waitFor();
 await page.getByText("Reactivate for one month starting when payment is verified. No charge for inactive time.",{exact:false}).waitFor();
 // Test the actual checkout link in the browser, but request its local endpoint with redirect disabled.
 // Provider checkout itself is intentionally not browsed; no real provider network call is made.
 const payPage=new URL(page.url());
 assert.equal(payPage.origin,pay);
 doneUrl=payPage.href.replace(/\/$/,"")+"/done";
 const checkoutLink=page.getByRole("link",{name:"Pay with Monnify",exact:true});
 const checkout=new URL(await checkoutLink.getAttribute("href"),payPage);
 assert.equal(checkout.origin,pay);
 assert.match(checkout.pathname,/^\/pay\/[a-f0-9]{64}\/checkout$/);
 const checkoutResponse=await fetch(checkout,{redirect:"manual",signal:AbortSignal.timeout(20000)});
 if(checkoutResponse.status!==303){
  const body=await checkoutResponse.text();
  throw Error("Local checkout response "+checkoutResponse.status+" ("+(body.match(/<h1>([^<]+)<\/h1>/)?.[1]??"no heading")+")");
 }
 assert.equal(checkoutResponse.headers.get("location"),"https://sandbox.sdk.monnify.com/checkout/ci");
 assert.ok(intent,"provider initialization must be called");
 console.log("PASS actual local checkout handler: correct sandbox redirect, never followed");
 await page.goto(doneUrl,{waitUntil:"domcontentloaded"});
 await page.getByRole("heading",{name:"Payment not confirmed yet"}).waitFor();assert.equal(state(),"PAST_DUE");assert.equal(receipts(),before);
 providerState="SHORT";await page.reload();await page.getByRole("heading",{name:"Payment not confirmed yet"}).waitFor();assert.equal(state(),"PAST_DUE");assert.equal(receipts(),before);
 console.log("PASS synthetic provider: pending and short payment do not activate or create receipts");
 providerState="PAID";await page.reload();await page.getByRole("heading",{name:"Payment received"}).waitFor();
 assert.equal(state(),"ACTIVE");assert.equal(receipts(),before+1);
 assert.equal(sql("SELECT count(*) FROM cloud_core.subscription_receipts WHERE invoice_id="+quote(originalQuote)),"0");
 assert.equal(sql("SELECT count(*) FROM cloud_core.subscription_invoices i JOIN cloud_core.subscriptions s ON s.hospital_id=i.hospital_id JOIN cloud_core.subscription_invoices old ON old.superseded_by=i.id WHERE old.id="+quote(originalQuote)+" AND i.period_start=s.period_start AND i.period_end=s.period_end AND i.period_start BETWEEN now()-interval '2 minutes' AND now() AND i.period_end=((i.period_start AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos'"),"1");
 await page.reload();await page.getByRole("heading",{name:"Payment received"}).waitFor();assert.equal(receipts(),before+1);
 await delay(6000);await page.goto(web+"/admin",{waitUntil:"domcontentloaded"});
 await row.waitFor({timeout:90000});await banner.waitFor({state:"hidden",timeout:60000});
 await patch("Deactivate",200);await patch("Activate",200);
 console.log("PASS exact verified payment: fresh Lagos-calendar month, one receipt, old invoice retained, replay harmless, full access restored in browser");
 // Exercise the actual authenticated owner dashboard handler, restricted control-plane DB and
 // existing browser session; never use a live operator account or any live provider.
 const o="7c1e0000-0000-4000-8000-0000000000a1",x="7c1e0000-0000-4000-8000-0000000000a2";
 const secret=randomBytes(48).toString("hex");
 const controls=createProvisioning(provision,{secret,tenantSecret:randomBytes(48).toString("hex")});
 const opsOrigin="https://ci-owner.example.invalid";
 const ownerUI=dashboard({origin:opsOrigin,tenantOrigin:"https://tenant.example.invalid",authentication:{},provisioning:controls});
 const ownerToken=()=>jwt.sign({sub:o,jti:x},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:300});
 const requestOwner=(path,fields)=>ownerUI(new Request(opsOrigin+path,{headers:{origin:opsOrigin,cookie:"__Host-zak-operator="+ownerToken()},...(fields?{method:"POST",body:new URLSearchParams(fields)}:{})}));
 const claim=await requestOwner("/claim",{hospital:slug,reason:"Fictional owner acceptance",checked:"yes"});assert.equal(claim.status,200);
 const overview=await requestOwner("/");assert.equal(overview.status,200);assert.match(await overview.text(),/Renewal watch/);
 // Move the latest paid period past the grace cutoff, only in this synthetic CI fixture.
 sql("UPDATE cloud_core.subscriptions SET period_start=now()-interval '1 month 8 days',period_end=now()-interval '8 days' WHERE hospital_id="+quote(hospital));
 const ledger=()=>sql("SELECT md5(coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY hospital_id)::text FROM cloud_core.subscriptions s WHERE hospital_id="+quote(hospital)+"),'')||coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY id)::text FROM cloud_core.subscription_invoices i WHERE hospital_id="+quote(hospital)+"),'')||coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY id)::text FROM cloud_core.subscription_receipts r WHERE hospital_id="+quote(hospital)+"),''))");
 const originalLedger=ledger();
 const action=async(operation,revision,days)=>{
  const request=randomUUID();
  const response=await requestOwner("/facility-action",{hospital,request,revision:revision||"",operation,reason:"Fictional owner acceptance",confirmed:"yes",...(days?{days:String(days)}:{})});
  assert.equal(response.status,200);assert.match(await response.text(),/recorded/);return request;
 };
 const grant=await action("EXTEND",null,1);
 assert.equal(state(),"PAST_DUE");assert.equal(ledger(),originalLedger);
 await delay(61000);await page.reload({waitUntil:"domcontentloaded"});await row.waitFor({timeout:60000});
 // Full access is proved with an actual browser PATCH, not inferred from a dashboard badge.
 await patch("Deactivate",200);await patch("Activate",200);
 console.log("PASS owner complimentary grant: actual dashboard POST, unpaid ledger unchanged and browser writes restored");
 const suspension=await action("SUSPEND",grant);
 assert.equal(state(),"UNAVAILABLE");
 await delay(61000);
 assert.ok(staffAuthorization,"real signed staff authorization required");
 const blocked=await ctx.request.get(api+"/api/users",{headers:{authorization:staffAuthorization}});
 assert.equal(blocked.status(),402);assert.equal((await blocked.json()).code,"HOSPITAL_ACCESS_RESTRICTED");
 console.log("PASS owner suspension: existing signed staff authorization blocked with HTTP 402");
 await action("REINSTATE",suspension);
 await delay(6000);
 // Suspension deliberately sends the real UI to /login?renew=1 and clears its session.
 // Reinstatement allows a new sign-in; it must not silently restore a cleared browser session.
 await page.goto(web+"/login?hospital="+slug,{waitUntil:"domcontentloaded",timeout:90000});
 await page.getByRole("heading",{name,exact:true}).waitFor({timeout:60000});
 await page.locator("#email").fill(email);await page.locator("#password").fill(password);
 const relogin=page.waitForResponse(r=>r.url().endsWith("/api/auth/login")&&r.request().method()==="POST");
 await page.getByRole("button",{name:"Sign In",exact:true}).click();
 assert.equal((await relogin).status(),200);
 await page.waitForURL("**/admin",{timeout:90000});await row.waitFor({timeout:90000});
 await patch("Deactivate",200);await patch("Activate",200);
 // The UI can obtain a renewal quote after reinstatement; financial receipts, dates and prior invoices never changed.
 assert.equal(receipts(),before+1);
 assert.equal(sql("SELECT count(*) FROM cloud_core.horama_facility_actions WHERE hospital_id="+quote(hospital)),"3");
 console.log("PASS owner suspension and reinstatement: actual dashboard authenticated POST, existing session blocked then restored, three audit events");
 await ctx.close();
}
async function stop(child){
 if(!child||child.exitCode!==null)return;
 try{process.kill(-child.pid,"SIGTERM");}catch{}
 await Promise.race([once(child,"exit").catch(()=>{}),delay(4000)]);
 if(child.exitCode===null)try{process.kill(-child.pid,"SIGKILL")}catch{}
}
main().catch(e=>{console.error(String(e.stack||e).replace(/\/pay\/[a-f0-9]{64}/g,"/pay/[token]"));process.exitCode=1;}).finally(async()=>{
 try{await browser?.close()}catch{}
 await stop(next);await stop(backend);
 if(paymentServer)paymentServer.close();
 await provision?.$disconnect();
});
