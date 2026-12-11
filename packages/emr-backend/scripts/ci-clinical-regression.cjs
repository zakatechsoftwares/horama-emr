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
  // Standard outpatient journey. Only synthetic records, no external payment or messaging.
  const reception=await login("RECEPTIONIST"), nurse=await login("NURSE"), lab=await login("LAB_SCIENTIST"), pharmacy=await login("PHARMACIST");
  const registration=await prisma.service.create({data:{name:"CI registration "+suffix,category:"REGISTRATION",price:1000}});
  const testService=await prisma.service.create({data:{name:"CI laboratory "+suffix,category:"LABORATORY",price:2000}});
  const drug=await prisma.drugItem.create({data:{genericName:"Synthetic test item "+suffix,form:"TABLET",unit:"tablet",sellingPrice:100,shopStock:{create:{quantity:10}}}});
  const form={firstName:"Synthetic",lastName:"Outpatient",dob:"1990-01-01",gender:"FEMALE",phone:"00000000000",paymentType:"OUT_OF_POCKET"};
  await request("/api/patients/",403,cash.token,"POST",form);
  const outpatient=await request("/api/patients/",201,reception.token,"POST",form);
  await request("/api/patients/",400,reception.token,"POST",form);
  const visit=await request("/api/visits/",201,reception.token,"POST",{patientId:outpatient.id,registrationServiceId:registration.id});
  assert.equal(visit.status,"WAITING_PAYMENT");
  const registrationBill=await prisma.invoice.findUniqueOrThrow({where:{visitId:visit.id}});
  assert.equal(Number(registrationBill.balanceDue),1000);
  await request("/api/payments/",403,doc.token,"POST",{invoiceId:registrationBill.id,amount:1000,method:"CASH"});
  await request("/api/payments/",400,cash.token,"POST",{invoiceId:registrationBill.id,amount:1001,method:"CASH"});
  await request("/api/payments/",201,cash.token,"POST",{invoiceId:registrationBill.id,amount:1000,method:"CASH",reference:"CI-REG-"+suffix});
  assert.equal((await prisma.visit.findUniqueOrThrow({where:{id:visit.id}})).status,"WAITING_TRIAGE");
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({where:{id:registrationBill.id}})).balanceDue),0);
  await request("/api/visits/",400,reception.token,"POST",{patientId:outpatient.id});
  console.log("[core] PASS registration, duplicate detection, registration billing, cash clearance and queue");
  await request("/api/vitals/",400,nurse.token,"POST",{visitId:visit.id});
  await request("/api/vitals/",201,nurse.token,"POST",{visitId:visit.id,temperature:36.8,weight:72,height:180,bloodPressureSystolic:120,bloodPressureDiastolic:80,pulseRate:76});
  assert.equal((await prisma.vitalSigns.findUniqueOrThrow({where:{visitId:visit.id}})).bmi,22.2);
  await request("/api/visits/"+visit.id,200,nurse.token,"PATCH",{status:"WAITING_DOCTOR",doctorId:doc.id});
  const consultation=await request("/api/encounters/",201,doc.token,"POST",{patientId:outpatient.id,visitId:visit.id});
  assert.equal((await request("/api/encounters/",200,doc.token,"POST",{patientId:outpatient.id,visitId:visit.id})).id,consultation.id);
  await request("/api/encounters/"+consultation.id,200,doc.token,"PATCH",{managementPlan:"Synthetic test plan"});
  const order={encounterId:consultation.id,patientId:outpatient.id,orders:[{serviceId:testService.id,clinicalDetails:"Synthetic test indication",specimenType:"Blood"}]};
  await request("/api/investigations/",201,doc.token,"POST",order);
  const inv=await prisma.investigation.findFirstOrThrow({where:{encounterId:consultation.id,serviceId:testService.id}});
  const rx=await request("/api/prescriptions/",201,doc.token,"POST",{encounterId:consultation.id,patientId:outpatient.id,lines:[{drugItemId:drug.id,drugName:drug.genericName,dose:"Synthetic dose",frequency:"Once",duration:"One day",quantity:2,route:"Oral"}]});
  const line=rx.lines[0];
  const submitted=await request("/api/encounters/"+consultation.id+"/submit",200,doc.token,"POST");
  assert.equal(submitted.status,"SUBMITTED");
  await request("/api/encounters/"+consultation.id+"/submit",400,doc.token,"POST");
  const bill=await prisma.invoice.findUniqueOrThrow({where:{encounterId:consultation.id}});
  assert.ok(Number(bill.balanceDue)>=2200);
  await request("/api/pharmacy/dispense",400,pharmacy.token,"POST",{prescriptionLineId:line.id,quantity:2});
  await request("/api/payments/",201,cash.token,"POST",{invoiceId:bill.id,amount:Number(bill.balanceDue),method:"CASH",reference:"CI-CLINIC-"+suffix});
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({where:{id:bill.id}})).balanceDue),0);
  const result=await request("/api/investigations/"+inv.id+"/result",200,lab.token,"PATCH",{result:"Synthetic result",specimenType:"Blood",specimenCollectedAt:new Date().toISOString(),isPartial:false});
  assert.equal(result.status,"COMPLETED");
  await request("/api/pharmacy/dispense",400,pharmacy.token,"POST",{prescriptionLineId:line.id,quantity:3});
  await request("/api/pharmacy/dispense",201,pharmacy.token,"POST",{prescriptionLineId:line.id,quantity:2});
  await request("/api/pharmacy/dispense",400,pharmacy.token,"POST",{prescriptionLineId:line.id,quantity:2});
  assert.equal((await prisma.shopStock.findUniqueOrThrow({where:{drugItemId:drug.id}})).quantity,8);
  assert.equal((await prisma.prescriptionLine.findUniqueOrThrow({where:{id:line.id}})).status,"DISPENSED");
  console.log("[core] PASS triage, encounter, laboratory and prescription ordering, invoice settlement, result entry, dispensing and stock checks");
  console.log("[clinical] PASS "+checks+" HTTP status assertions and record integrity checks");
}
main().catch(e=>{console.error("[clinical] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{if(child)child.kill("SIGTERM");await prisma.$disconnect();});
