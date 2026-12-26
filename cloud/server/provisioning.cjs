// Separate platform operator service; never mount on the tenant API.
const jwt=require("jsonwebtoken");
const {randomBytes,createHash}=require("node:crypto");
const {CloudError}=require("./tenant-context.cjs");
const ISSUER="zakatech-cloud-platform",AUDIENCE="zakatech-cloud-provisioning";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createProvisioning(db,{secret,tenantSecret}){
 if(typeof secret!=="string"||Buffer.byteLength(secret)<32||secret===tenantSecret||typeof tenantSecret!=="string"||Buffer.byteLength(tenantSecret)<32)throw Error("Distinct strong operator and tenant signing secrets required");
 function authenticate(header){
  if(typeof header!=="string"||!header.startsWith("Bearer ")||header.length>8192)throw new CloudError(401,"Operator authentication required");
  try{const p=jwt.verify(header.slice(7),secret,{algorithms:["HS256"],issuer:ISSUER,audience:AUDIENCE,maxAge:"5m",clockTolerance:0});
   if(typeof p!=="object"||!UUID.test(p.sub||"")||!UUID.test(p.jti||"")||!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.iat>Math.floor(Date.now()/1000)||p.exp<=p.iat||p.exp-p.iat>300)throw Error("invalid claims");
   return p;
  }catch{throw new CloudError(401,"Invalid or expired operator token");}
 }
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid provisioning field");return v;}
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Valid identifier required");return v;}
 async function run(fn){try{const rows=await fn();return rows[0].result;}catch(e){if(e instanceof CloudError)throw e;const code=String(e.meta?.code||"");const status=({"28000":401,"42501":403,"22023":400,"23505":409,"P0002":404})[code];if(status)throw new CloudError(status,"Provisioning request rejected");throw new CloudError(500,"Provisioning failed");}}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Object required");const s=JSON.stringify(v);if(s.length>12000)throw new CloudError(400,"Request too large");return s;}
 function rev(v){if(!Number.isInteger(v)||v<0||v>999999)throw new CloudError(400,"Valid revision required");return v;}
 function kobo(v){if(typeof v!=="string"||!/^\d{1,12}$/.test(v))throw new CloudError(400,"Exact integer kobo required");return v;}
 function date(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw new CloudError(400,"Valid calendar date required");return v;}
 return Object.freeze({
  claimHospital(header,slug,reason){const p=authenticate(header);
   if(typeof slug!=="string"||!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug))throw new CloudError(400,"Valid hospital code required");
   return run(()=>db.$queryRaw`SELECT cloud_core.horama_claim_hospital(${p.sub}::uuid,${p.jti}::uuid,${slug},${field(reason,150)}) AS result`);},
  changeOwner(header,slug,email,reason){const p=authenticate(header);
   if(typeof slug!=="string"||!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug))throw new CloudError(400,"Valid hospital code required");
   return run(()=>db.$queryRaw`SELECT cloud_core.horama_change_owner(${p.sub}::uuid,${p.jti}::uuid,${slug},${field(email,200).trim().toLowerCase()},${field(reason,150)}) AS result`);},
  async management(header,after=null,limit=50){
   const p=authenticate(header);
   if(!Number.isInteger(limit)||limit<1||limit>50)throw new CloudError(400,"Invalid page size");
   // Old staging schemas can continue serving the existing dashboard while the explicit migration is reviewed.
   const [ready]=await db.$queryRaw`SELECT to_regprocedure('cloud_core.horama_operator_management(uuid,uuid,text,integer)') IS NOT NULL AS ready`;
   if(!ready?.ready)return null;
   return run(()=>db.$queryRaw`SELECT cloud_core.horama_operator_management(${p.sub}::uuid,${p.jti}::uuid,${after===null?null:field(after,63)}::text,${limit}::int) AS result`);
  },
  async reminderOverview(header,after=null,limit=50){
   const p=authenticate(header);
   if(!Number.isInteger(limit)||limit<1||limit>50)throw new CloudError(400,"Invalid page size");
   const [ready]=await db.$queryRaw`SELECT to_regprocedure('cloud_core.horama_reminder_overview(uuid,uuid,text,integer)') IS NOT NULL AS ready`;
   if(!ready?.ready)return null;
   return run(()=>db.$queryRaw`SELECT cloud_core.horama_reminder_overview(${p.sub}::uuid,${p.jti}::uuid,${after===null?null:field(after,63)}::text,${limit}::int) AS result`);
  },
  reminderPreference(header,h,email,enabled){
   const p=authenticate(header);
   if(typeof enabled!=="boolean")throw new CloudError(400,"Valid reminder setting required");
   return run(()=>db.$queryRaw`SELECT cloud_core.horama_reminder_preference(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${field(email,254)},${enabled}::boolean) AS result`);
  },
  manageFacility(header,h,req,revision,operation,days,reason){
   const p=authenticate(header);
   if(!["SUSPEND","REINSTATE","EXTEND"].includes(operation)||
      (operation==="EXTEND"?(!Number.isInteger(days)||days<1||days>30):days!==null)||
      typeof reason!=="string"||reason.trim().length<3)throw new CloudError(400,"Invalid management action");
   return run(()=>db.$queryRaw`SELECT cloud_core.horama_manage_facility(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(req)}::uuid,${revision===null?null:uuid(revision)}::uuid,${operation},${days}::int,${field(reason,250)}) AS result`);
  },
  initialSetup(header,h,revision,name,reference,req){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.configure_initial_hospital(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${rev(revision)}::int,${field(name,200)},${field(reference,250)},${uuid(req)}::uuid) AS result`);},
  sandboxPrepare(header,h,i){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.prepare_monnify_sandbox(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid) AS result`);},
  sandboxConfirm(header,h,i,r,t,u){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.confirm_monnify_sandbox(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid,${field(r,100)},${field(t,250)},${field(u,2048)}) AS result`);},
  sandboxRead(header,h,i){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.read_monnify_sandbox(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid) AS result`);},
  sandboxVerified(header,h,i,r,t,a){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.record_monnify_sandbox_verified(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid,${field(r,100)},${field(t,250)},${kobo(a)}::bigint) AS result`);},
  invite(header,h,i,issuer,reference){const p=authenticate(header),token=randomBytes(32).toString("base64url"),hash=createHash("sha256").update(token).digest("hex");
   return run(async()=>{const rows=await db.$queryRaw`SELECT cloud_core.issue_staff_invitation(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid,${field(issuer,250)},${hash},${field(reference,250)}) AS result`;return [{result:{...rows[0].result,invitationToken:token}}];});},
  queue(header){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.ops_queue(${p.sub}::uuid,${p.jti}::uuid) AS result`);},
  async decide(header,id,yes,note){
    const p=authenticate(header),code=randomBytes(32).toString('base64url'),digest=createHash('sha256').update(code).digest('hex');
    const r=await run(()=>db.$queryRaw`SELECT cloud_core.review_facility(${p.sub}::uuid,${p.jti}::uuid,${uuid(id)}::uuid,${yes}::boolean,${field(note,150)},${digest}) AS result`);
    return yes?{...r,code}:r;
  },
  overview(header,after=null,limit=50){const p=authenticate(header);if(!Number.isInteger(limit)||limit<1||limit>50)throw new CloudError(400,"Invalid page size");return run(()=>db.$queryRaw`SELECT cloud_core.platform_hospital_overview(${p.sub}::uuid,${p.jti}::uuid,${after===null?null:field(after,63)}::text,${limit}::int) AS result`);},
  metrics(header){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.platform_subscription_metrics(${p.sub}::uuid,${p.jti}::uuid) AS result`);},
  acknowledgeOffboarding(header,h,r,n){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.acknowledge_hospital_offboarding(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${field(r,250)},${field(n,2000)}) AS result`);},
  invoice(header,h,start,req){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.issue_subscription_invoice(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${date(start)}::date,${uuid(req)}::uuid) AS result`);},
  receipt(header,h,i,amount,bank,review,req){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.attest_subscription_receipt(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid,${kobo(amount)}::bigint,${field(bank,250)},${field(review,250)},${uuid(req)}::uuid) AS result`);},
  subscription(header,h){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.read_subscription_status(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid) AS result`);},
  link(header,h,i,d,r){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.link_onboarded_staff(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid,${json(d)}::jsonb,${uuid(r)}::uuid) AS result`);},
  activate(header,h,r){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.activate_onboarded_hospital(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${field(r,250)}) AS result`);},
  deactivate(header,h,i,r,req){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.deactivate_onboarded_staff(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${uuid(i)}::uuid,${field(r,250)},${uuid(req)}::uuid) AS result`);},
  profile(header,h,revision,d){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.configure_onboarded_profile(${p.sub}::uuid,${p.jti}::uuid,${uuid(h)}::uuid,${rev(revision)}::int,${json(d)}::jsonb) AS result`);},
  publishPlan(header,f,n,revision,price,r){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.publish_plan_version(${p.sub}::uuid,${p.jti}::uuid,${field(f,30)},${field(n,200)},${rev(revision)}::int,${kobo(price)}::bigint,${field(r,250)}) AS result`);},
  request(header,d){const p=authenticate(header);if(!d||typeof d!=="object"||Array.isArray(d)||Object.keys(d).sort().join(",")!=="contactEmail,name,planCode,reference,requestId,slug")throw new CloudError(400,"Exact onboarding fields required");
   return run(()=>db.$queryRaw`SELECT cloud_core.request_hospital_provisioning(${p.sub}::uuid,${p.jti}::uuid,${uuid(d.requestId)}::uuid,${field(d.slug,63)},${field(d.name,200)},${field(d.contactEmail,254)},${field(d.planCode,80)},${field(d.reference,250)}) AS result`);},
  read(header,hospital){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.read_hospital_provisioning(${p.sub}::uuid,${p.jti}::uuid,${uuid(hospital)}::uuid) AS result`);}
 });
}
module.exports={createProvisioning,ISSUER,AUDIENCE};
