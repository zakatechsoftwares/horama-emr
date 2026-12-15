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
const {createHospitalExport}=require("../server/hospital-export.cjs"),exportsApi=createHospitalExport(runtime,{secret:tenantSecret});
const {createPlatformDashboard}=require("../server/platform-dashboard.cjs");
let listener;
async function main(){
 const a=token(1),b=token(2),v=await app.overview(a,null,1);
 assert.equal(v.hospitals.length,1);assert.ok(v.nextCursor);assert.equal(v.includesClinicalData,false);
 await assert.rejects(()=>app.overview(b),e=>e.status===403);
 await assert.rejects(()=>app.metrics(b),e=>e.status===403);
 const all=await app.overview(a),h=all.hospitals.find(x=>x.slug==="fictional-platform-71").id,other=all.hospitals.find(x=>x.slug==="fictional-platform-68").id;
 assert.equal(all.total,3);
 const m=await app.metrics(a);assert.equal(m.invoicedKobo,"120000");assert.equal(m.attestedReceiptsKobo,"120000");assert.equal(m.unpaidKobo,"0");assert.equal(m.activeMonthlyContractKobo,"120000");assert.equal(m.monthlyReceipts.length,12);
 const auth=tenantAuth(h,167),req=randomUUID(),d=await exportsApi.export(auth,req);assert.equal(d.hospital.id,h);assert.equal(d.invoices.length,1);assert.equal(d.receipts.length,1);assert.equal(d.clinicalRecordsIncluded,false);assert.equal(d.completeHospitalExport,false);
 assert.equal((await exportsApi.export(tenantAuth(other,167),randomUUID())).invoices.length,0);
 await assert.rejects(()=>exportsApi.export(tenantAuth(h,168),randomUUID()),e=>e.status===403);
 await assert.rejects(()=>exportsApi.export(auth,req),e=>e.status===409);
 assert.equal((await exportsApi.status(auth)).status,"NOT_REQUESTED");
 const off=await exportsApi.request(auth,"Synthetic offboarding review","SYN-AUTHORITY",randomUUID());assert.equal(off.dataDeleted,false);
 await assert.rejects(()=>exportsApi.request(auth,"Synthetic duplicate","SYN-AUTHORITY",randomUUID()),e=>e.status===409);
 await assert.rejects(()=>app.acknowledgeOffboarding(b,h,"SYN","Synthetic"),e=>e.status===404);
 await app.acknowledgeOffboarding(a,h,"SYN-REVIEW","Synthetic retention and continuity review pending");
 assert.equal((await exportsApi.status(auth)).status,"ACKNOWLEDGED_PENDING_EXPORT_AND_RETENTION_REVIEW");
 assert.equal(await tenant.run(auth,async(tx,scope)=>scope.status),"ACTIVE");
 await assert.rejects(()=>control.$queryRaw`SELECT * FROM cloud_core.hospitals`,denied);
 await assert.rejects(()=>db.$queryRaw`SELECT * FROM cloud_core.hospital_offboarding_requests`,denied);
 await new Promise((resolve,reject)=>{listener=createPlatformDashboard(db,{secret,tenantSecret}).listen(0,"127.0.0.1",resolve);listener.on("error",reject);});
 const url="http://127.0.0.1:"+listener.address().port;
 const html=await fetch(url+"/");assert.equal(html.status,200);assert.ok((await html.text()).includes("Zakatech EMR Cloud"));assert.equal(html.headers.get("cache-control"),"no-store");
 assert.equal((await fetch(url+"/api/hospitals")).status,401);
 assert.equal((await fetch(url+"/api/metrics",{headers:{authorization:b}})).status,403);
 const response=await fetch(url+"/api/metrics",{headers:{authorization:a}});assert.equal(response.status,200);assert.equal((await response.json()).attestedReceiptsKobo,"120000");
 console.log("[cloud-platform-overview] PASS scoped overview, exact metrics, admin export, offboarding review, retired control role");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(listener)await new Promise(r=>listener.close(r));await Promise.all([db.$disconnect(),runtime.$disconnect(),control.$disconnect()]);});
