// Actual tenant/JWT middleware + restricted Prisma/Postgres + loopback HTTP; no real payment or email.
const assert=require("node:assert/strict"),{randomUUID,randomBytes}=require("node:crypto"),{once}=require("node:events"),path=require("node:path");
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",
 JWT_SECRET:randomBytes(32).toString("hex"),CLOUD_MERCHANT_SANDBOX_MODE:"on",CLOUD_MERCHANT_ENCRYPTION_KEY:randomBytes(32).toString("hex")});
require("ts-node/register/transpile-only");
const url=new URL(process.env.DATABASE_URL);
assert(url.hostname==="127.0.0.1" && url.pathname==="/zakatech_cloud_ci" && url.username==="zak_ci_horama" && url.port==="5432");
process.env.JWT_REFRESH_SECRET=randomBytes(32).toString("hex");
process.env.CLOUD_AUTO_PILOT="on";
const root="../../packages/emr-backend/src/",prisma=require(root+"lib/prisma").default,{runInHospital,tenantMiddleware}=require(root+"lib/tenant");
const jwt=require("jsonwebtoken"),express=require("express"),bcrypt=require("bcryptjs");
const hA="10000000-0000-4000-8000-000000000001",hB="10000000-0000-4000-8000-000000000002";
process.env.CLOUD_PAYMENT_PILOT_HOSPITAL=hA;
const admin={id:"pilot-admin",h:hA},hospital="payment-pilot-a";
const password=randomBytes(24).toString("hex"),newPassword=randomBytes(24).toString("hex");
let server;
async function run(){
  require(root+"lib/tenant").setHospitalCodeResolver(async code=>({id:code===hospital?hA:hB,name:"Test"}));
  await runInHospital(hA,()=>prisma.user.create({data:{id:admin.id,staffId:admin.id,email:"pilot-admin@example.invalid",passwordHash:bcrypt.hashSync(password,4),firstName:"Fictional",lastName:"Test",role:"ADMIN",isActive:true}}));
  const mail=require(root+"services/cloudEmail");
  const inbox="admin@example.test";
  process.env.PILOT_ADMIN_RECOVERY_EMAIL=inbox;
  mail.cloudEmailConfigured=()=>true;
  let token;
  mail.sendCloudEmail=async(to,subject,text)=>{
    assert(to===inbox);
    token=text.match(/payment-pilot-a#reset=([\w-]{43})/)[1];
  };
  const app=express();
  app.use(express.json(),tenantMiddleware);
  app.use("/auth",require(root+"controllers/authController").default);
  server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const call=(route,data,token)=>fetch("http://127.0.0.1:"+server.address().port+"/auth/"+route,{
    method:data?"POST":"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    body:data?JSON.stringify({hospital,...data}):undefined});
  const login=p=>call("login",{email:admin.id,password:p});
  const old=await login(password);
  assert.equal(old.status,200);
  const {accessToken,refreshToken}=await old.json();
  assert.equal((await call("me",null,accessToken)).status,200);
  const request=async extra=>(await call("test-admin/recover",{action:"request",...extra})).status;
  delete process.env.PILOT_ADMIN_RECOVERY_EMAIL;
  assert.equal(await request(),503);
  process.env.PILOT_ADMIN_RECOVERY_EMAIL=inbox;
  assert.equal(await request({email:"other@example.test"}),400);
  assert.equal(await request({hospital:"sandbox-ci-b"}),404);
  assert.equal(await request(),202);
  assert.equal(await request(),429);
  assert(!!token);
  const recover=async extra=>(await call("test-admin/recover",{action:"reset",token,newPassword,...extra})).status;
  assert.equal(await recover({hospital:"sandbox-ci-b"}),404);
  assert.equal(await recover({newPassword:""}),400);
  assert.equal(await recover({token:randomBytes(32).toString("base64url")}),403);
  process.env.PILOT_ADMIN_RECOVERY_EMAIL="new@example.test";
  assert.equal(await recover(),403);
  process.env.PILOT_ADMIN_RECOVERY_EMAIL=inbox;
  const now=Date.now;
  Date.now=()=>now()+16*60000;
  try{assert.equal(await recover(),403)}finally{Date.now=now}
  assert.deepEqual((await Promise.all([recover(),recover()])).sort(),[200,403]);
  assert.equal(await recover(),403);
  assert.equal((await call("me",null,accessToken)).status,401);
  assert.equal((await call("refresh",{refreshToken})).status,401);
  assert.equal((await login(password)).status,401);
  assert.equal((await login(newPassword)).status,200);
  assert.equal(await runInHospital(hA,()=>prisma.auditLog.count({where:{action:"TEST_ADMIN_PASSWORD_RESET"}})),1);
  console.log("PASS email destination, expiry, throttle, concurrent redemption, replay, sessions and audit");
}
run().catch(e=>{console.log("FAIL",e.code,e.stack.split("\n").find(l=>l.includes("recovery-test.cjs:")));process.exitCode=1})
.finally(async()=>{server?.close();await runInHospital(hA,()=>prisma.$disconnect())});
