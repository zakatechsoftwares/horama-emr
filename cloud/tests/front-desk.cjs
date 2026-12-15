const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
async function main(){
 const a=actor(81,A),b=actor(82,B),wrong=actor(85,A);
 const sample={firstName:"Fictional",lastName:"FrontDesk",dob:"2000-02-29",dobEstimated:false,gender:"FEMALE",phone:"00000000000",email:"fictional@example.invalid",address:"Fictional street",city:"Fictional city",state:"Fictional state",nextOfKinFirstName:"Fictional",nextOfKinLastName:"Relative",nextOfKinPhone:"00000000000",nextOfKinRelationship:"Sibling"};
 await assert.rejects(()=>desk.register(a,{...sample,dob:"2001-02-29"}),e=>e.status===400);
 await assert.rejects(()=>desk.register(a,{...sample,dob:null,dobEstimated:true}),e=>e.status===400);
 await assert.rejects(()=>desk.register(a,{...sample,hospitalNumber:"forged"}),e=>e.status===400);
 await assert.rejects(()=>desk.register(wrong,sample),e=>e.status===403);
 const [pa,pb]=await Promise.all([desk.register(a,sample),desk.register(b,sample)]);
 assert.equal(pa.hospitalNumber,"ZC-00000001");assert.equal(pb.hospitalNumber,pa.hospitalNumber);assert.notEqual(pa.id,pb.id);
 const more=await Promise.all(Array.from({length:6},()=>desk.register(a,sample)));
 assert.equal(new Set(more.map(p=>p.hospitalNumber)).size,6);
 await assert.rejects(()=>desk.checkIn(a,{patientId:pb.id,registrationServiceId:"free-a"}),e=>e.status===404);
 await assert.rejects(()=>desk.checkIn(a,{patientId:pa.id,registrationServiceId:"free-b"}),e=>e.status===400);
 await assert.rejects(()=>desk.checkIn(a,{patientId:pa.id,registrationServiceId:"inactive-a"}),e=>e.status===400);
 await assert.rejects(()=>desk.checkIn(a,{patientId:pa.id,registrationServiceId:"paid-a"}),e=>e.status===409);
 await assert.rejects(()=>desk.checkIn(a,{patientId:pa.id}),e=>e.status===400);
 const va=await desk.checkIn(a,{patientId:pa.id,registrationServiceId:"free-a"});
 const vb=await desk.checkIn(b,{patientId:pb.id,registrationServiceId:"free-b"});
 assert.equal(va.queueNumber,1);assert.equal(vb.queueNumber,1);
 const race=await Promise.allSettled(Array.from({length:2},()=>desk.checkIn(a,{patientId:more[0].id,registrationServiceId:"free-a"})));
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(race.find(x=>x.status==="rejected").reason.status,409);
 const rest=await Promise.all(more.slice(1).map(p=>desk.checkIn(a,{patientId:p.id,registrationServiceId:"free-a"})));
 assert.deepEqual(rest.map(v=>v.queueNumber).sort((a,b)=>a-b),[3,4,5,6,7]);
 await assert.rejects(()=>direct(a,tx=>tx.$executeRaw`INSERT INTO cloud_emr.visits(hospital_id,id,"patientId","checkedInById","queueNumber","visitDate","updatedAt",registration_service_id) VALUES (${A}::uuid,${randomUUID()},${pa.id},'registration-a',99,now() AT TIME ZONE 'UTC',now(),'paid-a')`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(a,tx=>tx.$queryRaw`SELECT dob FROM cloud_emr.patients`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 assert.deepEqual(await db.patient.findMany({select:{id:true}}),[]);
 console.log("[cloud-front-desk] PASS demographics validation, tenant counters, concurrent numbering/check-in, zero-fee validation, fee-bearing denial and no-context isolation");
}
main().catch(e=>{console.error("[cloud-front-desk] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
