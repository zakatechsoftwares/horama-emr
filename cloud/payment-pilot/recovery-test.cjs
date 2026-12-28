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
  const {Secret,TOTP}=require("otpauth");
  const factor=new Secret({size:20}),totp=new TOTP({secret:factor});
  const fs=require("node:fs"),file=path.join(require("node:os").tmpdir(),randomUUID());
  process.env.CLOUD_FACTOR_KEY_FILE=file;
  fs.writeFileSync(file,JSON.stringify([randomBytes(32).toString("hex")]),{mode:0o600});
  process.on("exit",()=>fs.rmSync(file,{force:true}));
  const {factorKey,encryptMerchantSecret}=require(root+"services/cloudMerchantCredentials");
  const owner=sql=>require("node:child_process").execFileSync("psql",["-XAtq","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-U","ci","-d","zakatech_cloud_ci"],{input:sql,stdio:["pipe","pipe","ignore"]}).toString().trim();
  const binding=require("crypto").createHash("sha256").update(factor.base32).digest("hex");
  const encrypted=encryptMerchantSecret(factorKey(),admin.h,admin.id+":"+binding,factor.base32,"factor");
  owner(`INSERT INTO cloud_core.merchant_factors VALUES('${admin.h}','${admin.id}','${binding}','${encrypted}')`);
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
  if(Date.now()%30000>22000)await new Promise(resolve=>setTimeout(resolve,8200));
  const first=totp.generate({timestamp:Date.now()-30000}),second=totp.generate();
  const recover=async extra=>(await call("test-admin/recover",{first,second,newPassword,...extra})).status;
  assert.equal(await recover({hospital:"sandbox-ci-b"}),404);
  assert.equal(await recover({newPassword:""}),400);
  assert.equal(await recover({second:first}),403);
  assert.equal(await recover({first:second,second:first}),403);
  assert.deepEqual((await Promise.all([recover(),recover()])).sort(),[200,403]);
  assert.equal(await recover(),403);
  assert.equal((await call("me",null,accessToken)).status,401);
  assert.equal((await call("refresh",{refreshToken})).status,401);
  assert.equal((await login(password)).status,401);
  assert.equal((await login(newPassword)).status,200);
  assert.equal(await runInHospital(hA,()=>prisma.auditLog.count({where:{action:"TEST_ADMIN_PASSWORD_RESET"}})),1);
  assert.equal(owner("SELECT count(*) FROM cloud_core.horama_merchant_reconfirm_limits WHERE actor_id='pilot-admin' AND factor_binding IS NULL"),"1");
  for(let i=0;i<5;i++)assert.equal(await recover(),403);
  assert.equal(await recover(),429);
  console.log("PASS recovery scope, single use, revocation, login, audit, activation separation and limits");
}
run().catch(e=>{console.log("FAIL",e.code,e.stack.split("\n").find(l=>l.includes("recovery-test.cjs:")));process.exitCode=1})
.finally(async()=>{server?.close();await runInHospital(hA,()=>prisma.$disconnect())});
