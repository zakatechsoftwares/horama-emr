// Actual tenant/JWT middleware + restricted Prisma/Postgres + loopback HTTP; no real payment or email.
const assert=require("node:assert/strict"),{randomUUID,randomBytes}=require("node:crypto"),{once}=require("node:events"),path=require("node:path");
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",
 JWT_SECRET:randomBytes(32).toString("hex"),CLOUD_WEB_URL:"https://web.example.test"});
require("ts-node/register/transpile-only");
const url=new URL(process.env.DATABASE_URL);
assert(url.hostname==="127.0.0.1" && url.pathname==="/zakatech_cloud_ci" && url.username==="zak_ci_horama" && url.port==="5432");
process.env.JWT_REFRESH_SECRET=randomBytes(32).toString("hex");

const root="../../packages/emr-backend/src/",prisma=require(root+"lib/prisma").default,{runInHospital,tenantMiddleware}=require(root+"lib/tenant");
const express=require("express"),bcrypt=require("bcryptjs");
const hA="10000000-0000-4000-8000-000000000001",hB="10000000-0000-4000-8000-000000000002";

const admin={id:randomUUID()},hospital="sandbox-ci-a",inbox=admin.id+"@example.test";
const password=randomBytes(24).toString("hex"),newPassword=randomBytes(24).toString("hex");
let server;
async function run(){
  require(root+"lib/tenant").setHospitalCodeResolver(async code=>({id:code===hospital?hA:hB,name:"Test"}));
  await runInHospital(hA,()=>prisma.user.create({data:{id:admin.id,staffId:admin.id,email:inbox,passwordHash:bcrypt.hashSync(password,4),firstName:"Fictional",lastName:"Test",role:"ADMIN",isActive:true}}));
  const mail=require(root+"services/cloudEmail");
  mail.cloudEmailConfigured=()=>true;
  let token, count=0;
  mail.sendCloudEmail=async(to,subject,text)=>{
    count++;
    assert(to===inbox);
    token=text.match(/sandbox-ci-a#admin-reset=([\w.-]+)/)[1];
  };
  const app=express();
  app.use(express.json(),tenantMiddleware);
  app.use("/auth",require(root+"controllers/authController").default);
  app.use("/auth",require(root+"controllers/cloudAdminRecovery").default);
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
  const request=async extra=>(await call("recover",{action:"request",email:inbox,...extra})).status;
  assert.equal(await request({email:"missing@example.test"}),202);
  assert.equal(await request({hospital:"sandbox-ci-b"}),202);
  assert.equal(await request(),202);
  for(let i=0;!token && i<50;i++)await new Promise(r=>setTimeout(r,40));
  assert(!!token);
  assert.equal(await request(),202);
  const recover=async extra=>(await call("recover",{action:"reset",token,newPassword,...extra})).status;
  assert.equal(await recover({hospital:"sandbox-ci-b"}),403);
  assert.equal(await recover({newPassword:""}),400);
  assert.equal(await recover({token:token.split(".")[0]+"."+randomBytes(32).toString("base64url")}),403);
  const edit=data=>runInHospital(hA,()=>prisma.user.update({where:{id:admin.id},data}));
  await edit({email:randomUUID()+"@example.test"});
  assert.equal(await recover(),403);
  await edit({email:inbox,role:"CASHIER"});
  assert.equal(await recover(),403);
  await edit({role:"ADMIN"});
  await edit({isActive:false});
  assert.equal(await recover(),403);
  await edit({isActive:true});
  assert.equal(count,1);
  const expire=()=>runInHospital(hA,()=>prisma.$executeRaw`UPDATE cloud_core.horama_admin_setup
    SET created_at=now()-interval '16 minutes',expires_at=now()-interval '1 minute' WHERE user_id=${admin.id}`);
  assert.equal(await expire(),1);
  assert.equal(await recover(),403);
  const expired=token;
  assert.equal(await request(),202);
  for(let i=0;token===expired && i<50;i++)await new Promise(r=>setTimeout(r,40));
  assert(count===2 && token!==expired);

  assert.deepEqual((await Promise.all([recover(),recover()])).sort(),[200,403]);
  assert.equal(await recover(),403);
  assert.equal((await call("me",null,accessToken)).status,401);
  assert.equal((await call("refresh",{refreshToken})).status,401);
  assert.equal((await login(password)).status,401);
  assert.equal((await login(newPassword)).status,200);
  assert.equal(await runInHospital(hA,()=>prisma.auditLog.count({where:{userId:admin.id,action:"ADMIN_EMAIL_RESET"}})),1);
  console.log("PASS email destination, scope, expiry, throttle, concurrent redemption, replay, sessions and audit");
}
run().catch(e=>{console.log("FAIL",e.code,e.stack.split("\n").find(l=>l.includes("admin-email-recovery.cjs:")));process.exitCode=1})
.finally(async()=>{server?.close();await runInHospital(hA,()=>prisma.$disconnect())});
