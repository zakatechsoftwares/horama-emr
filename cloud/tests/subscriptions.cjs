const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("@prisma/client");
const {createProvisioning,ISSUER,AUDIENCE}=require("../server/provisioning.cjs");
const {ISSUER:TI,AUDIENCE:TA}=require("../server/tenant-context.cjs");
const u=new URL(process.env.CLOUD_CI_PROVISION_URL||""),r=new URL(process.env.CLOUD_CI_RUNTIME_URL||""),c=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[u,r,c].some(x=>x.hostname!=="127.0.0.1"||x.port!=="5432"||x.pathname!=="/zakatech_cloud_ci")||u.username!=="zak_ci_provision"||r.username!=="zak_ci_runtime"||c.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:u.toString()}),runtime=new PrismaClient({datasourceUrl:r.toString()}),control=new PrismaClient({datasourceUrl:c.toString()});
const secret=randomBytes(48).toString("hex"),tenantSecret=randomBytes(48).toString("hex"),app=createProvisioning(db,{secret,tenantSecret});
const op=n=>"60000000-0000-4000-8000-00000000000"+n,sess=n=>"61000000-0000-4000-8000-00000000000"+n;
function token(n,s=n,key=secret,issuer=ISSUER,audience=AUDIENCE){return "Bearer "+jwt.sign({sub:op(n),jti:sess(s)},key,{algorithm:"HS256",issuer,audience,expiresIn:240});}
const denied=e=>e.code==="P2010"&&String(e.meta?.code)==="42501";
const {createTenantContext}=require("../server/tenant-context.cjs"),tenant=createTenantContext(runtime,{secret:tenantSecret});
const identity=n=>"20000000-0000-4000-8000-000000000"+n,tsession=n=>"30000000-0000-4000-8000-000000000"+n;
function tenantAuth(h,n){return {hospitalId:h,authorization:"Bearer "+jwt.sign({sub:identity(n),jti:tsession(n)},tenantSecret,{algorithm:"HS256",issuer:TI,audience:TA,expiresIn:240})};}
async function main(){
 const a=token(1),b=token(2),today=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const d={slug:"fictional-platform-71",name:"Fictional Billing Hospital",contactEmail:"onboard-admin@example.invalid",planCode:"SYNTHETIC_V1",reference:"SYN-71",requestId:randomUUID()},h=(await app.request(a,d)).hospitalId;
 await app.link(a,h,identity(167),{email:d.contactEmail,firstName:"Synthetic",lastName:"Admin",role:"ADMIN",reference:"SYN-71-ID"},randomUUID());
 await app.activate(a,h,"Synthetic readiness review");
 assert.equal((await app.subscription(a,h)).status,"NOT_STARTED");
 await assert.rejects(()=>app.invoice(b,h,today,randomUUID()),e=>e.status===403);
 const req=randomUUID(),race=await Promise.all([app.invoice(a,h,today,req),app.invoice(a,h,today,req)]);
 const i=race[0];assert.equal(i.id,race[1].id);assert.equal(race.filter(x=>x.replayed).length,1);assert.equal(i.amountKobo,"120000");
 assert.equal((await app.subscription(a,h)).unpaidKobo,"120000");
 await assert.rejects(()=>app.invoice(a,h,today,randomUUID()),e=>e.status===409);
 await assert.rejects(()=>app.receipt(a,h,i.id,"119999","SYN-BANK-71","Synthetic",randomUUID()),e=>e.status===400);
 const rr=randomUUID(),receipt=await app.receipt(a,h,i.id,"120000","SYN-BANK-71","Synthetic reconciled bank record",rr);
 assert.equal(receipt.bankVerifiedBySystem,false);assert.equal((await app.receipt(a,h,i.id,"120000","SYN-BANK-71","Synthetic reconciled bank record",rr)).replayed,true);
 await assert.rejects(()=>app.receipt(a,h,i.id,"120000","SYN-BANK-71","Synthetic",randomUUID()),e=>e.status===409);
 const v=await app.subscription(a,h);assert.equal(v.status,"ACTIVE");assert.equal(v.unpaidKobo,"0");assert.equal(v.clinicalAccessChanged,false);
 await assert.rejects(()=>app.invoice(a,h,today,randomUUID()),e=>e.status===409);
 assert.equal(await tenant.run(tenantAuth(h,167),async(tx,scope)=>scope.role),"HOSPITAL_ADMIN");
 console.log("[cloud-subscription] PASS exact price snapshot, receipt idempotency and independent clinical access");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
