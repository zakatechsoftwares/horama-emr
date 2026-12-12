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
const {PrismaClient:ClinicalPrisma}=require("../prisma/generated"),{createClinicalWorkspace}=require("../server/clinical-workspace.cjs");
const clinicalUrl=new URL(r.toString());clinicalUrl.searchParams.set("schema","cloud_emr");
const clinicalDb=new ClinicalPrisma({datasourceUrl:clinicalUrl.href}),workspace=createClinicalWorkspace(clinicalDb,{secret:tenantSecret});
async function main(){
 const a=token(1),b=token(2),d={slug:"fictional-bootstrap-81",name:"Fictional Bootstrap Hospital",contactEmail:"onboard-admin@example.invalid",planCode:"SYNTHETIC_V1",reference:"SYN-81",requestId:randomUUID()},h=(await app.request(a,d)).hospitalId;
 await app.link(a,h,identity(167),{email:d.contactEmail,firstName:"Synthetic",lastName:"Admin",role:"ADMIN",reference:"SYN-81-ID"},randomUUID());
 await assert.rejects(()=>app.activate(a,h,"Synthetic"),e=>e.status===409);
 const profile={displayName:d.name,address:"Synthetic",email:d.contactEmail,phone:"Synthetic",tagline:"Synthetic",primaryColor:"#123456",timezone:"Africa/Lagos"};
 await app.profile(a,h,0,profile);const request=randomUUID();
 await assert.rejects(()=>app.initialSetup(b,h,1,"Synthetic free registration","SYN-81",request),e=>e.status===404);
 await assert.rejects(()=>app.initialSetup(a,h,2,"Synthetic free registration","SYN-81",request),e=>e.status===409);
 const race=await Promise.all([app.initialSetup(a,h,1,"Synthetic free registration","SYN-81",request),app.initialSetup(a,h,1,"Synthetic free registration","SYN-81",request)]);
 assert.equal(race[0].registrationServiceId,race[1].registrationServiceId);assert.equal(race.filter(x=>x.replayed).length,1);
 await assert.rejects(()=>app.initialSetup(a,h,1,"Different service","SYN-81",request),e=>e.status===409);
 await assert.rejects(()=>workspace.read(tenantAuth(h,167)),e=>e.status===403);
 const activation=await app.activate(a,h,"Synthetic reviewed readiness");assert.equal(activation.pilotApproved,false);
 const auth=tenantAuth(h,167),v=await workspace.read(auth);assert.equal(v.freeRegistrationServices.length,1);assert.equal(v.freeRegistrationServices[0].id,race[0].registrationServiceId);
 const p=await workspace.register(auth,{firstName:"Fictional",lastName:"Bootstrap"});assert.equal(p.hospitalNumber,"ZC-00000001");
 const visit=await workspace.checkIn(auth,{patientId:p.id,registrationServiceId:race[0].registrationServiceId});assert.equal(visit.queueNumber,1);
 assert.equal((await workspace.read(auth)).worklist.length,1);
 assert.equal((await app.subscription(a,h)).status,"NOT_STARTED");
 console.log("[cloud-bootstrap] PASS reviewed profile, idempotent service bootstrap, activation gate and isolated initial registration");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([clinicalDb.$disconnect(),db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
