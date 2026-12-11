const assert=require("node:assert/strict");
const {randomBytes,randomUUID}=require("node:crypto");
const {PrismaClient}=require("@prisma/client");
const jwt=require("jsonwebtoken");
const {createPrototypeApp}=require("../server/prototype-app.cjs");
const {ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_CI_RUNTIME_URL||""),control=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[runtime,control].some(u=>u.hostname!=="127.0.0.1"||u.port!=="5432"||u.pathname!=="/zakatech_cloud_ci")||runtime.username!=="zak_ci_runtime"||control.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),op=new PrismaClient({datasourceUrl:control.toString()});
const secret=randomBytes(48).toString("hex");
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
let server,base,checks=0;
async function actor(hospital,role,label){
 const id=randomUUID(),sid=randomUUID();
 await op.$executeRaw`INSERT INTO cloud_core.identities(id,email) VALUES (${id}::uuid,${label+"@example.invalid"})`;
 await op.$executeRaw`INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES (${hospital}::uuid,${id}::uuid,${role})`;
 await op.$executeRaw`INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES (${sid}::uuid,${id}::uuid,now()+interval '1 hour')`;
 return {id,sid,token:jwt.sign({sub:id,jti:sid},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};
}
async function request(hospital,actor,path,status,method="GET",body){
 const r=await fetch(base+path,{method,headers:{"x-hospital-id":hospital,...(actor?{authorization:"Bearer "+actor.token}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,status,method+" "+path);checks++;
 return r.json();
}
async function direct(hospital,actor,fn){
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${hospital},true),set_config('zakatech.identity_id',${actor.id},true),set_config('zakatech.session_id',${actor.sid},true)`;
  return fn(tx);
 });
}
async function main(){
 const regA=await actor(A,"STAFF","pilot-reg-a"),regB=await actor(B,"HOSPITAL_ADMIN","pilot-reg-b"),docA=await actor(A,"CLINICIAN","pilot-doc-a"),docB=await actor(B,"CLINICIAN","pilot-doc-b");
 await new Promise((resolve,reject)=>{server=createPrototypeApp(db,{secret}).listen(0,"127.0.0.1",resolve);server.on("error",reject)});
 base="http://127.0.0.1:"+server.address().port;
 const sample={hospitalNumber:"PILOT-001",firstName:"Synthetic",lastName:"A"};
 await request(A,null,"/patients",401);
 await request(B,regA,"/patients",403);
 const pa=await request(A,regA,"/patients",201,"POST",sample);
 const pb=await request(B,regB,"/patients",201,"POST",{...sample,lastName:"B"});
 assert.notEqual(pa.id,pb.id);assert.equal(pa.hospital_number,pb.hospital_number);
 await request(A,regA,"/patients",409,"POST",sample);
 await request(A,regA,"/patients",400,"POST",{...sample,hospitalId:B});
 await request(A,docA,"/patients",403,"POST",{...sample,hospitalNumber:"PILOT-002"});
 assert.deepEqual((await request(A,regA,"/patients",200)).map(x=>x.id),[pa.id]);
 assert.deepEqual((await request(B,regB,"/patients",200)).map(x=>x.id),[pb.id]);
 await request(A,docA,"/patients/"+pb.id,404);
 await request(B,docB,"/patients/"+pa.id,404);
 const ea="/patients/"+pa.id+"/encounters",eb="/patients/"+pb.id+"/encounters";
 await request(A,regA,ea,403,"POST",{presentingComplaint:"Synthetic"});
 await request(A,docA,eb,404,"POST",{presentingComplaint:"Synthetic"});
 await request(A,docA,ea,400,"POST",{presentingComplaint:"Synthetic",clinicianId:docB.id});
 const e=await request(A,docA,ea,201,"POST",{presentingComplaint:"Fictional encounter A"});
 assert.equal(e.patient_id,pa.id);
 await request(B,docB,eb,201,"POST",{presentingComplaint:"Fictional encounter B"});
 await request(A,regA,ea,403);
 await request(A,docA,eb,404);
 assert.deepEqual((await request(A,docA,ea,200)).map(x=>x.id),[e.id]);
 assert.equal((await request(B,docB,eb,200))[0].presenting_complaint,"Fictional encounter B");
 console.log("[cloud-clinical] PASS tenant-scoped patient registration, duplicate protection, role restrictions and encounter isolation");
 // Direct restricted database tests bypass HTTP handler but never bypass RLS.
 assert.equal((await db.$queryRaw`SELECT id FROM cloud_clinical.patients`).length,0);
 assert.equal((await db.$queryRaw`SELECT id FROM cloud_clinical.encounters`).length,0);
 await assert.rejects(()=>direct(A,docA,tx=>tx.$executeRaw`INSERT INTO cloud_clinical.encounters(hospital_id,patient_id,clinician_id,presenting_complaint) VALUES (${A}::uuid,${pb.id}::uuid,${docA.id}::uuid,'Synthetic cross-hospital reference')`),e=>e.code==="P2010"&&String(e.meta?.code)==="23503");
 await assert.rejects(()=>direct(A,docA,tx=>tx.$executeRaw`INSERT INTO cloud_clinical.encounters(hospital_id,patient_id,clinician_id,presenting_complaint) VALUES (${B}::uuid,${pb.id}::uuid,${docA.id}::uuid,'Synthetic forbidden tenant')`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(A,regA,tx=>tx.$executeRaw`DELETE FROM cloud_clinical.patients WHERE id=${pa.id}::uuid`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>op.$queryRaw`SELECT id FROM cloud_clinical.patients`,e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 const simultaneous=await Promise.all(Array.from({length:20},(_,i)=>request(i%2?A:B,i%2?docA:docB,i%2?ea:eb,200)));
 simultaneous.forEach((rows,i)=>assert.equal(rows[0].presenting_complaint,i%2?"Fictional encounter A":"Fictional encounter B"));
 await op.$executeRaw`UPDATE cloud_core.subscriptions SET status='PAST_DUE' WHERE hospital_id=${A}::uuid`;
 await op.$executeRaw`UPDATE cloud_core.hospitals SET status='SUSPENDED' WHERE id=${A}::uuid`;
 await request(A,docA,ea,201,"POST",{presentingComplaint:"Fictional continuing care"});
 await op.$executeRaw`UPDATE cloud_core.hospitals SET status='ACTIVE' WHERE id=${A}::uuid`;
 await op.$executeRaw`UPDATE cloud_core.sessions SET revoked_at=now() WHERE id=${docA.sid}::uuid`;
 await request(A,docA,ea,401);
 assert.equal(await direct(A,docA,async tx=>(await tx.$queryRaw`SELECT id FROM cloud_clinical.encounters`).length),0);
 console.log("[cloud-clinical] PASS composite foreign key, forced RLS, denied control-plane clinical access, concurrency, continued care and revoked-session denial");
 console.log("[cloud-clinical] PASS "+checks+" HTTP assertions plus database checks");
}
main().catch(e=>{console.error("[cloud-clinical] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{if(server)await new Promise(r=>server.close(r));await Promise.all([db.$disconnect(),op.$disconnect()]);});
