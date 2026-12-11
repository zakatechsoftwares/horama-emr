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
async function main(){
 const staff=actor(81,A),nurse=actor(90,A),doc=actor(92,A),other=actor(94,A),therapist=actor(97,A),foreign=actor(98,B);
 const p=await desk.register(staff,{firstName:"Fictional",lastName:"Rehabilitation"});
 async function visit(){const v=await desk.checkIn(staff,{patientId:p.id,registrationServiceId:"free-a"});await clinical.triage(nurse,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});const e=(await clinical.start(doc,v.id)).encounterId;await clinical.save(doc,e,{history:"Synthetic",plan:"Synthetic"});return e;}
 const e=await visit(),f=await ortho.fracture(doc,e,{anatomicalSite:"Synthetic",laterality:"LEFT",fractureType:"Synthetic",isOpen:false,isDisplaced:false,mechanism:"Synthetic",managementType:"CONSERVATIVE",treatmentPlan:"Synthetic",neurovascularNotes:"Synthetic"},new Date(Date.now()-3600000).toISOString(),randomUUID());
 await insured.complete(doc,e,"consult-a","Synthetic");
 const next=await visit(),data={healingStatus:"ONGOING",findings:"Synthetic follow-up",neurovascularNotes:"Synthetic",plan:"Synthetic"};
 await assert.rejects(()=>ortho.followup(other,f.id,next,data,randomUUID()),x=>x.status===404);
 await ortho.followup(doc,f.id,next,data,randomUUID());await assert.rejects(()=>ortho.followup(doc,f.id,next,data,randomUUID()),x=>x.status===409);
 assert.equal((await ortho.followups(doc,f.id)).length,1);assert.equal((await ortho.read(doc,e)).fractures[0].healingStatus,null);
 const date=new Date(Date.now()+5*86400000).toISOString().slice(0,10),ref={goals:"Synthetic rehabilitation goals",precautions:"Synthetic precautions"};
 await assert.rejects(()=>ortho.refer(doc,next,"physio-b",ref,date,randomUUID()),x=>x.status===404);
 const r=await ortho.refer(doc,next,"physio-a",ref,date,randomUUID());await insured.complete(doc,next,"consult-a","Synthetic");
 const d={exercises:"Synthetic session",progress:"Synthetic notes",painScore:0},at=new Date().toISOString(),req=randomUUID();
 await assert.rejects(()=>ortho.session(foreign,r.id,d,at,req),x=>x.status===404);
 await assert.rejects(()=>ortho.session(doc,r.id,d,at,req),x=>x.status===403);
 await ortho.session(therapist,r.id,d,at,req);
 await assert.rejects(()=>ortho.session(therapist,r.id,d,at,req),x=>x.status===409);
 await ortho.session(therapist,r.id,{...d,painScore:null},new Date().toISOString(),randomUUID());
 const v=await ortho.physio(doc,r.id);assert.equal(v.sessions.length,2);assert.ok(v.sessions.some(x=>x.painScore===0));assert.ok(v.sessions.some(x=>x.painScore===null));
 await assert.rejects(()=>ortho.physio(other,r.id),x=>x.status===404);await assert.rejects(()=>ortho.physio(foreign,r.id),x=>x.status===404);
 console.log("[cloud-rehab] PASS follow-up history and assigned rehabilitation sessions");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
