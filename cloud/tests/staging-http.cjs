// 083: exercise compiled app routes with a signed synthetic cookie, not a real Google OAuth callback.
const assert=require("node:assert/strict"),jwt=require("jsonwebtoken"),{encode}=require("../auth-web/node_modules/next-auth/jwt"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs"),{startRehearsal,requireDisposable}=require("../scripts/staging-rehearsal.cjs");
const {setTimeout:sleep}=require("node:timers/promises");
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
let server;
async function main(){
 assert.throws(()=>requireDisposable({...process.env,CLOUD_CI_RUNTIME_URL:"postgresql://zak_ci_runtime:fake@production.example.invalid:5432/zakatech_cloud_ci"}));
 server=startRehearsal();
 const {child,url,origin,tenantSecret,nextAuthSecret}=server;
 let ready=false;
 for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error("Compiled application exited");try{const r=await fetch(url+"/",{signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break;}}catch{}await sleep(500);}
 assert.ok(ready,"Compiled application did not start");
 async function cookie(n){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n,cloudAccessToken=jwt.sign({sub,jti},tenantSecret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600});
  const value=await encode({secret:nextAuthSecret,token:{sub,cloudAccessToken,cloudExpiresAt:Math.floor(Date.now()/1000)+600,method:"STAFF"},maxAge:600});
  return "__Secure-next-auth.session-token="+value;
 }
 async function request(path,h,c,body,override={}){return fetch(url+path,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(20000),headers:{...(h?{"x-hospital-id":h}:{}),...(c?{cookie:c}:{}),...(body?{"content-type":"application/json",origin}:{}),...override},...(body?{method:"POST",body:JSON.stringify(body)}:{})});}
 async function expect(r,status){if(r.status!==status){const body=await r.text();throw Error("Unexpected HTTP status "+r.status+" expected "+status+"; "+body.slice(0,250));}return r;}
 const staff=await cookie(81),nurse=await cookie(90),doctor=await cookie(92),foreign=await cookie(91),other=await cookie(94);
 await expect(await request("/api/cloud/hospitals"),401);
 const hospitals=await (await expect(await request("/api/cloud/hospitals",null,staff),200)).json();assert.ok(hospitals.hospitals.some(h=>h.id===A));assert.ok(!hospitals.hospitals.some(h=>h.id===B));
 await expect(await request("/api/cloud/clinical",B,staff),403);
 await expect(await request("/api/cloud/admin",A,staff),403);
 const registration=await (await expect(await request("/api/cloud/clinical",A,staff,{action:"REGISTER",data:{firstName:"Fictional",lastName:"CompiledHttp83"}}),201)).json();
 const visit=await (await expect(await request("/api/cloud/clinical",A,staff,{action:"CHECK_IN",data:{patientId:registration.id,registrationServiceId:"free-a"}}),201)).json();
 const triage={action:"TRIAGE",id:visit.id,data:{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98}};
 await expect(await request("/api/cloud/clinical",A,nurse,triage,{origin:"https://untrusted.example.invalid"}),403);
 await expect(await request("/api/cloud/clinical",A,nurse,triage),200);
 const enc=await (await expect(await request("/api/cloud/clinical",A,doctor,{action:"START",id:visit.id}),201)).json();
 await expect(await request("/api/cloud/clinical",A,doctor,{action:"SAVE_DRAFT",id:enc.encounterId,data:{history:"Synthetic compiled route",plan:"Synthetic"}}),200);
 const read=await expect(await request("/api/cloud/clinical?encounter="+enc.encounterId,A,doctor),200);assert.equal(read.headers.get("cache-control"),"no-store");assert.equal((await read.json()).history,"Synthetic compiled route");
 await expect(await request("/api/cloud/clinical?encounter="+enc.encounterId,A,other),404);
 await expect(await request("/api/cloud/clinical?encounter="+enc.encounterId,B,foreign),403);
 // Bounded concurrent requests: same service, two tenants, no data crossing. No production capacity claim.
 const results=await Promise.all(Array.from({length:12},async(_,i)=>{const h=i%2===0?A:B,c=i%2===0?doctor:foreign;const r=await expect(await request("/api/cloud/clinical",h,c),200);const data=await r.json();assert.equal(data.hospitalId,h);if(h===B)assert.ok(!data.worklist.some(x=>x.visitId===visit.id));return true;}));assert.equal(results.length,12);
 console.log("[staging-rehearsal] PASS compiled Next.js HTTP, encrypted synthetic cookies, two-tenant workflow and concurrent reads");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(server?.child&&server.child.exitCode===null){server.child.kill("SIGTERM");await Promise.race([new Promise(r=>server.child.once("exit",r)),sleep(4000)]);if(server.child.exitCode===null)server.child.kill("SIGKILL");}});
