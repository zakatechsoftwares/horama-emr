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
const {createHospitalPortal}=require("../server/hospital-portal.cjs"),{createPortalHttp}=require("../server/portal-http.cjs");
const aurl=new URL(process.env.CLOUD_CI_AUTH_URL||"");if(aurl.hostname!=="127.0.0.1"||aurl.port!=="5432"||aurl.pathname!=="/zakatech_cloud_ci"||aurl.username!=="zak_ci_auth")throw Error("Disposable auth CI only");
const adb=new PrismaClient({datasourceUrl:aurl.toString()}),portal=createHospitalPortal(runtime,adb,{secret:tenantSecret});
const origin="https://staging.example.invalid";
let cookie=null;const http=createPortalHttp({origin,getPortal:()=>portal,readToken:async()=>cookie});
function req(h,body,headers={}){return new Request(origin+"/api/cloud/admin",{headers:{...(h?{"x-hospital-id":h}:{}),...(body?{origin,"content-type":"application/json"}:{}),...headers},...(body?{method:"POST",body:JSON.stringify(body)}:{})});}
function login(h,n){cookie={cloudAccessToken:tenantAuth(h,n).authorization.slice(7),cloudExpiresAt:Math.floor(Date.now()/1000)+240};}
async function main(){
 const a=token(1),all=(await app.overview(a)).hospitals,h=all.find(x=>x.slug==="fictional-hardening-76").id,other=all.find(x=>x.slug==="fictional-platform-71").id;
 assert.equal((await http.hospitals(req())).status,401);
 login(h,167);const list=await (await http.hospitals(req())).json();assert.ok(list.hospitals.some(x=>x.id===h&&x.membershipRole==="HOSPITAL_ADMIN"));assert.ok(!list.hospitals.some(x=>x.slug==="fictional-onboarding-67"));
 const response=await http.overview(req(h));assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"no-store");const data=await response.json();assert.equal(data.hospital.id,h);assert.equal(data.subscription.status,"ACTIVE");assert.equal(data.invoices.length,1);assert.equal(data.unpaidKobo,"0");assert.equal(data.clinicalDataIncluded,false);assert.ok(data.staff.some(x=>x.role==="ADMIN"));assert.ok(!JSON.stringify(data).includes("passwordHash"));
 assert.equal((await http.overview(req("10000000-0000-4000-8000-000000000002"))).status,403);
 assert.equal((await http.action(req(h,{action:"EXPORT"},{origin:"https://evil.example.invalid"}))).status,403);
 assert.equal((await http.overview(req(h,null,{authorization:"Bearer forbidden"}))).status,401);
 const profile={displayName:"Fictional Updated Hospital",address:"Test district",email:"test@example.invalid",phone:"0000000000",tagline:"",primaryColor:"#123456",timezone:"Africa/Lagos",logo:null};
 const update={action:"UPDATE_PROFILE",revision:data.profile?.revision??0,profile};
 // Not "other": subscriptions.cjs makes this administrator an ADMIN of fictional-platform-71 on purpose.
 assert.equal((await http.action(req("10000000-0000-4000-8000-000000000002",update))).status,403);
 assert.equal((await http.action(req(h,{...update,profile:{...profile,logo:"data:image/svg+xml,bad"}}))).status,403);
 assert.equal((await http.action(req(h,{...update,profile:{...profile,logo:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mNg+M8AAAICAQB7CY1KAAAAAElFTkSuQmCC"}}))).status,403);
 const changed=await http.action(req(h,update));assert.equal(changed.status,200);
 assert.equal((await changed.json()).revision,update.revision+1);
 assert.equal((await (await http.overview(req(h))).json()).profile.profile.logo,profile.logo);
 assert.equal((await http.action(req(h,update))).status,409);
 login(h,168);assert.equal((await http.action(req(h,{...update,revision:update.revision+1}))).status,403);login(h,167);
 const ex=await http.action(req(h,{action:"EXPORT"}));assert.equal(ex.status,200);assert.equal((await ex.json()).clinicalRecordsIncluded,false);
 assert.equal((await http.action(req(h,{action:"OFFBOARD_REQUEST",reason:"Synthetic",reference:"SYN-79",confirmation:false}))).status,400);
 const off=await http.action(req(h,{action:"OFFBOARD_REQUEST",reason:"Synthetic portal test",reference:"SYN-79",confirmation:true}));assert.equal(off.status,201);assert.equal((await off.json()).dataDeleted,false);
 assert.equal((await (await http.overview(req(h))).json()).offboarding.status,"REQUESTED");
 login(h,168);assert.equal((await http.overview(req(h))).status,403);assert.equal((await http.action(req(h,{action:"EXPORT"}))).status,403);assert.equal((await (await http.hospitals(req())).json()).hospitals.length,0);
 cookie={cloudAccessToken:jwt.sign({sub:identity(167),jti:"30000000-0000-4000-8000-000000000176"},tenantSecret,{algorithm:"HS256",issuer:TI,audience:TA,expiresIn:240}),cloudExpiresAt:Math.floor(Date.now()/1000)+240};
 assert.equal((await http.hospitals(req())).status,401);
 await assert.rejects(()=>runtime.$queryRaw`SELECT cloud_core.list_authenticated_hospitals(${identity(167)}::uuid,${tsession(167)}::uuid)`,denied);
 console.log("[hospital-portal] PASS authorized directory, admin-only overview, scoped export, origin check and offboarding request");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([adb.$disconnect(),db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
