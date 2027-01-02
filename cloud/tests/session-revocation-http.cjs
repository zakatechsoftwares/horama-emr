// Review P2/P3 (second recheck), Cloud: restricted disposable database, real JWT middleware, loopback HTTP,
// a second application instance and live sockets. Fictional staff only; no real credentials.
const assert=require("node:assert/strict"),{randomBytes,createHash}=require("node:crypto"),{once}=require("node:events"),path=require("node:path"),{spawn}=require("node:child_process");
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",
 JWT_SECRET:randomBytes(32).toString("hex"),JWT_REFRESH_SECRET:randomBytes(32).toString("hex"),SOCKET_RECHECK_MS:"500"});
require("ts-node/register/transpile-only");
const root="../../packages/emr-backend/src/",prisma=require(root+"lib/prisma").default,{runInHospital,tenantMiddleware}=require(root+"lib/tenant");
const {adminClaim}=require(root+"lib/adminSession");
const jwt=require("jsonwebtoken"),express=require("express"),bcrypt=require("bcryptjs"),WebSocket=require("ws");
const hA="10000000-0000-4000-8000-000000000001";
const tag=randomBytes(4).toString("hex");
async function staff(role,pw){
  const id="ci-session-"+role.toLowerCase()+"-"+tag;
  return runInHospital(hA,()=>prisma.user.create({data:{id,staffId:id,email:id+"@example.test",passwordHash:bcrypt.hashSync(pw,4),firstName:"Fictional",lastName:role,role,isActive:true}}));
}
const access=(u,extra={})=>runInHospital(hA,()=>jwt.sign({...adminClaim(u),sub:u.id,hid:hA,role:u.role,email:u.email,firstName:"Fictional",lastName:u.role,...extra},process.env.JWT_SECRET,{expiresIn:"15m"}));
const legacyAccess=(u)=>jwt.sign({sub:u.id,hid:hA,role:u.role,email:u.email,firstName:"Fictional",lastName:u.role},process.env.JWT_SECRET,{expiresIn:"15m"});
async function refreshFor(u){
  const t=await runInHospital(hA,()=>jwt.sign({...adminClaim(u),sub:u.id,salt:randomBytes(6).toString("hex"),hid:hA},process.env.JWT_REFRESH_SECRET,{expiresIn:"7d"}));
  await runInHospital(hA,()=>prisma.refreshToken.create({data:{token:"sha256:"+createHash("sha256").update(t).digest("hex"),userId:u.id,expiresAt:new Date(Date.now()+86400000)}}));
  return t;
}
(async()=>{
  const admin=await staff("ADMIN","Admin-fictional-"+tag);
  const app=express();app.use(express.json(),tenantMiddleware);
  app.use("/auth",require(root+"controllers/authController").default);
  app.use("/users",require(root+"controllers/usersController").default);
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  const post=(b,p,t,body)=>fetch(b+p,{method:"POST",headers:{...(t?{Authorization:"Bearer "+t}:{}),"Content-Type":"application/json"},body:JSON.stringify(body)});
  const me=(b,t)=>fetch(b+"/auth/me",{headers:{Authorization:"Bearer "+t}}).then(r=>r.status);
  const adminToken=await access(admin);
  let child;
  try{
    // P2: a reset to the password already in use is refused (bcrypt compares only the first 72 bytes).
    const longPw="Staff-fictional-"+"z".repeat(60);
    const nurse=await staff("NURSE",longPw.slice(0,72));
    let r=await post(base,`/users/${nurse.id}/reset-password`,adminToken,{newPassword:longPw.slice(0,72)});
    assert.equal(r.status,400,"reset to the current password accepted");
    assert.match((await r.json()).error,/different/);
    console.log("PASS P2 Cloud admin reset refuses the current password");

    // P3: a refresh that started before a reset leaves no working session after it.
    const victim=await staff("CASHIER","Victim-fictional-"+tag);
    const rt=await refreshFor(victim);
    let pending;
    await runInHospital(hA,()=>prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM refresh_tokens WHERE "userId"=${victim.id} FOR UPDATE`;
      const refreshed=post(base,"/auth/refresh",null,{refreshToken:rt});
      await new Promise(res=>setTimeout(res,400));
      const reset=post(base,`/users/${victim.id}/reset-password`,adminToken,{newPassword:"Reset-fictional-"+tag});
      await new Promise(res=>setTimeout(res,2000));
      pending=[refreshed,reset];
    },{timeout:20000}));
    const [refRes,resetRes]=await Promise.all(pending);
    assert.equal(resetRes.status,200);
    if(refRes.status===200){
      const pair=await refRes.json();
      assert.equal((await post(base,"/auth/refresh",null,{refreshToken:pair.refreshToken})).status,401,"the refresh session made during the reset still works");
      assert.equal(await me(base,pair.accessToken),401,"the access token made during the reset still works");
    }
    assert.equal(await runInHospital(hA,()=>prisma.refreshToken.count({where:{userId:victim.id,revoked:false}})),0,"a refresh session survived the reset");
    const twice=await refreshFor(admin);
    const both=await Promise.all([1,2].map(()=>post(base,"/auth/refresh",null,{refreshToken:twice})));
    assert.equal(both.filter(x=>x.status===200).length,1,"one refresh token gave two sessions");
    console.log("PASS P3 Cloud refresh racing a reset, and double-spent refresh tokens");

    // P3: a token from before revisions existed stops working once the password changes.
    const old=await staff("DOCTOR","Old-fictional-"+tag);
    const legacy=legacyAccess(old);
    assert.equal(await me(base,legacy),200);
    await new Promise(res=>setTimeout(res,1100)); // the change happens in a later second than the token
    r=await post(base,`/users/${old.id}/reset-password`,adminToken,{newPassword:"Old-fictional-new-"+tag});
    assert.equal(r.status,200);
    assert.equal(await me(base,legacy),401,"a legacy token outlived the password change");
    console.log("PASS P3 Cloud legacy tokens end with the password");

    // P3: another application instance refuses the old token at once and closes its socket.
    child=spawn(process.execPath,[require.resolve("./helpers/second-instance.cjs")],{env:{...process.env},stdio:["ignore","pipe","inherit"]});
    // The child prints log lines too; its port is the first line that is only digits.
    const port = await new Promise((res, rej) => { let buf = ''; child.stdout.on('data', (d) => { buf += d; const m = buf.match(/^(\d+)$/m); if (m) res(Number(m[1])); }); child.once('exit', rej); });
    const other="http://127.0.0.1:"+port;
    const person=await staff("PHARMACIST","Person-fictional-"+tag);
    const tok=await access(person);
    assert.equal(await me(other,tok),200);
    const ws=new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await once(ws,"open");
    const authed=new Promise(res=>ws.on("message",m=>{if(JSON.parse(String(m)).type==="AUTH_OK")res();}));
    ws.send(JSON.stringify({type:"AUTH",token:tok}));await authed;
    const closed=new Promise(res=>ws.once("close",code=>res(code)));
    r=await post(base,`/users/${person.id}/reset-password`,adminToken,{newPassword:"Person-fictional-new-"+tag});
    assert.equal(r.status,200);
    assert.equal(await me(other,tok),401,"the other instance still accepted the old token");
    const code=await Promise.race([closed,new Promise(res=>setTimeout(()=>res("still open"),5000))]);
    assert.equal(code,4001,"the other instance kept the old socket open");
    console.log("PASS P3 Cloud: another instance refuses old tokens at once and closes old sockets");
  } finally { child?.kill(); server.close(); }
  console.log("All Cloud session regression tests passed");
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
