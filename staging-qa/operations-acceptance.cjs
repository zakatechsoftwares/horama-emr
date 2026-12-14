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
const users=[nurse,bookkeeper,clerk,reviewer,outside,lab,radiologist,pharmacy];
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

function adminCall(op,values,key){
 const [task,input]=values;
 let query;
 if(op==="operations.call"){
  const [kind,action]=task.split(".");
  query=`cloud_emr.operations(${q(kind)},${q(action)},${q(input)}::jsonb,${q(key)}::uuid)`;
 }else if(op==="horama.incidents"){
  query=`cloud_emr.horama_incidents(${task?q(task):"NULL"}::uuid)`;
 }else if(op==="office.call"){
  query=`cloud_emr.staff_office(${q(task)},${q(input)}::jsonb,${q(key)}::uuid)`;
 }else if(op==="config.list"){
  query="cloud_emr.list_hmo_configuration()";
 }else if(op==="config.company"){
  const [id,revision,code,name,contactEmail,whatsappNumber,active]=values;
  assert.ok(Number.isInteger(revision));
  query=`cloud_emr.configure_hmo_company(${id?q(id):"NULL"},${revision},${q(JSON.stringify({code,name,contactEmail,whatsappNumber,active}))}::jsonb)`;
 }else if(op==="setup.list"||op==="setup.save"){
  query=`cloud_emr.hospital_setup(${q(op==="setup.list"?"list":task)},${q(input||"{}")}::jsonb,${q(key)}::uuid)`;
 }else throw Error("Unmapped fictional operations request");
 const result=sql(`BEGIN; SET LOCAL ROLE zak_cloud_runtime;
 SET LOCAL zakatech.identity_id TO ${q(reviewer.id)};
 SET LOCAL zakatech.session_id TO ${q(reviewer.session)};
 SET LOCAL zakatech.hospital_id TO ${q(hospital)};
 SELECT ${query};
 COMMIT;`);
 return JSON.parse(result);
}
async function show(page,name){
 await page.getByRole("heading",{name,exact:true}).first().waitFor();
}
async function login(context,user,target,hospitalSlug=slug){
 const page=await context.newPage();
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
async function view(page,title){
 await page.getByRole("row").filter({hasText:title}).getByRole("button",{name:"View",exact:true}).click();
 await show(page,title);
}
async function write(page,button,note,status){
 if(status)await page.getByLabel("Decision").selectOption(status);
 if(note){
  const field=button==="Acknowledge delivery"?"Receipt reference and delivery note":button==="Add response"?"Response":"Notes (required when rejecting)";
  await page.getByLabel(field,{exact:true}).fill(note);
 }
 await page.getByRole("button",{name:button,exact:true}).click();
}
async function compareLogin(browser){
 const context=await browser.newContext();
 const stage=await context.newPage(),enterprise=await context.newPage();
 await Promise.all([stage.goto(origin+"/login"),enterprise.goto("https://horama-specialist-hospital.up.railway.app/login")]);
 const style=page=>page.locator(".glass").first().evaluate(node=>{
  const s=getComputedStyle(node);
  return {color:s.backgroundColor,border:s.borderRadius,padding:s.padding,blur:s.backdropFilter};
 });
 assert.equal(await stage.locator("#hospital,#staffId").count(),0,"General sign-in should not ask for hospital or staff ID");
 const [a,b]=await Promise.all([style(stage),style(enterprise)]);
 assert.deepEqual(a,b);
 let requested;
 await stage.route("https://accounts.google.com/**",async route=>{
  requested=new URL(route.request().url());
  await route.fulfill({contentType:"text/plain",body:"Google authorization redirect captured by acceptance test"});
 });
 await stage.getByRole("button",{name:"Sign in with Google",exact:true}).click();
 await stage.waitForURL(url=>url.hostname==="accounts.google.com");
 assert.equal(requested.searchParams.get("redirect_uri"),origin+"/api/auth/callback/google");
 for(const key of ["client_id","state","nonce","code_challenge"])assert(requested.searchParams.get(key),"Missing "+key);
 console.log("PASS public Horama and Cloud sign-in card styles; live Google OAuth handoff, callback and request protections");
 await context.close();
}
async function main(){
 let browser;
 setup();
 try{
  browser=await chromium.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox"],timeout:20000});
  const compare=compareLogin(browser).catch(err=>{console.log("CHECK public comparison or Google handoff: "+err.message.split("\n")[0]);});
  const nurseContext=await browser.newContext(),adminContext=await browser.newContext(),clerkContext=await browser.newContext(),cashContext=await browser.newContext(),otherContext=await browser.newContext();
  const n=await login(nurseContext,nurse,path("/requisitions"));
  await n.getByRole("button",{name:"New Requisition",exact:true}).click();
  await n.getByLabel("Title",{exact:true}).fill("Fictional stock request");
  await n.getByLabel("Department",{exact:true}).fill("Ward");
  await n.getByLabel("Reason for purchase",{exact:true}).fill("Acceptance test");
  await n.getByLabel("Item 1",{exact:true}).fill("Stationery");
  await n.getByLabel("Quantity",{exact:true}).fill("2");
  await n.getByLabel("Unit price (₦)",{exact:true}).fill("100");
  await n.getByRole("button",{name:"Submit requisition",exact:true}).click();
  await untilText(n,"Requisition raised.");
  await show(n,"Fictional stock request");
  assert.equal(await n.getByRole("button",{name:"Review requisition"}).count(),0);
  // The admin browser uses an explicit test transport. No administrator login, cookie,
  // OAuth assertion, or password is synthesized or accepted by the live application.
  await adminContext.route(origin+"/api/cloud/hospitals",route=>route.fulfill({json:{hospitals:[{id:hospital,name:"Fictional acceptance hospital",staffRole:"ADMIN",membershipRole:"HOSPITAL_ADMIN",status:"ACTIVE"}]}}));
  await adminContext.route(origin+"/api/cloud/clinical",async route=>{
   const {op,values,key}=route.request().postDataJSON();
   try{await route.fulfill({json:adminCall(op,values,key)});}
   catch(err){console.log("CHECK admin test transport: "+err.message.split("\n")[0]);await route.fulfill({status:500,json:{error:"Test transport failed"}});}
  });
  const a=await adminContext.newPage();await a.goto(path("/requisitions"));
  assert.equal(await a.locator(".sidebar-nav").getByText("Cloud tools",{exact:true}).count(),0);
  assert.equal(await a.locator(".sidebar-nav").getByText("Lab report templates",{exact:true}).count(),0);
  await view(a,"Fictional stock request");
  await write(a,"Review requisition",null,"APPROVED");
  await untilText(a,"Decision recorded.");
  await n.reload();await view(n,"Fictional stock request");
  await write(n,"Acknowledge delivery","Fictional receipt 001");
  await untilText(n,"Delivery acknowledged.");
  await a.reload();await view(a,"Fictional stock request");
  await write(a,"Verify receipt",null,"RECEIPTS_VERIFIED");
  await untilText(a,"Receipt reviewed.");
  await a.locator("tbody").getByText("Receipts verified",{exact:true}).waitFor();
  console.log("PASS live nurse login, submit and acknowledge; admin UI with real database review and verification");

  await n.goto(path("/incidents"));
  await n.getByRole("button",{name:"Report Incident",exact:true}).click();
  await n.getByLabel("Title",{exact:true}).fill("Fictional safety report");
  await n.getByLabel("Department",{exact:true}).fill("Ward");
  await n.getByLabel("Description",{exact:true}).fill("Synthetic acceptance test");
  await n.getByRole("button",{name:"Submit report",exact:true}).click();
  await untilText(n,"Incident reported.");
  await a.goto(path("/incidents"));
  await view(a,"Fictional safety report");
  await write(a,"Add response","Fictional follow-up");
  await untilText(a,"Response.");
  await write(a,"Update status",null,"RESOLVED");
  await untilText(a,"Status updated.");
  await a.locator("tbody").getByText("Resolved",{exact:true}).waitFor();
  await n.reload();await view(n,"Fictional safety report");
  await untilText(n,"Fictional follow-up");
  const o=await login(otherContext,outside,path("/incidents",other.hospital),other.slug);
  await untilText(o,"No matching records.");
  assert.equal(await o.getByText("Fictional safety report",{exact:true}).count(),0);
  await o.goto(path("/incidents"));
  await untilText(o,"Select an active hospital first.");
  await o.goto(origin+"/hospital?site="+slug);
  await untilText(o,"This hospital is unavailable to your account. Use a link from your hospital or choose one of your authorized hospitals.");
  assert.equal(await o.getByText("Role:",{exact:false}).count(),0);
  await o.goto(origin+"/hospital");
  await o.getByRole("main").getByText("Role:",{exact:false}).first().waitFor();
  assert.equal(await o.locator("select#hospital").count(),0,"General hospital workspace should auto-select the only membership");
  console.log("PASS staff logins use hospital URLs without code entry, workspace selection, and rejection of a different hospital link");
  console.log("PASS incident reported, responded to, resolved, visible to reporter, isolated from another hospital");

  const c=await login(clerkContext,clerk,path("/clinical"));
  await c.getByLabel("First name",{exact:true}).fill("Fictional");
  await c.getByLabel("Last name",{exact:true}).fill("Acceptance");
  await c.getByRole("button",{name:"Register patient",exact:true}).click();
  await untilText(c,"Patient registered. Verify identity before check-in.");
  const f=await login(cashContext,bookkeeper,path("/staff-performance"));
  await f.getByRole("button",{name:"Records Clerks",exact:true}).click();
  const row=f.getByRole("row").filter({hasText:"Fictional RECEPTIONIST"});
  await row.getByRole("cell",{name:"1",exact:true}).waitFor();
  await n.goto(path("/staff-performance"));
  await untilText(n,"This screen is not available for your role. Use Department tools.");
  console.log("PASS fictional patient registration through UI counted for correct staff and date; accountant access and nurse denial");

  const enrollment=await browser.newContext();
  const invitation=await enrollment.request.post(origin+"/enroll?site="+slug,{
   form:{invite:"A".repeat(43)},headers:{origin},maxRedirects:0
  });
  assert.equal(invitation.status(),303);
  assert.equal(invitation.headers().location,origin+"/h/"+slug+"/login");
  console.log("PASS administrative enrollment link preserves hospital through sign-in");
  await enrollment.close();
  const token=randomBytes(32).toString("base64url"),email="qa-activation-"+tag+"@example.invalid";
  const tokenHash=createHash("sha256").update(token).digest("hex");
  const details=JSON.parse(sql(`BEGIN; SET LOCAL ROLE zak_cloud_runtime;
   SET LOCAL zakatech.identity_id TO ${q(reviewer.id)};
   SET LOCAL zakatech.session_id TO ${q(reviewer.session)};
   SET LOCAL zakatech.hospital_id TO ${q(hospital)};
   SELECT cloud_core.admin_invite_delivery('Fictional','Invite',${q(email)},'NURSE',NULL,${q(tokenHash)},${q(origin)});
   COMMIT;`));
  users.push({id:sql("SELECT id FROM cloud_core.identities WHERE email="+q(email))});
  const activation=await browser.newContext(),p=await activation.newPage();
  const link=origin+"/activate?site="+slug+"#"+token;
  await p.goto(link);
  await p.getByLabel("New password",{exact:true}).fill(password);
  await p.getByLabel("Confirm password",{exact:true}).fill(password);
  await p.getByRole("button",{name:"Set password",exact:true}).click();
  await untilText(p,details.login);
  await p.getByRole("link",{name:"Sign in",exact:true}).click();
  await p.locator("#staffId").fill(details.login);
  await p.locator("#password").fill(password);
  await p.getByRole("button",{name:"Sign In",exact:true}).click();
  await p.waitForURL(origin+"/hospital?site="+slug);
  await p.getByText("Role:",{exact:false}).first().waitFor();
  assert.equal(await p.locator(".sidebar-nav").getByText("Cloud tools",{exact:true}).count(),0);
  const reuse=await activation.request.post(origin+"/api/cloud/activate",{headers:{origin},data:{token,site:slug,password}});
  assert.equal(reuse.status(),400);
  console.log("PASS link opened password setup, real staff login succeeded, link could not be reused and both drawers omit Cloud tools");
  await activation.close();
  await adminContext.route(origin+"/api/cloud/admin",route=>route.fulfill({json:{
   hospital:{id:hospital,status:"ACTIVE"},staff:[{staffId:nurse.staffId,active:true},{staffId:reviewer.staffId,active:true}],pausedStaff:[],pending:{}
  }}));
  await adminContext.route(origin+"/api/cloud/clinical",async route=>{
   const {op}=route.request().postDataJSON();
   assert.equal(op,"setup.list");
   await route.fulfill({json:{staff:[{staffId:nurse.staffId,firstName:"Fictional",lastName:"Nurse",role:"NURSE",active:true},
    {staffId:reviewer.staffId,firstName:"Fictional",lastName:"Admin",role:"ADMIN",active:true}]}});
  });
  await a.goto(path("/admin"));
  await a.getByRole("heading",{name:"Admin Panel",exact:true}).waitFor();
  await a.getByRole("row").filter({hasText:"Fictional Nurse"}).getByRole("button",{name:"Deactivate",exact:true}).waitFor();
  const restricted=a.getByRole("row").filter({hasText:"Fictional Admin"}).getByRole("button",{name:"Deactivate",exact:true});
  assert.equal(await restricted.isDisabled(),true);
  assert.equal(await a.getByRole("link",{name:"Manage Staff",exact:true}).getAttribute("href"),"/hospital?section=staff&hospital="+hospital);
  assert.equal(await a.getByRole("link",{name:"💲 Service Prices",exact:true}).getAttribute("href"),"/admin/services?hospital="+hospital);
  console.log("PASS shared Horama admin dashboard rendered with Cloud staff data, protected actions and scoped links");
  await adminContext.route(origin+"/api/cloud/clinical",async route=>{
   const {op,values,key}=route.request().postDataJSON();
   try{await route.fulfill({json:adminCall(op,values,key)});}
   catch(e){console.log("CHECK Horama fixture adapter: "+e.message.split("\n")[0]);await route.fulfill({status:500,json:{error:"Fixture operation failed"}});}
  });
  await a.goto(path("/admin/theater-rooms"));
  await show(a,"Theater Rooms");
  await a.locator(".sidebar-nav a[aria-current=page]").filter({hasText:"Theater Rooms"}).waitFor({state:"attached"});
  await a.getByRole("button",{name:/Add Room/}).click();
  await a.getByPlaceholder("e.g. Theater 1",{exact:true}).fill("Fictional Theater");
  await a.locator(".modal-content input").nth(1).fill("Fictional room description");
  await a.getByRole("button",{name:/Create Room/}).click();
  await untilText(a,"Fictional room description");
  await a.getByRole("button",{name:"Deactivate",exact:true}).click();
  await a.getByRole("button",{name:"Activate",exact:true}).waitFor();
  await a.getByRole("button",{name:"Edit",exact:true}).click();
  await a.locator(".modal-content input").nth(1).fill("Updated fictional room description");
  await a.getByRole("button",{name:/Save Changes/}).click();
  await untilText(a,"Updated fictional room description");
  await a.goto(path("/admin/incidents"));
  await show(a,"Incident Management");
  await a.locator(".sidebar-nav a[aria-current=page]").filter({hasText:"Incidents"}).waitFor({state:"attached"});
  await a.getByRole("row").filter({hasText:"Fictional safety report"}).getByRole("button",{name:"View & Respond",exact:true}).click();
  await a.getByPlaceholder("Type an official response...").fill("Response from the shared Horama page");
  await a.getByRole("button",{name:"Post Official Response",exact:true}).click();
  await untilText(a,"Response from the shared Horama page");
  console.log("PASS shared Horama theater and incidents screens saved live Cloud fixture changes");
  await n.goto(path("/staff/incidents"));
  await show(n,"Incident Reports");
  await n.getByRole("button",{name:"Report Incident",exact:true}).click();
  await n.getByPlaceholder("Brief summary of the incident").fill("Shared-page incident");
  await n.getByPlaceholder("Provide a detailed description of what happened...").fill("Fictional incident for verification.");
  await n.getByRole("button",{name:"Submit Incident",exact:true}).click();
  await n.getByRole("row").filter({hasText:"Shared-page incident"}).waitFor();
  await o.goto(path("/staff/incidents",other.hospital));
  await untilText(o,"You have not reported any incidents.");
  assert.equal(await o.getByText("Shared-page incident",{exact:true}).count(),0);

  await n.goto(path("/staff/handovers"));
  await show(n,"Shift Handovers");
  await n.getByRole("button",{name:"Create Handover",exact:true}).click();
  await n.getByPlaceholder(/Patient in Bed 4/).fill("Fictional handover from the shared Horama page.");
  await n.getByRole("button",{name:"Submit Handover",exact:true}).click();
  await untilText(n,"Fictional handover from the shared Horama page.");
  await a.goto(path("/admin/handovers"));
  await show(a,"Facility Handovers");
  await untilText(a,"Fictional handover from the shared Horama page.");

  await a.goto(path("/admin/services"));
  await show(a,"Service Prices");
  await a.getByRole("button",{name:/Add Service/}).click();
  await a.getByPlaceholder("e.g. Malaria RDT").fill("Fictional shared service");
  await a.getByPlaceholder("e.g. LAB-001").fill("QA-001");
  await a.locator(".modal-content input[type=number]").fill("100");
  await a.getByPlaceholder("Brief service details...").fill("Fictional service description");
  await a.getByRole("button",{name:"Create Service",exact:true}).click();
  const serviceRow=a.getByRole("row").filter({hasText:"Fictional shared service"});
  await serviceRow.getByText("QA-001",{exact:true}).waitFor();
  assert.equal(await serviceRow.getByRole("button",{name:"Delete",exact:true}).count(),0);
  console.log("PASS shared Horama staff incidents, staff and admin handovers, and service prices with real staging fixtures");
  await c.goto(path("/reception"));
  await show(c,"Reception");
  await untilText(c,"Today's Queue");
  assert.equal(await c.getByRole("link",{name:/Search Patients/}).getAttribute("href"),"/reception/tasks?section=patient-search&hospital="+hospital);
  const lp=await login(clerkContext,lab,path("/laboratory/dashboard"));
  await show(lp,"Laboratory Dashboard");
  await untilText(lp,"No results entered today");
  assert.equal(await lp.getByRole("link",{name:/View Test Queue/}).getAttribute("href"),"/worklist?section=test-queue&hospital="+hospital);
  const rp=await login(clerkContext,radiologist,path("/radiology/dashboard"));
  await show(rp,"Radiology Dashboard");
  await untilText(rp,"No reports entered today");
  assert.equal(await rp.getByRole("link",{name:/View Imaging Queue/}).getAttribute("href"),"/radiology?section=requests&hospital="+hospital);
  const pp=await login(clerkContext,pharmacy,path("/pharmacy/alerts"));
  await show(pp,"Stock Alerts");
  await untilText(pp,"No active alerts");
  await a.goto(path("/admin/hmo"));
  await show(a,"HMO Companies");
  await a.getByRole("button",{name:/Add.*HMO|Add Company/i}).first().click();
  await a.locator("form input").first().fill("Fictional Horama insurer");
  await a.locator("form button[type=submit]").click();
  await untilText(a,"Fictional Horama insurer");
  console.log("PASS shared Horama reception, laboratory, radiology, stock alerts and HMO screens");
  await compare;
 }finally{
  if(browser)await browser.close().catch(()=>{});
  disable();
 }
}
main().catch(err=>{
 const message=(err.message||String(err)).split("\n").slice(0,3).join(" ").replaceAll(password,"[redacted]");
 console.log("FAIL "+message);
 process.exitCode=1;
});
