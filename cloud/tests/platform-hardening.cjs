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
 const a=token(1),h=(await app.overview(a)).hospitals.find(x=>x.slug==="fictional-platform-68").id;
 // Exact session-dependent core RLS, even for trusted-runtime transactions that set a membership context.
 async function scope(session,cb){return runtime.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.identity_id',${identity(167)},true),set_config('zakatech.hospital_id',${h},true),set_config('zakatech.session_id',${session},true)`;return cb(tx);});}
 for(const s of ["","30000000-0000-4000-8000-000000000176",randomUUID()]){
  const v=await scope(s,async tx=>({members:await tx.$queryRaw`SELECT hospital_id FROM cloud_core.memberships`,hospitals:await tx.$queryRaw`SELECT id FROM cloud_core.hospitals`,profiles:await tx.$queryRaw`SELECT revision FROM cloud_core.hospital_profiles`,subscriptions:await tx.$queryRaw`SELECT hospital_id FROM cloud_core.subscriptions`}));
  for(const value of Object.values(v))assert.equal(value.length,0);
  await assert.rejects(()=>scope(s,tx=>tx.$executeRaw`INSERT INTO cloud_core.hospital_settings(hospital_id,setting_key,setting_value) VALUES(${h}::uuid,'HOSPITAL_NAME','Forbidden')`),denied);
 }
 assert.equal((await scope(tsession(167),tx=>tx.$queryRaw`SELECT revision FROM cloud_core.hospital_profiles`))[0].revision,2);
 await scope(tsession(167),tx=>tx.$executeRaw`INSERT INTO cloud_core.hospital_settings(hospital_id,setting_key,setting_value) VALUES(${h}::uuid,'HOSPITAL_NAME','Synthetic hardening test') ON CONFLICT(hospital_id,setting_key) DO UPDATE SET setting_value=excluded.setting_value`);
 // Renew the previously paid synthetic period; retain old plan price even after V2 exists.
 const old=await app.subscription(a,h);assert.equal(old.status,"GRACE");
 const start=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const i=await app.invoice(a,h,start,randomUUID());assert.equal(i.amountKobo,"120000");assert.equal(i.periodStart,old.periodEnd);
 await app.receipt(a,h,i.id,"120000","SYN-RENEWAL-76","Synthetic reconciliation",randomUUID());
 const renewed=await app.subscription(a,h);assert.equal(renewed.status,"ACTIVE");assert.equal(renewed.planCode,"SYNTHETIC_V1");assert.equal(renewed.periodStart,old.periodEnd);assert.equal(renewed.unpaidKobo,"0");
 // Create a new pending hospital, link and activate, then replay its initial request.
 const d={slug:"fictional-hardening-76",name:"Fictional Hardening Hospital",contactEmail:"onboard-admin@example.invalid",planCode:"SYNTHETIC_V1",reference:"SYN-76",requestId:randomUUID()},p=(await app.request(a,d)).hospitalId;
 await app.link(a,p,identity(167),{email:d.contactEmail,firstName:"Synthetic",lastName:"Admin",role:"ADMIN",reference:"SYN-76-ID"},randomUUID());
 await app.activate(a,p,"Synthetic readiness review");
 const replay=await app.request(a,d);assert.equal(replay.replayed,true);assert.equal(replay.administratorCreated,true);assert.equal(replay.subscriptionCreated,false);
 const inv=await app.invoice(a,p,start,randomUUID());await app.receipt(a,p,inv.id,"120000","SYN-BANK-76","Synthetic reconciliation",randomUUID());
 assert.equal((await app.request(a,d)).subscriptionCreated,true);
 await assert.rejects(()=>control.$queryRaw`SELECT * FROM cloud_core.identities`,denied);
 console.log("[cloud-hardening] PASS live-session core RLS, contiguous renewal, replay and retired role");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
