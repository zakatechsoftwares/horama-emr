// Real HTTP regression tests, only against the disposable GitHub Actions database.
const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const { randomBytes, randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const bcrypt = require("bcryptjs");
const url = new URL(process.env.DATABASE_URL || "");
if (process.env.GITHUB_ACTIONS !== "true" || process.env.EMR_DISPOSABLE_CI !== "true" ||
    process.env.STAGING_MODE !== "true" || process.env.DEPLOYMENT_MODE !== "SINGLE_TENANT" ||
    process.env.ENABLE_SPECIALIST_MODULES !== "true" || url.hostname !== "127.0.0.1" ||
    url.port !== "5432" || url.pathname !== "/emr_ci" || url.searchParams.get("schema") !== "public")
  throw new Error("Refusing to test against non-disposable database");
const prisma = new PrismaClient();
const suffix = randomUUID(), password = randomBytes(32).toString("hex");
const port = 4012;
const base = "http://127.0.0.1:" + port;
let child;
let checks=0;
async function raw(path, token, method="GET", body) {
  const r=await fetch(base+path,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  return {status:r.status,data:await r.json()};
}
async function request(path,status,token,method="GET",body) {
  const r=await raw(path,token,method,body);
  assert.equal(r.status,status,method+" "+path);
  checks++;
  return r.data;
}
async function login(role) {
  const email="ci-"+role.toLowerCase()+"-"+suffix+"@example.invalid";
  const u=await prisma.user.create({data:{email,staffId:"CI-"+role+"-"+suffix,firstName:"Synthetic",lastName:"CI",role,passwordHash:await bcrypt.hash(password,10)}});
  const r=await request("/api/auth/login",200,null,"POST",{email,password});
  assert.equal(r.user.role,role);
  return {id:u.id,token:r.accessToken};
}
async function main(){
  child=spawn(process.execPath,["dist/index.js"],{env:{...process.env,PORT:String(port),JWT_SECRET:randomBytes(48).toString("hex"),JWT_REFRESH_SECRET:randomBytes(48).toString("hex")},stdio:["ignore","inherit","inherit"]});
  let ready=false;
  for(let i=0;i<40;i++){try{await request("/health",200);ready=true;break;}catch{} await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready,"API not ready");
  const doc=await login("DOCTOR"),phy=await login("PHYSIOTHERAPIST"),admin=await login("ADMIN"),cash=await login("CASHIER");
  const patient=await prisma.patient.create({data:{hospitalNumber:"CI-A-"+suffix,firstName:"Synthetic",lastName:"A",gender:"FEMALE"}});
  const other=await prisma.patient.create({data:{hospitalNumber:"CI-B-"+suffix,firstName:"Synthetic",lastName:"B",gender:"MALE"}});
  const encounter=await prisma.encounter.create({data:{patientId:patient.id,doctorId:doc.id,createdById:doc.id}});
  const locked=await prisma.encounter.create({data:{patientId:patient.id,doctorId:doc.id,status:"LOCKED"}});
  const c=await prisma.theaterCase.create({data:{patientId:patient.id,encounterId:encounter.id,procedureName:"Synthetic procedure",scheduledStart:new Date(),status:"IN_PROGRESS",surgeonId:doc.id,createdById:doc.id}});
  const fracture={patientId:patient.id,encounterId:encounter.id,anatomicalSite:"Left radius",fractureType:"Synthetic test",injuryDateTime:new Date().toISOString(),managementType:"CONSERVATIVE"};
  await request("/api/fractures/",400,doc.token,"POST",{...fracture,patientId:other.id});
  await request("/api/fractures/",403,doc.token,"POST",{...fracture,encounterId:locked.id});
  await request("/api/fractures/",403,cash.token,"POST",fracture);
  const f=await request("/api/fractures/",201,doc.token,"POST",fracture);
  assert.equal(f.patientId,patient.id);
  const updated=await request("/api/fractures/"+f.id,200,doc.token,"PATCH",{healingStatus:"IN_PROGRESS",healingNotes:"Synthetic follow-up"});
  assert.equal(updated.healingStatus,"IN_PROGRESS");
  assert.ok((await request("/api/fractures/patient/"+patient.id,200,phy.token)).some(r=>r.id===f.id));
  await request("/api/fractures/patient/"+patient.id,403,cash.token);
  console.log("[clinical] PASS fracture creation, retrieval, update, wrong patient, locked note and denied role");
  const assessment={encounterId:encounter.id,rangeOfMotionData:[{joint:"Elbow",movement:"Flexion",degrees:90}],gaitDescription:"Synthetic gait"};
  const ortho=await request("/api/ortho-assessments/",201,doc.token,"POST",assessment);
  const again=await request("/api/ortho-assessments/",201,doc.token,"POST",{...assessment,gaitDescription:"Updated synthetic gait"});
  assert.equal(again.id,ortho.id);
  assert.equal((await request("/api/ortho-assessments/"+encounter.id,200,phy.token)).gaitDescription,"Updated synthetic gait");
  await request("/api/ortho-assessments/",403,doc.token,"POST",{...assessment,encounterId:locked.id});
  await request("/api/ortho-assessments/",400,doc.token,"POST",{...assessment,rangeOfMotionData:[{joint:"Elbow",movement:"Flexion",degrees:"bad"}]});
  console.log("[clinical] PASS orthopaedic assessment upsert, retrieval, locked note and invalid range");
  const session={patientId:patient.id,encounterId:encounter.id,exercisesPrescribed:"Synthetic rehabilitation",painScore:3,mobilityScore:5,nextFollowUpDate:new Date().toISOString()};
  await request("/api/physio/",400,phy.token,"POST",{...session,painScore:11});
  await request("/api/physio/",400,phy.token,"POST",{...session,patientId:other.id});
  const physio=await request("/api/physio/",201,phy.token,"POST",session);
  assert.equal(physio.therapistId,phy.id);
  assert.ok((await request("/api/physio/patient/"+patient.id,200,doc.token)).some(r=>r.id===physio.id));
  assert.ok((await request("/api/physio/upcoming",200,phy.token)).some(r=>r.id===physio.id));
  console.log("[clinical] PASS physiotherapy session, history, follow-up queue and invalid data");
  const implant=await request("/api/implants/items",201,admin.token,"POST",{sku:"CI-"+suffix,name:"Synthetic implant",unit:"piece",minimumStock:1});
  await request("/api/implants/receipts",201,admin.token,"POST",{implantItemId:implant.id,quantity:3});
  const usage={implantItemId:implant.id,theaterCaseId:c.id,patientId:patient.id,quantity:2};
  await request("/api/implants/usage",400,doc.token,"POST",{...usage,patientId:other.id});
  await request("/api/implants/usage",403,cash.token,"POST",usage);
  const simultaneous=await Promise.all([raw("/api/implants/usage",doc.token,"POST",usage),raw("/api/implants/usage",doc.token,"POST",usage)]);
  assert.deepEqual(simultaneous.map(x=>x.status).sort(),[201,409]);
  checks+=2;
  assert.equal((await prisma.implantStock.findUniqueOrThrow({where:{implantItemId:implant.id}})).quantity,1);
  const usageRows=await request("/api/implants/usage/case/"+c.id,200,doc.token);
  assert.equal(usageRows.length,1);
  assert.equal(usageRows[0].quantity,2);
  console.log("[clinical] PASS implant catalogue, receipt, usage, concurrent oversell protection and stock reconciliation");
  await request("/api/maternity/bookings",400,doc.token,"POST",{patientId:other.id});
  await request("/api/maternity/bookings",403,cash.token,"POST",{patientId:patient.id});
  const anc=await request("/api/maternity/bookings",201,doc.token,"POST",{patientId:patient.id,gravida:2,para:1});
  const details=await request("/api/maternity/bookings/"+anc.id,200,doc.token);
  assert.equal(details.patientId,patient.id);
  assert.equal(details.gravida,2);
  console.log("[clinical] PASS ANC booking, retrieval, gender validation and denied role");
  console.log("[clinical] PASS "+checks+" HTTP status assertions and record integrity checks");
}
main().catch(e=>{console.error("[clinical] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{if(child)child.kill("SIGTERM");await prisma.$disconnect();});
