// Staging only: concurrent load on the real Cloud API, as a fictional doctor in the fictional demo hospital.
// A throwaway account (loadtest@zakatech-demo.test) gets a random password generated here, used only in
// this process and never printed or stored elsewhere; it signs in through the normal login and is
// switched off again at the end. Requests are read-only (patients, visits, notifications,
// appointments, me). Prints counts, latencies and status codes only.
const crypto=require("node:crypto");
const bcrypt=require("/app/node_modules/bcryptjs");
const API=process.env.LOAD_TEST_API||"https://cloud-horama-api-staging.up.railway.app";
const USERS=Math.min(Number(process.env.LOAD_TEST_USERS||20),40),SECONDS=Math.min(Number(process.env.LOAD_TEST_SECONDS||60),180);
const PATHS=["/api/auth/me","/api/patients?page=1&limit=20","/api/visits?limit=20","/api/notifications","/api/appointments"];
module.exports=async function loadTest(psql,demo){
 const password=crypto.randomBytes(24).toString("base64url");
 const hash=bcrypt.hashSync(password,10);
 psql(`INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
  VALUES('${demo}','horama-load-test','HZ-LOAD-TEST','loadtest@zakatech-demo.test',:'hash','Load','Test (fictional)','DOCTOR',now())
  ON CONFLICT (hospital_id,email) DO UPDATE SET "passwordHash"=EXCLUDED."passwordHash","isActive"=true,"updatedAt"=now();`,{hash});
 try{
  const login=await fetch(API+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({hospital:"zakatech-demo",email:"loadtest@zakatech-demo.test",password}),signal:AbortSignal.timeout(15000)});
  if(!login.ok)throw Error("Load-test sign-in failed with HTTP "+login.status);
  const {accessToken}=await login.json();
  const headers={Authorization:"Bearer "+accessToken,"X-Hospital-Code":"zakatech-demo"};
  const lat=[],codes={};let errors=0;
  const stop=Date.now()+SECONDS*1000;
  async function user(i){
   let k=i;
   while(Date.now()<stop){
    const path=PATHS[k++%PATHS.length],t=performance.now();
    try{const r=await fetch(API+path,{headers,signal:AbortSignal.timeout(20000)});await r.arrayBuffer();
     codes[r.status]=(codes[r.status]||0)+1;if(r.status>=500)errors++;}
    catch{errors++;codes.timeout=(codes.timeout||0)+1}
    lat.push(performance.now()-t);
    await new Promise(r=>setTimeout(r,200+Math.random()*300)); // a person clicks every ~0.2–0.5 s at most
   }
  }
  await Promise.all(Array.from({length:USERS},(_,i)=>user(i)));
  lat.sort((a,b)=>a-b);
  const p=x=>lat[Math.min(lat.length-1,Math.floor(lat.length*x))].toFixed(0);
  console.log(`Load test: ${USERS} concurrent staff for ${SECONDS} s → ${lat.length} requests (${(lat.length/SECONDS).toFixed(1)}/s)`);
  console.log(`Load test: latency p50 ${p(0.5)} ms, p95 ${p(0.95)} ms, p99 ${p(0.99)} ms, max ${lat.at(-1).toFixed(0)} ms`);
  console.log(`Load test: status codes ${JSON.stringify(codes)}; server errors or timeouts ${errors}`);
  console.log(errors===0&&Number(p(0.95))<2000?"PASS load test: no server errors, p95 under 2 s":"REVIEW load test: see figures above");
 }finally{
  psql(`UPDATE cloud_emr.users SET "isActive"=false,"passwordHash"='DISABLED-NOT-A-PASSWORD-HASH',"updatedAt"=now() WHERE hospital_id='${demo}' AND email='loadtest@zakatech-demo.test';
   DELETE FROM cloud_emr.refresh_tokens WHERE hospital_id='${demo}' AND "userId"='horama-load-test';`);
  console.log("Load test: throwaway account switched off");
 }
};
