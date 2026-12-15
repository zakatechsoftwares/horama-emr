const assert=require("node:assert/strict");
const {randomUUID,randomBytes,scryptSync,createHash}=require("node:crypto");
const {spawnSync}=require("node:child_process");
const {chromium}=require("playwright-core");
const env=process.env,origin="https://zakatech-hms.up.railway.app";
const host="postgres-n8lf.railway.internal",database="zakatech_cloud_staging";
if(env.RAILWAY_SERVICE_ID!=="ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9"
 ||env.RAILWAY_ENVIRONMENT_ID!=="8191156f-0889-4eac-b9ef-3872603d7832"
 ||env.CLOUD_STAGING_PRIVATE_HOST!==host||!env.DB_PASS)throw Error("Unexpected Railway staging target");
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
function sql(input){
 const p=spawnSync("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1"],{input,encoding:"utf8",env:{
  PATH:env.PATH,PGHOST:host,PGDATABASE:database,PGPORT:"5432",PGUSER:"postgres",
  PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=20000",PGCONNECT_TIMEOUT:"10"
 }});
 if(p.status!==0)throw Error((p.stderr||"Database connection failed").split("\n")[0].replace(/\S+@\S+/g,"[address]"));
 return p.stdout.trim();
}
assert.equal(sql("SELECT current_database()"),database);
const tag=randomBytes(5).toString("hex"),slug="qa-cloud-"+tag,hospital=randomUUID();
const other={hospital:randomUUID(),slug:slug+"-other"};
const password=randomBytes(21).toString("hex"),salt=randomBytes(32);
const hash="scrypt:"+salt.toString("hex")+":"+scryptSync(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString("hex");
const makeUser=(role,membershipRole,h=hospital)=>({role,membershipRole,h,id:randomUUID(),staffId:randomUUID(),login:role.toLowerCase()+"-"+tag,session:randomUUID()});
const nurse=makeUser("NURSE","NURSE"),bookkeeper=makeUser("ACCOUNTANT","STAFF"),clerk=makeUser("RECEPTIONIST","STAFF"),
 reviewer=makeUser("ADMIN","HOSPITAL_ADMIN"),outside=makeUser("NURSE","NURSE",other.hospital);
const lab=makeUser("LAB_SCIENTIST","STAFF"),radiologist=makeUser("RADIOLOGIST","STAFF"),pharmacy=makeUser("PHARMACIST","STAFF");
const doctor=makeUser("DOCTOR","CLINICIAN");
const users=[nurse,lab,pharmacy,doctor,clerk,radiologist];
const path=(p,h=hospital)=>origin+p+"?hospital="+h;

function setup(){
 const userSql=users.map(u=>{
  const email=u.login+"-"+u.id.slice(0,6)+"@example.invalid",subject="staff:"+u.id;
  return `
 INSERT INTO cloud_core.identities(id,email) VALUES(${q(u.id)},${q(email)});
 INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES(${q(u.h)},${q(u.id)},${q(u.membershipRole)});
 INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES(${q(u.h)},${q(u.staffId)},${q("QA-"+u.id)},${q(email)},'NO-LOCAL-LOGIN','Fictional',${q(u.role)},${q(u.role)},now());
 INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES(${q(u.h)},${q(u.id)},${q(u.staffId)});
 ${u.role==="ADMIN"?
   "INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES("+q(u.session)+","+q(u.id)+",now()+interval '10 minutes');":
   "INSERT INTO cloud_core.auth_bindings(issuer,subject,identity_id) VALUES("+[origin,subject,u.id].map(q).join(",")+"); "+
   "INSERT INTO cloud_core.staff_login_credentials(hospital_id,login_name,identity_id,issuer,subject,password_hash) VALUES("+[u.h,u.login,u.id,origin,subject,hash].map(q).join(",")+");"}
 `;
 }).join("");
 sql(`BEGIN;
 INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES
 (${q(hospital)},${q(slug)},'Fictional acceptance hospital','ACTIVE'),
 (${q(other.hospital)},${q(other.slug)},'Fictional isolation hospital','ACTIVE');
 ${userSql}
 COMMIT;`);
}
function disable(){
 const ids=users.map(u=>q(u.id)).join(","),hospitals=[hospital,other.hospital].map(q).join(",");
 sql(`BEGIN;
 UPDATE cloud_core.staff_login_credentials SET active=false WHERE identity_id IN (${ids});
 UPDATE cloud_core.sessions SET revoked_at=now() WHERE identity_id IN (${ids}) AND revoked_at IS NULL;
 UPDATE cloud_core.memberships SET active=false WHERE identity_id IN (${ids});
 UPDATE cloud_core.identities SET active=false WHERE id IN (${ids});
 UPDATE cloud_core.hospitals SET status='ARCHIVED' WHERE id IN (${hospitals});
 COMMIT;`);
 console.log("PASS fictional logins revoked and both test hospitals archived");
}

async function show(page,name){
 await page.getByRole("heading",{name,exact:true}).first().waitFor();
}
async function login(context,user,target,hospitalSlug=slug){
 const page=await context.newPage();
 page.setDefaultTimeout(12000);
 await page.goto(origin+"/h/"+hospitalSlug+"/login");
 assert.equal(await page.locator("#hospital").count(),0,"Hospital code field should not be present");
 await page.locator("#staffId").fill(user.login);
 await page.locator("#password").fill(password);
 await page.getByRole("button",{name:"Sign In",exact:true}).click();
 await page.waitForURL(origin+"/hospital?site="+hospitalSlug);
 await page.getByRole("main").getByText("Role:",{exact:false}).first().waitFor();
 assert.equal(await page.locator("select#hospital").count(),0,"Single hospital should be selected automatically");
 await page.goto(target);
 return page;
}
async function menu(page,entry){
 await page.getByRole("button",{name:"Navigation menu"}).click();
 await page.getByRole("link",{name:entry,exact:true}).first().click();
}
async function untilText(page,value){
 await page.getByText(value,{exact:true}).first().waitFor();
}

function seedClinical(){
 sql(`BEGIN;
 SELECT set_config('zakatech.hospital_id',${q(hospital)},true);
 INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName","registeredById","updatedAt") VALUES
  (${q(hospital)},${q('queue-patient-'+tag)},${q('QA-QUEUE-001-'+tag)},'Fictional','Queue Patient',${q(clerk.staffId)},now());
 INSERT INTO cloud_emr.visits(hospital_id,id,"patientId","doctorId","queueNumber",status,"checkedInById","updatedAt")
 VALUES(${q(hospital)},${q('queue-visit-'+tag)},${q('queue-patient-'+tag)},${q(doctor.staffId)},1,'WAITING_PHARMACY',${q(clerk.staffId)},now());
 INSERT INTO cloud_emr.encounters(hospital_id,id,"patientId","visitId","doctorId",status,"updatedAt")
 VALUES(${q(hospital)},${q('queue-encounter-'+tag)},${q('queue-patient-'+tag)},${q('queue-visit-'+tag)},${q(doctor.staffId)},'SUBMITTED',now());
 INSERT INTO cloud_emr.wards(hospital_id,id,name) VALUES
  (${q(hospital)},${q('queue-ward-'+tag)},'Fictional assigned ward'),(${q(hospital)},${q('unassigned-ward-'+tag)},'Fictional unassigned ward');
 INSERT INTO cloud_emr.beds(hospital_id,id,"wardId","bedNo",status) VALUES
  (${q(hospital)},${q('queue-bed-'+tag)},${q('queue-ward-'+tag)},'QA-1','OCCUPIED');
 INSERT INTO cloud_core.ward_nurse_assignments(hospital_id,staff_id,ward_id) VALUES
  (${q(hospital)},${q(nurse.staffId)},${q('queue-ward-'+tag)});
 INSERT INTO cloud_emr.admissions(hospital_id,id,"patientId","encounterId","wardId","bedId","admittedById",status,"admissionDiagnosis","updatedAt")
 VALUES(${q(hospital)},${q('queue-admission-'+tag)},${q('queue-patient-'+tag)},${q('queue-encounter-'+tag)},${q('queue-ward-'+tag)},${q('queue-bed-'+tag)},${q(doctor.staffId)},'ACTIVE','Fictional admission reason',now());
 INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"updatedAt") VALUES
 (${q(hospital)},${q('queue-lab-'+tag)},'Fictional lab request','LABORATORY',100,now()),
 (${q(hospital)},${q('queue-imaging-'+tag)},'Fictional imaging request','RADIOLOGY',100,now());
 INSERT INTO cloud_emr.investigations(hospital_id,id,"encounterId","patientId","serviceId","orderedById","updatedAt",cloud_request_id)
 VALUES(${q(hospital)},${q('queue-lab-request-'+tag)},${q('queue-encounter-'+tag)},${q('queue-patient-'+tag)},${q('queue-lab-'+tag)},${q(doctor.staffId)},now(),gen_random_uuid()),
 (${q(hospital)},${q('queue-imaging-request-'+tag)},${q('queue-encounter-'+tag)},${q('queue-patient-'+tag)},${q('queue-imaging-'+tag)},${q(doctor.staffId)},now(),gen_random_uuid());
 INSERT INTO cloud_emr.drug_items(hospital_id,id,"genericName",form,unit,"updatedAt")
 VALUES(${q(hospital)},${q('queue-drug-'+tag)},'Fictional medicine','TABLET','tablet',now());
 INSERT INTO cloud_emr.prescriptions(hospital_id,id,"encounterId","patientId","doctorId","updatedAt",cloud_request_id)
 VALUES(${q(hospital)},${q('queue-rx-'+tag)},${q('queue-encounter-'+tag)},${q('queue-patient-'+tag)},${q(doctor.staffId)},now(),gen_random_uuid());
 INSERT INTO cloud_emr.prescription_lines(hospital_id,id,"prescriptionId","drugItemId","drugName",dose,frequency,duration,route,quantity)
 VALUES(${q(hospital)},${q('queue-rx-line-'+tag)},${q('queue-rx-'+tag)},${q('queue-drug-'+tag)},'Fictional medicine','1 tablet','once daily','2 days','oral',2);
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","encounterId",status,"totalAmount","netAmount","paidAmount","balanceDue","paymentType",notes,"isClearedToQueue","updatedAt")
 VALUES(${q(hospital)},${q('queue-invoice-'+tag)},'QA-QUEUE-001',${q('queue-patient-'+tag)},${q('queue-encounter-'+tag)},'PAID',300,300,300,0,'OUT_OF_POCKET','CLOUD_CONSULTATION',true,now());
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","drugItemId",description,quantity,"unitPrice","totalPrice","approvalStatus",cloud_investigation_id,cloud_prescription_line_id) VALUES
 (${q(hospital)},${q('queue-lab-invoice-line-'+tag)},${q('queue-invoice-'+tag)},${q('queue-lab-'+tag)},NULL,'Fictional lab request',1,100,100,'APPROVED',${q('queue-lab-request-'+tag)},NULL),
 (${q(hospital)},${q('queue-rx-invoice-line-'+tag)},${q('queue-invoice-'+tag)},NULL,${q('queue-drug-'+tag)},'Fictional medicine',2,50,100,'APPROVED',NULL,${q('queue-rx-line-'+tag)}),
 (${q(hospital)},${q('queue-imaging-invoice-line-'+tag)},${q('queue-invoice-'+tag)},${q('queue-imaging-'+tag)},NULL,'Fictional imaging request',1,100,100,'APPROVED',${q('queue-imaging-request-'+tag)},NULL);
 INSERT INTO cloud_emr.shop_stock(hospital_id,id,"drugItemId",quantity,"updatedAt") VALUES
 (${q(hospital)},${q('queue-stock-'+tag)},${q('queue-drug-'+tag)},20,now());
 INSERT INTO cloud_emr.cloud_shop_lots(hospital_id,id,drug_id,batch_number,expiry_date,quantity) VALUES
 (${q(hospital)},${q('queue-lot-'+tag)},${q('queue-drug-'+tag)},'TEST-LOT',current_date+30,20);
 COMMIT;`);
}

async function main(){
 let browser;
 const errors=[];
 const check=async(name,run)=>{try{await run();}catch(err){const message=err.message.split("\n").slice(0,13).join(" ");errors.push(name);console.log("FAIL "+name+" "+message);}};
 setup();
 try{
  seedClinical();
  browser=await chromium.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox"],timeout:20000});
  await check("Laboratory queue",async()=>{
  const lp=await login(await browser.newContext({viewport:{width:1440,height:1000}}),lab,path("/laboratory/dashboard"));
  await lp.getByRole("link",{name:/View Test Queue/}).click();
  await lp.waitForURL(path("/laboratory/queue"));
  await show(lp,"Laboratory Queue");
  await lp.getByRole("button",{name:"Show tests"}).click();
  await untilText(lp,"Fictional lab request");
  const collect=lp.getByRole("link",{name:"Collect specimen"});
  assert.match(await collect.getAttribute("href"),new RegExp("op=lab\\.collect&investigationId=queue-lab-request-"+tag));
  await collect.click();
  await lp.getByLabel("Investigation ID").waitFor();
  assert.equal(await lp.getByLabel("Investigation ID").inputValue(),"queue-lab-request-"+tag);
  console.log("PASS laboratory dashboard opens Horama test queue with a paid result request and prefilled collection action");

  });
  await check("Doctor inpatient queue",async()=>{
  const dp=await login(await browser.newContext({viewport:{width:1440,height:1000}}),doctor,path("/doctor/inpatients"));
  await show(dp,"My Inpatients");
  await untilText(dp,"Fictional admission reason");
  const wardRound=dp.getByRole("link",{name:"Ward Round",exact:true});
  await wardRound.scrollIntoViewIfNeeded();
  const hit=await wardRound.evaluate(node=>{
   const box=node.getBoundingClientRect();
   const target=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
   return {canClick:node===target||node.contains(target),cover:target?.className||target?.tagName};
  });
  if(!hit.canClick)console.log("CHECK ward round link hit test "+JSON.stringify(hit));
  await wardRound.click();
  await dp.waitForURL(url=>url.pathname==="/rounds"&&url.searchParams.get("admissionId")==="queue-admission-"+tag);
  assert.equal(new URL(dp.url()).searchParams.get("admissionId"),"queue-admission-"+tag);
  await dp.getByRole("link",{name:"Record ward round",exact:true}).waitFor();
  console.log("PASS doctor inpatient table opens the selected patient's ward-round actions");

  });
  await check("Nurse ward board",async()=>{
  const np=await login(await browser.newContext({viewport:{width:1440,height:1000}}),nurse,path("/nurse/ward"));
  await show(np,"Ward & Bed Board");
  await untilText(np,"Fictional Queue Patient");
  await untilText(np,"Fictional admission reason");
  assert.equal(await np.getByText("Fictional unassigned ward",{exact:false}).count(),0);
  console.log("PASS nursing ward board shows the assigned ward, occupied bed and current admission");
  });
  await check("Pharmacy queue and access",async()=>{
  const pp=await login(await browser.newContext({viewport:{width:1440,height:1000}}),pharmacy,path("/pharmacy"));
  await show(pp,"Pharmacy");
  await untilText(pp,"Fictional medicine");
  await pp.getByRole("link",{name:/Dispense/}).filter({hasText:"Dispense"}).last().click();
  await show(pp,"Dispense Prescription");
  await pp.getByRole("button",{name:"Select batch"}).click();
  await pp.getByLabel("Batch").selectOption("queue-lot-"+tag);
  await pp.getByLabel("Quantity").fill("1");
  await pp.getByRole("button",{name:"Confirm dispense"}).click();
  await untilText(pp,"1 of 2 dispensed");
  assert.equal(sql(`SELECT quantity FROM cloud_emr.cloud_shop_lots WHERE hospital_id=${q(hospital)} AND id=${q('queue-lot-'+tag)}`),"19");
  console.log("PASS pharmacy queue opens selected prescription and dispenses one tablet from the selected batch");
  await pp.goto(path("/laboratory/queue"));
  await untilText(pp,"This screen is not available for your role. Use Department tools.");
  console.log("PASS pharmacist denied access to the laboratory queue");
  });
  await check("Written radiology report",async()=>{
  const rp=await login(await browser.newContext({viewport:{width:1440,height:1000}}),radiologist,path("/radiology/dashboard"));
  await rp.getByRole("link",{name:/View Imaging Queue/}).click();
  await rp.waitForURL(path("/radiology/queue"));
  await show(rp,"Radiology");
  await untilText(rp,"Fictional imaging request");
  assert.equal(await rp.getByText(/scanner integration|upload scan|view image/i).count(),0);
  await rp.getByRole("link",{name:/Enter Report/}).click();
  await rp.getByLabel("Findings",{exact:true}).waitFor();
  await rp.getByLabel("Findings",{exact:true}).fill("Fictional test findings recorded for staging acceptance.");
  await rp.getByLabel("Impression",{exact:true}).fill("Fictional report for staging acceptance.");
  rp.once("dialog",dialog=>dialog.accept());
  await rp.getByRole("button",{name:"Sign and release report"}).click();
  await untilText(rp,"Fictional report for staging acceptance.");
  console.log("PASS imaging queue uses the Horama layout and releases a written report without scanner or file controls");
  });
  if(errors.length)throw Error("Clinical checks failed: "+errors.join(", "));
 }finally{
  if(browser)await browser.close().catch(()=>{});
  disable();
 }
}

main().catch(err=>{
 console.log("FAIL "+(err.message||String(err)).split("\n").slice(0,16).join(" ").replaceAll(password,"[redacted]"));
 process.exitCode=1;
});
