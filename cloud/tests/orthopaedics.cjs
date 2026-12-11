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
 const staff=actor(81,A),staffB=actor(82,B),nurse=actor(90,A),nurseB=actor(91,B),doc=actor(92,A),docB=actor(93,B),other=actor(94,A);
 async function setup(reg,n,d,svc){const p=await desk.register(reg,{firstName:"Fictional",lastName:"OrthopaedicChart"}),v=await desk.checkIn(reg,{patientId:p.id,registrationServiceId:svc});await clinical.triage(n,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});const enc=(await clinical.start(d,v.id)).encounterId;await clinical.save(d,enc,{history:"Synthetic",plan:"Synthetic"});return {enc,patient:p.id};}
 const a=await setup(staff,nurse,doc,"free-a"),b=await setup(staffB,nurseB,docB,"free-b");
 const f={anatomicalSite:"Synthetic radius",laterality:"LEFT",fractureType:"Synthetic",isOpen:false,isDisplaced:true,mechanism:"Synthetic",managementType:"CONSERVATIVE",treatmentPlan:"Synthetic clinical plan",neurovascularNotes:"Synthetic examination documented"};
 const at=new Date(Date.now()-3600000).toISOString(),req=randomUUID();
 await assert.rejects(()=>ortho.fracture(nurse,a.enc,f,at,req),x=>x.status===403);
 await assert.rejects(()=>ortho.fracture(other,a.enc,f,at,req),x=>x.status===404);
 await assert.rejects(()=>ortho.fracture(docB,a.enc,f,at,req),x=>x.status===404);
 await assert.rejects(()=>ortho.fracture(doc,a.enc,{...f,isOpen:null},at,req),x=>x.status===400);
 await assert.rejects(()=>ortho.fracture(doc,a.enc,{...f,neurovascularNotes:""},at,req),x=>x.status===400);
 await assert.rejects(()=>ortho.fracture(doc,a.enc,f,new Date(Date.now()+3600000).toISOString(),req),x=>x.status===400);
 const race=await Promise.allSettled([ortho.fracture(doc,a.enc,f,at,req),ortho.fracture(doc,a.enc,f,at,req)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(race.find(x=>x.status==="rejected").reason.status,409);
 const fid=race.find(x=>x.status==="fulfilled").value;assert.equal(fid.patientId,a.patient);
 await ortho.fracture(doc,a.enc,{...f,laterality:"RIGHT",isDisplaced:false},at,randomUUID());
 await ortho.fracture(docB,b.enc,{...f,laterality:"RIGHT"},at,randomUUID());
 const m={joint:"Synthetic joint",side:"LEFT",movement:"Flexion",degrees:0,method:"ACTIVE"};
 const data={rangeOfMotion:[m,{...m,method:"PASSIVE",degrees:-10}],gait:"Not assessed in synthetic record",stability:"Synthetic",specialTests:"Not performed",findings:"Synthetic"};
 await assert.rejects(()=>ortho.assess(doc,a.enc,{...data,rangeOfMotion:[m,m]},randomUUID()),x=>x.status===400);
 await assert.rejects(()=>ortho.assess(doc,a.enc,{...data,rangeOfMotion:[{...m,degrees:null}]},randomUUID()),x=>x.status===400);
 const ar=await ortho.assess(doc,a.enc,data,randomUUID());assert.equal(ar.measurementCount,2);
 await assert.rejects(()=>ortho.assess(doc,a.enc,data,randomUUID()),x=>x.status===409);
 let read=await ortho.read(doc,a.enc);assert.equal(read.fractures.length,2);assert.equal(read.assessment.rangeOfMotionData[0].degrees,0);assert.equal(read.assessment.rangeOfMotionData[1].degrees,-10);assert.equal(read.fractures.find(x=>x.cloud_laterality==="LEFT").isOpen,false);
 assert.equal((await ortho.read(docB,b.enc)).fractures.length,1);
 await assert.rejects(()=>ortho.read(docB,a.enc),x=>x.status===404);
 await assert.rejects(()=>ortho.read(other,a.enc),x=>x.status===404);
 await insured.complete(doc,a.enc,"consult-a","Synthetic encounter closure");
 assert.equal((await ortho.read(doc,a.enc)).fractures.length,2);
 await assert.rejects(()=>ortho.fracture(doc,a.enc,f,at,randomUUID()),x=>x.status===404);
 await assert.rejects(()=>direct(doc,tx=>tx.$executeRaw`UPDATE cloud_emr.fracture_records SET "isOpen"=true WHERE id=${fid.id}`),x=>x.code==="P2010"&&String(x.meta?.code)==="42501");
 console.log("[cloud-ortho] PASS assigned encounter, explicit laterality and neurovascular notes, ROM, duplicate protection, locked record and isolation");
}
main().catch(e=>{console.error("[cloud-ortho] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
