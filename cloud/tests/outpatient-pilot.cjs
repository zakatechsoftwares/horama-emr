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
 const ra=await actor(A,"STAFF","out-reg-a"),rb=await actor(B,"STAFF","out-reg-b"),na=await actor(A,"NURSE","out-nurse-a"),nb=await actor(B,"NURSE","out-nurse-b"),da=await actor(A,"CLINICIAN","out-doc-a"),dbb=await actor(B,"CLINICIAN","out-doc-b"),other=await actor(A,"CLINICIAN","out-other-a");
 await new Promise((resolve,reject)=>{server=createPrototypeApp(db,{secret}).listen(0,"127.0.0.1",resolve);server.on("error",reject)});
 base="http://127.0.0.1:"+server.address().port;
 const p={hospitalNumber:"OUT-001",firstName:"Fictional",lastName:"Pilot"};
 const pa=await request(A,ra,"/patients",201,"POST",p),pb=await request(B,rb,"/patients",201,"POST",p),pa2=await request(A,ra,"/patients",201,"POST",{...p,hospitalNumber:"OUT-002"});
 const va=await request(A,ra,"/patients/"+pa.id+"/visits",201,"POST",{}),vb=await request(B,rb,"/patients/"+pb.id+"/visits",201,"POST",{});
 await request(A,ra,"/patients/"+pb.id+"/visits",404,"POST",{});
 await request(A,na,"/patients/"+pa.id+"/visits",403,"POST",{});
 assert.equal((await request(A,ra,"/patients/"+pa.id+"/visits",200))[0].id,va.id);
 const vit={systolic:120,diastolic:80,pulse:75,temperatureC:36.8};
 const aVitals="/visits/"+va.id+"/vitals",bVitals="/visits/"+vb.id+"/vitals";
 await request(A,ra,aVitals,403,"POST",vit);
 await request(A,na,bVitals,404,"POST",vit);
 await request(A,na,aVitals,400,"POST",{...vit,diastolic:130});
 await request(A,na,aVitals,201,"POST",vit);
 await request(B,nb,bVitals,201,"POST",{...vit,pulse:83});
 await request(A,ra,aVitals,403);
 assert.equal((await request(A,da,aVitals,200))[0].pulse,75);
 assert.equal((await request(B,dbb,bVitals,200))[0].pulse,83);
 const ea=await request(A,da,"/visits/"+va.id+"/encounters",201,"POST",{presentingComplaint:"Fictional A"}),eb=await request(B,dbb,"/visits/"+vb.id+"/encounters",201,"POST",{presentingComplaint:"Fictional B"});
 await request(A,da,"/visits/"+va.id+"/encounters",409,"POST",{presentingComplaint:"Duplicate"});
 await request(A,da,"/visits/"+vb.id+"/encounters",404,"POST",{presentingComplaint:"Wrong tenant"});
 const unusedVisit=await request(A,ra,"/patients/"+pa.id+"/visits",201,"POST",{});
 await assert.rejects(()=>direct(A,da,tx=>tx.$executeRaw`INSERT INTO cloud_clinical.encounters(hospital_id,patient_id,clinician_id,presenting_complaint,visit_id) VALUES (${A}::uuid,${pa2.id}::uuid,${da.id}::uuid,'Mismatch',${unusedVisit.id}::uuid)`),e=>e.code==="P2010"&&String(e.meta?.code)==="23503");
 const ar="/encounters/"+ea.id+"/prescriptions",br="/encounters/"+eb.id+"/prescriptions",ai="/encounters/"+ea.id+"/investigations",bi="/encounters/"+eb.id+"/investigations";
 const rx={lines:[{medication:"Synthetic item only",instructions:"Fictional instructions only"}]};
 await request(A,other,ar,403,"POST",rx);
 await request(A,da,br,404,"POST",rx);
 await request(A,da,ar,400,"POST",{lines:[...rx.lines,{medication:"",instructions:"invalid"}]});
 assert.equal((await request(A,da,ar,200)).length,0);
 const r=await request(A,da,ar,201,"POST",rx);
 const rbRx=await request(B,dbb,br,201,"POST",{lines:[{medication:"Synthetic B",instructions:"Fictional"}]});
 assert.equal(r.lines.length,1);
 await request(A,na,ar,403);
 assert.equal((await request(A,da,ar,200))[0].lines[0].medication,"Synthetic item only");
 await request(A,other,ai,403,"POST",{testName:"Synthetic test"});
 await request(A,da,bi,404,"POST",{testName:"Wrong tenant"});
 await request(A,da,ai,201,"POST",{testName:"Synthetic test A"});
 await request(B,dbb,bi,201,"POST",{testName:"Synthetic test B"});
 assert.equal((await request(A,da,ai,200))[0].test_name,"Synthetic test A");
 assert.equal((await request(B,dbb,bi,200))[0].test_name,"Synthetic test B");
 await assert.rejects(()=>direct(A,da,tx=>tx.$executeRaw`INSERT INTO cloud_clinical.prescription_lines(hospital_id,prescription_id,medication,instructions) VALUES (${A}::uuid,${rbRx.id}::uuid,'Synthetic','Forbidden')`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(A,na,tx=>tx.$executeRaw`INSERT INTO cloud_clinical.vital_signs(hospital_id,visit_id,recorded_by,systolic,diastolic,pulse,temperature_c) VALUES (${A}::uuid,${vb.id}::uuid,${na.id}::uuid,120,80,75,36.8)`),e=>e.code==="P2010"&&String(e.meta?.code)==="23503");
 const all=await db.$queryRaw`SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cloud_clinical' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity`;assert.equal(all[0].n,7);
 for(const query of [db.$queryRaw`SELECT id FROM cloud_clinical.visits`,db.$queryRaw`SELECT id FROM cloud_clinical.vital_signs`,db.$queryRaw`SELECT id FROM cloud_clinical.prescriptions`,db.$queryRaw`SELECT id FROM cloud_clinical.prescription_lines`,db.$queryRaw`SELECT id FROM cloud_clinical.investigations`])assert.equal((await query).length,0);
 await assert.rejects(()=>op.$queryRaw`SELECT id FROM cloud_clinical.vital_signs`,e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-outpatient] PASS "+checks+" HTTP assertions, atomic order validation, tenant-qualified relationships, nurse permissions and seven forced-RLS tables");
}
main().catch(e=>{console.error("[cloud-outpatient] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{if(server)await new Promise(r=>server.close(r));await Promise.all([db.$disconnect(),op.$disconnect()]);});
