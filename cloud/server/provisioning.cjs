// Separate platform operator service; never mount on the tenant API.
const jwt=require("jsonwebtoken");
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
 return Object.freeze({
  request(header,d){const p=authenticate(header);if(!d||typeof d!=="object"||Array.isArray(d)||Object.keys(d).sort().join(",")!=="contactEmail,name,planCode,reference,requestId,slug")throw new CloudError(400,"Exact onboarding fields required");
   return run(()=>db.$queryRaw`SELECT cloud_core.request_hospital_provisioning(${p.sub}::uuid,${p.jti}::uuid,${uuid(d.requestId)}::uuid,${field(d.slug,63)},${field(d.name,200)},${field(d.contactEmail,254)},${field(d.planCode,80)},${field(d.reference,250)}) AS result`);},
  read(header,hospital){const p=authenticate(header);return run(()=>db.$queryRaw`SELECT cloud_core.read_hospital_provisioning(${p.sub}::uuid,${p.jti}::uuid,${uuid(hospital)}::uuid) AS result`);}
 });
}
module.exports={createProvisioning,ISSUER,AUDIENCE};
