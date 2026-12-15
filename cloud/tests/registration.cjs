const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated");
const {createRegistration}=require("../server/registration.cjs");
const {createClinicalReader}=require("../server/clinical-reader.cjs");
const {ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),registration=createRegistration(db,{secret}),reader=createClinicalReader(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600}),sub,jti};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
async function main(){
 const a=actor(81,A),b=actor(82,B),unlinked=actor(83,A),inactive=actor(84,A),wrongRole=actor(85,A);
 const sample={hospitalNumber:"REG-001",firstName:"Fictional",lastName:"Registration"};
 for(const x of [unlinked,inactive,wrongRole])await assert.rejects(()=>registration.register(x,sample),e=>e.status===403);
 await assert.rejects(()=>registration.register({...a,hospitalId:B},sample),e=>e.status===403);
 await assert.rejects(()=>registration.register(a,{...sample,registeredById:"registration-b"}),e=>e.status===400);
 const pa=await registration.register(a,sample),pb=await registration.register(b,sample);
 assert.notEqual(pa.id,pb.id);
 assert.equal((await reader.findByHospitalNumber(a,"REG-001")).id,pa.id);
 assert.equal((await reader.findByHospitalNumber(b,"REG-001")).id,pb.id);
 await assert.rejects(()=>registration.register(a,sample),e=>e.status===409);
 const concurrent=await Promise.allSettled([registration.register(a,{...sample,hospitalNumber:"REG-RACE"}),registration.register(a,{...sample,hospitalNumber:"REG-RACE"})]);
 assert.equal(concurrent.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(concurrent.find(x=>x.status==="rejected").reason.status,409);
 await assert.rejects(()=>direct(a,tx=>tx.$executeRaw`INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName","registeredById","updatedAt") VALUES (${A}::uuid,${randomUUID()},'REG-FORGED','Fictional','Invalid','registration-b',now())`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(a,tx=>tx.$queryRaw`SELECT "passwordHash" FROM cloud_emr.users`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(a,tx=>tx.$queryRaw`SELECT id FROM cloud_emr.audit_logs`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(a,tx=>tx.$executeRaw`DELETE FROM cloud_emr.audit_logs WHERE "entityId"=${pa.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 await assert.rejects(()=>direct(a,async tx=>{await tx.patient.create({data:{id:randomUUID(),hospitalId:A,hospitalNumber:"REG-ROLLBACK",firstName:"Fictional",lastName:"Rollback",registeredById:"registration-a"},select:{id:true}});throw Error("rollback sentinel");}),/rollback sentinel/);
 await assert.rejects(()=>reader.findByHospitalNumber(a,"REG-ROLLBACK"),e=>e.status===404);
 assert.deepEqual(await db.patient.findMany({select:{id:true}}),[]);
 console.log("[cloud-registration] PASS actual Patient write, active linked staff, role mismatch denial, tenant-scoped duplicate race, audit protection and atomic rollback");
}
main().catch(e=>{console.error("[cloud-registration] FAIL:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
