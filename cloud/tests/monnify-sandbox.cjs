const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("@prisma/client");
const {createProvisioning,ISSUER,AUDIENCE}=require("../server/provisioning.cjs");
const {ISSUER:TI,AUDIENCE:TA}=require("../server/tenant-context.cjs");
const u=new URL(process.env.CLOUD_CI_PROVISION_URL||""),r=new URL(process.env.CLOUD_CI_RUNTIME_URL||""),c=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[u,r,c].some(x=>x.hostname!=="127.0.0.1"||x.port!=="5432"||x.pathname!=="/zakatech_cloud_ci")||u.username!=="zak_ci_provision"||r.username!=="zak_ci_runtime"||c.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:u.toString()}),runtime=new PrismaClient({datasourceUrl:r.toString()}),control=new PrismaClient({datasourceUrl:c.toString()});
const secret=randomBytes(48).toString("hex"),tenantSecret=randomBytes(48).toString("hex"),app=createProvisioning(db,{secret,tenantSecret});
const op=n=>"60000000-0000-4000-8000-00000000000"+n,sess=n=>"61000000-0000-4000-8000-00000000000"+n;
function token(n,s=n,key=secret,issuer=ISSUER,audience=AUDIENCE){return "Bearer "+jwt.sign({sub:op(n),jti:sess(s)},key,{algorithm:"HS256",issuer,audience,expiresIn:240});}
const denied=e=>e.code==="P2010"&&String(e.meta?.code)==="42501";
const {createTenantContext}=require("../server/tenant-context.cjs"),tenant=createTenantContext(runtime,{secret:tenantSecret});
const identity=n=>"20000000-0000-4000-8000-000000000"+n,tsession=n=>"30000000-0000-4000-8000-000000000"+n;
function tenantAuth(h,n){return {hospitalId:h,authorization:"Bearer "+jwt.sign({sub:identity(n),jti:tsession(n)},tenantSecret,{algorithm:"HS256",issuer:TI,audience:TA,expiresIn:240})};}
const {createMonnifySandbox,kobo}=require("../server/monnify-sandbox.cjs");
let ref,initCalls=0,verifyCalls=0,status="PENDING",paid="1200.00",currency="NGN",wrongReference=false,badUrl=false;
const trx="MNFY|SYNTHETIC|78";
function reply(responseBody){return new Response(JSON.stringify({requestSuccessful:true,responseCode:"0",responseBody}),{status:200});}
const gateway=createMonnifySandbox({apiKey:"MK_TEST_SYNTHETIC",secretKey:"SK_TEST_SYNTHETIC",contractCode:"123456",redirectUrl:"https://staging.example.invalid/subscription/return",provisioning:app,fetchImpl:async(url,opts)=>{
 assert.ok(url.startsWith("https://sandbox.monnify.com/"));assert.equal(opts.redirect,"error");
 if(url.endsWith("/api/v1/auth/login")){assert.ok(opts.headers.Authorization.startsWith("Basic "));return reply({accessToken:"synthetic-access-token"});}
 assert.equal(opts.headers.Authorization,"Bearer synthetic-access-token");
 if(url.endsWith("/init-transaction")){initCalls++;const d=JSON.parse(opts.body);assert.equal(d.amount,1200);assert.equal(d.contractCode,"123456");assert.equal(d.currencyCode,"NGN");ref=d.paymentReference;return reply({transactionReference:trx,paymentReference:ref,checkoutUrl:badUrl?"https://evil.example.invalid/checkout/x":"https://sandbox.sdk.monnify.com/checkout/"+trx});}
 verifyCalls++;assert.equal(new URL(url).searchParams.get("transactionReference"),trx);return reply({transactionReference:trx,paymentReference:wrongReference?"wrong":ref,paymentStatus:status,amountPaid:paid,totalPayable:1200,currencyCode:currency});
}});
async function main(){
 const a=token(1),b=token(2),today=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 assert.equal(kobo("1200.01"),"120001");assert.throws(()=>kobo("1.001"));
 assert.throws(()=>createMonnifySandbox({apiKey:"MK_LIVE_X",secretKey:"SK_LIVE_X",contractCode:"123",redirectUrl:"https://example.invalid",provisioning:app}));
 const h=(await app.request(a,{slug:"fictional-monnify-78",name:"Fictional Sandbox Hospital",contactEmail:"onboard-admin@example.invalid",planCode:"SYNTHETIC_V1",reference:"SYN-78",requestId:randomUUID()})).hospitalId;
 await app.link(a,h,identity(167),{email:"onboard-admin@example.invalid",firstName:"Synthetic",lastName:"Admin",role:"ADMIN",reference:"SYN-78-ID"},randomUUID());await app.activate(a,h,"Synthetic readiness");
 const i=await app.invoice(a,h,today,randomUUID());
 await assert.rejects(()=>gateway.initialize(b,h,i.id),e=>e.status===403);assert.equal(initCalls,0);
 const race=await Promise.allSettled([gateway.initialize(a,h,i.id),gateway.initialize(a,h,i.id)]);
 assert.ok(race.some(x=>x.status==="fulfilled"));assert.equal(initCalls,1);
 assert.equal((await gateway.initialize(a,h,i.id)).transactionReference,trx);assert.equal(initCalls,1);
 assert.equal((await gateway.verify(a,h,i.id)).sandboxVerified,false);
 status="PAID";paid="1199.99";await assert.rejects(()=>gateway.verify(a,h,i.id),e=>e.status===409);
 paid="1200.00";currency="USD";await assert.rejects(()=>gateway.verify(a,h,i.id),e=>e.status===409);
 currency="NGN";wrongReference=true;await assert.rejects(()=>gateway.verify(a,h,i.id),e=>e.status===409);wrongReference=false;
 const v=await gateway.verify(a,h,i.id);assert.equal(v.sandboxVerified,true);assert.equal(v.subscriptionActivated,false);
 assert.equal((await gateway.verify(a,h,i.id)).replayed,true);
 const sub=await app.subscription(a,h);assert.equal(sub.status,"NOT_STARTED");assert.equal(sub.unpaidKobo,"120000");
 await assert.rejects(()=>runtime.$queryRaw`SELECT * FROM cloud_core.monnify_sandbox_verified`,denied);
 console.log("[monnify-sandbox] PASS exact invoice initialization, provider query, mismatch refusal and idempotent noncommercial evidence");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
