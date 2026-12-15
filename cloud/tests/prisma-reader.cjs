const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated");
const {PrismaClient:CoreClient}=require("@prisma/client");
const {createClinicalReader}=require("../server/clinical-reader.cjs");
const {ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||""),control=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[runtime,control].some(u=>u.hostname!=="127.0.0.1"||u.port!=="5432"||u.pathname!=="/zakatech_cloud_ci")||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr"||control.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),op=new CoreClient({datasourceUrl:control.toString()});
const secret=randomBytes(48).toString("hex"),reader=createClinicalReader(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
async function actor(hospital,role){
 const id=randomUUID(),sid=randomUUID();
 await op.$executeRaw`INSERT INTO cloud_core.identities(id,email) VALUES (${id}::uuid,${id+"@example.invalid"})`;
 await op.$executeRaw`INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES (${hospital}::uuid,${id}::uuid,${role})`;
 await op.$executeRaw`INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES (${sid}::uuid,${id}::uuid,now()+interval '1 hour')`;
 return {id,sid,auth:{hospitalId:hospital,authorization:"Bearer "+jwt.sign({sub:id,jti:sid},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})}};
}
async function main(){
 const a=await actor(A,"CLINICIAN"),b=await actor(B,"CLINICIAN"),staff=await actor(A,"STAFF");
 assert.deepEqual((await reader.listPatients(a.auth)).map(x=>x.id),["candidate-a"]);
 assert.deepEqual((await reader.listPatients(b.auth)).map(x=>x.id),["candidate-b"]);
 assert.equal((await reader.findByHospitalNumber(a.auth,"CAND-001")).id,"candidate-a");
 assert.equal((await reader.findByHospitalNumber(b.auth,"CAND-001")).id,"candidate-b");
 assert.deepEqual(Object.keys(await reader.getPatient(a.auth,"candidate-a")).sort(),["firstName","hospitalNumber","id","lastName"]);
 await assert.rejects(()=>reader.getPatient(a.auth,"candidate-b"),e=>e.status===404);
 await assert.rejects(()=>reader.listPatients({...a.auth,hospitalId:B}),e=>e.status===403);
 await assert.rejects(()=>reader.listPatients({hospitalId:A,authorization:"Bearer invalid"}),e=>e.status===401);
 assert.equal((await reader.listEncounters(a.auth,"candidate-a"))[0].id,"candidate-enc-a");
 await assert.rejects(()=>reader.listEncounters(staff.auth,"candidate-a"),e=>e.status===403);
 await assert.rejects(()=>reader.listVisits(a.auth,"candidate-b"),e=>e.status===404);
 const result=await Promise.all(Array.from({length:24},(_,i)=>reader.listPatients(i%2?a.auth:b.auth)));
 result.forEach((rows,i)=>assert.deepEqual(rows.map(x=>x.id),[i%2?"candidate-a":"candidate-b"]));
 assert.deepEqual(await db.patient.findMany({select:{id:true}}),[]);
 await assert.rejects(()=>db.patient.deleteMany({where:{id:"candidate-a"}}));
 await op.$executeRaw`UPDATE cloud_core.sessions SET revoked_at=now() WHERE id=${a.sid}::uuid`;
 await assert.rejects(()=>reader.listPatients(a.auth),e=>e.status===401);
 console.log("[cloud-prisma] PASS actual schema projected Prisma queries, tenant compound lookup, role denial, concurrent pool isolation, no-context denial and revocation");
}
main().catch(e=>{console.error("[cloud-prisma] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{await Promise.all([db.$disconnect(),op.$disconnect()]);});
