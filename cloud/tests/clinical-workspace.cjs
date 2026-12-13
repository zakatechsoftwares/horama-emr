const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createClinicalWorkflow}=require("../server/clinical-workflow.cjs"),clinical=createClinicalWorkflow(db,{secret});
const {createHmoConsultation}=require("../server/hmo-consultation.cjs"),insured=createHmoConsultation(db,{secret});
const {createOrthopaedics}=require("../server/orthopaedics.cjs"),ortho=createOrthopaedics(db,{secret});
const {createClinicalWorkspace}=require("../server/clinical-workspace.cjs"),{createPortalHttp}=require("../server/portal-http.cjs");
const svc=createClinicalWorkspace(db,{secret}),origin="https://staging.example.invalid";
let cookie;const http=createPortalHttp({origin,readToken:async()=>cookie,getClinical:()=>svc});
function use(a){cookie={cloudAccessToken:a.authorization.slice(7),cloudExpiresAt:Math.floor(Date.now()/1000)+600};}
function req(h,body,query="",other={}){return new Request(origin+"/api/cloud/clinical"+query,{headers:{"x-hospital-id":h,...(body?{origin,"content-type":"application/json"}:{}),...other},...(body?{method:"POST",body:JSON.stringify(body)}:{})});}
async function main(){
 const staff=actor(81,A),nurse=actor(90,A),doc=actor(92,A),other=actor(94,A),foreign=actor(91,B),cash=actor(86,A);
 use(staff);const request={action:"REGISTER",key:randomUUID(),confirmed:false,data:{firstName:"Fictional",lastName:"ClinicalWorkspace"}};
 const r=await http.clinicalAction(req(A,request));assert.equal(r.status,201);const p=await r.json();
 const replay=await http.clinicalAction(req(A,request));assert.equal(replay.status,200);assert.equal((await replay.json()).id,p.id);
 assert.equal((await http.clinicalAction(req(A,{...request,data:{...request.data,lastName:"Changed"}}))).status,409);
 const review=await http.clinicalAction(req(A,{...request,key:randomUUID()}));assert.equal((await review.json()).possible[0].id,p.id);
 const lookup={action:"MATCH",first:"fictional",last:"ClinicalWorkspace"};
 assert.equal((await (await http.clinicalAction(req(A,lookup))).json())[0].id,p.id);
 use(nurse);assert.equal((await http.clinicalAction(req(A,lookup))).status,403);use(staff);
 assert.equal((await (await http.clinicalRead(req(A,null,"?number="+p.hospitalNumber))).json()).patients[0].id,p.id);
 const c=await http.clinicalAction(req(A,{action:"CHECK_IN",data:{patientId:p.id,registrationServiceId:"free-a"}}));assert.equal(c.status,201);const v=await c.json();
 use(foreign);assert.ok(!(await (await http.clinicalRead(req(B))).json()).worklist.some(x=>x.visitId===v.id));
 use(nurse);assert.ok((await (await http.clinicalRead(req(A))).json()).worklist.some(x=>x.visitId===v.id));
 const payload={action:"TRIAGE",id:v.id,data:{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98}};
 assert.equal((await http.clinicalAction(req(A,payload,"",{origin:"https://evil.example.invalid"}))).status,403);
 assert.equal((await http.clinicalAction(req(A,payload))).status,200);
 assert.equal((await http.clinicalAction(req(A,payload))).status,409);
 use(doc);assert.ok((await (await http.clinicalRead(req(A))).json()).worklist.some(x=>x.visitId===v.id));
 const e=await http.clinicalAction(req(A,{action:"START",id:v.id}));assert.equal(e.status,201);const enc=(await e.json()).encounterId;
 assert.equal((await http.clinicalAction(req(A,{action:"SAVE_DRAFT",id:enc,data:{history:"Synthetic",plan:"Synthetic"}}))).status,200);
 assert.equal((await (await http.clinicalRead(req(A,null,"?encounter="+enc))).json()).history,"Synthetic");
 use(other);assert.equal((await http.clinicalRead(req(A,null,"?encounter="+enc))).status,404);
 use(cash);assert.equal((await http.clinicalRead(req(A))).status,403);
 use(doc);assert.equal((await http.clinicalAction(req(A,{action:"COMPLETE",id:enc}))).status,400);
 const panel=require('../server/departments.cjs').departments(db,{secret});
 const runPanel=(a,staffRole,op,values=[])=>panel(a,{staffRole,status:'ACTIVE'},op,values,randomUUID());
 const mine=(await runPanel(doc,'DOCTOR','worklist')).find(row=>row.encounterId===enc);
 assert.equal(mine?.patientId,p.id);assert.equal(mine.lastName,'ClinicalWorkspace');assert.equal(mine.hospitalNumber,p.hospitalNumber);
 assert.ok(!(await runPanel(other,'DOCTOR','worklist')).some(row=>row.encounterId===enc));
 assert.ok(!(await runPanel(foreign,'DOCTOR','worklist').catch(()=>[])).some(row=>row.encounterId===enc));
 await assert.rejects(()=>runPanel(nurse,'NURSE','worklist'),e=>e.status===403);
 assert.ok(Array.isArray(await runPanel(nurse,'NURSE','queue.ward')));
 assert.ok(Array.isArray(await runPanel(cash,'CASHIER','queue.cash')));
 await assert.rejects(()=>runPanel(doc,'DOCTOR','queue.lab'),e=>e.status===403);
 await assert.rejects(()=>runPanel(nurse,'NURSE','queue.cash'),e=>e.status===403);
 const imaging=await runPanel(doc,'DOCTOR','imaging.request',[enc,'Fictional study','Synthetic reason']);
 assert.equal(imaging.sentExternally,false);
 assert.ok(!(await runPanel(other,'DOCTOR','imaging.list')).some(row=>row.id===imaging.requestId));
 assert.ok((await runPanel(doc,'DOCTOR','imaging.list')).some(row=>row.id===imaging.requestId));
 await assert.rejects(()=>runPanel(nurse,'NURSE','imaging.list'),e=>e.status===403);
 const report=[imaging.requestId,'DEMO-TEST','Synthetic reviewed report',enc];
 assert.equal((await runPanel(doc,'DOCTOR','imaging.report',report)).reviewed,true);
 await assert.rejects(()=>runPanel(doc,'DOCTOR','imaging.report',report));
 assert.ok(Array.isArray(await runPanel(cash,'CASHIER','receipts')));
 assert.ok(Array.isArray(await runPanel(doc,'DOCTOR','followups')));
 assert.ok(Array.isArray(await runPanel(doc,'DOCTOR','history',[p.id])));
 console.log("[clinical-workspace] PASS scoped HTTP registration, check-in, triage, consultation draft and role boundaries");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
