const assert=require("node:assert/strict");
const {randomBytes}=require("node:crypto");
const {PrismaClient}=require("@prisma/client");
const jwt=require("jsonwebtoken");
const {createPrototypeApp}=require("../server/prototype-app.cjs");
const {ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_CI_RUNTIME_URL||"");
const control=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[runtime,control].some(u=>u.hostname!=="127.0.0.1"||u.port!=="5432"||u.pathname!=="/zakatech_cloud_ci")||runtime.username!=="zak_ci_runtime"||control.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),operator=new PrismaClient({datasourceUrl:control.toString()});
const secret=randomBytes(48).toString("hex");
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002",IA="20000000-0000-4000-8000-000000000001",IB="20000000-0000-4000-8000-000000000002",IS="20000000-0000-4000-8000-000000000003";
const SA="30000000-0000-4000-8000-000000000001",SB="30000000-0000-4000-8000-000000000002",SS="30000000-0000-4000-8000-000000000003";
function token(sub,jti,overrides={},key=secret){return jwt.sign({sub,jti,...overrides},key,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600});}
let server,base;
async function request(path,status,hospital,t,method="GET",body){
 const r=await fetch(base+path,{method,headers:{...(hospital?{"x-hospital-id":hospital}:{}),...(t?{authorization:"Bearer "+t}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,status,method+" "+path);
 return r.json();
}
async function main(){
 for(const [id,identity] of [[SA,IA],[SB,IB],[SS,IS]])await operator.$executeRaw`INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES (${id}::uuid,${identity}::uuid,now()+interval '1 hour')`;
 await new Promise((resolve,reject)=>{server=createPrototypeApp(db,{secret}).listen(0,"127.0.0.1",resolve);server.on("error",reject)});
 base="http://127.0.0.1:"+server.address().port;
 const a=token(IA,SA,{role:"PLATFORM_ADMIN"}),b=token(IB,SB),staff=token(IS,SS,{role:"HOSPITAL_ADMIN"});
 await request("/context",401,A,null);
 await request("/context",401,A,token(IA,SA,{},randomBytes(48).toString("hex")));
 await request("/context",401,A,token(IA,SB));
 await request("/context",400,"invalid",a);
 await request("/context",403,B,a);
 assert.equal((await request("/context",200,A,a)).role,"HOSPITAL_ADMIN");
 assert.equal((await request("/context",200,A,staff)).role,"STAFF");
 await request("/settings",403,A,staff,"PATCH",{key:"HOSPITAL_PHONE",value:"Synthetic"});
 await request("/settings",403,B,a,"PATCH",{key:"HOSPITAL_PHONE",value:"Synthetic"});
 await request("/settings",200,A,a,"PATCH",{key:"HOSPITAL_PHONE",value:"Synthetic A"});
 const results=await Promise.all(Array.from({length:20},(_,i)=>request("/context",200,i%2?A:B,i%2?a:b)));
 for(let i=0;i<results.length;i++){assert.equal(results[i].hospitalId,i%2?A:B);assert.equal(results[i].settings.some(x=>x.setting_value==="Synthetic A"),!!(i%2));}
 assert.equal((await db.$queryRaw`SELECT id FROM cloud_core.hospitals`).length,0);
 console.log("[cloud-auth] PASS signed session, tenant membership, database-derived roles, concurrent pool requests and no residual context");
 await operator.$executeRaw`UPDATE cloud_core.hospitals SET status='SUSPENDED' WHERE id=${A}::uuid`;
 await request("/context",200,A,a);
 await request("/settings",403,A,a,"PATCH",{key:"HOSPITAL_NAME",value:"Synthetic"});
 await operator.$executeRaw`UPDATE cloud_core.hospitals SET status='ACTIVE' WHERE id=${A}::uuid`;
 await operator.$executeRaw`UPDATE cloud_core.memberships SET active=false WHERE hospital_id=${A}::uuid AND identity_id=${IS}::uuid`;
 await request("/context",403,A,staff);
 await operator.$executeRaw`UPDATE cloud_core.identities SET active=false WHERE id=${IB}::uuid`;
 await request("/context",401,B,b);
 await operator.$executeRaw`UPDATE cloud_core.sessions SET revoked_at=now() WHERE id=${SA}::uuid`;
 await request("/context",401,A,a);
 console.log("[cloud-auth] PASS suspension settings policy, membership/identity deactivation and session revocation");
}
main().catch(e=>{console.error("[cloud-auth] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{if(server)await new Promise(r=>server.close(r));await Promise.all([db.$disconnect(),operator.$disconnect()]);});
