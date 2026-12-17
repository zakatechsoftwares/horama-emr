// Cloud prototype only; not mounted by the current EMR. No clinical queries here.
const jwt=require("jsonwebtoken");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISSUER="zakatech-cloud",AUDIENCE="zakatech-cloud-api";
class CloudError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
// maxWait: how long a request may queue for a pooled connection before Prisma gives up (P2028).
function createTenantContext(db,{secret,transactionTimeoutMs=10000,maxWaitMs=15000}){
 if(typeof secret!=="string"||Buffer.byteLength(secret)<32||secret==="dev-secret")throw Error("A distinct strong Cloud signing secret is required");
 function authenticate(header){
  if(typeof header!=="string"||!header.startsWith("Bearer ")||header.length>8192)throw new CloudError(401,"Authentication required");
  try{
   const p=jwt.verify(header.slice(7),secret,{algorithms:["HS256"],issuer:ISSUER,audience:AUDIENCE,maxAge:"15m",clockTolerance:0});
   if(typeof p!=="object"||!UUID.test(p.sub||"")||!UUID.test(p.jti||"")||!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.iat>Math.floor(Date.now()/1000)||p.exp<=p.iat||p.exp-p.iat>900)throw Error("invalid claims");
   return {identityId:p.sub,sessionId:p.jti};
  }catch{throw new CloudError(401,"Invalid or expired access token");}
 }
 async function run({authorization,hospitalId,write=false,role},handler){
  const principal=authenticate(authorization);
  if(typeof hospitalId!=="string"||!UUID.test(hospitalId))throw new CloudError(400,"Valid hospital selection required");
  return db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT set_config('zakatech.identity_id',${principal.identityId},true),set_config('zakatech.session_id',${principal.sessionId},true),set_config('zakatech.hospital_id',${hospitalId},true)`;
   const session=await tx.$queryRaw`SELECT id FROM cloud_core.sessions WHERE id=${principal.sessionId}::uuid AND identity_id=${principal.identityId}::uuid`;
   if(session.length!==1)throw new CloudError(401,"Session expired or revoked");
   const membership=await tx.$queryRaw`SELECT m.role,h.status FROM cloud_core.memberships m JOIN cloud_core.hospitals h ON h.id=m.hospital_id WHERE m.hospital_id=${hospitalId}::uuid AND m.identity_id=${principal.identityId}::uuid`;
   if(membership.length!==1)throw new CloudError(403,"Hospital access denied");
   const {role:actualRole,status}=membership[0];
   if(!["ACTIVE","SUSPENDED"].includes(status))throw new CloudError(403,"Hospital unavailable");
   // For this settings prototype only. Do not use subscription status to gate clinical/emergency care.
   if(write&&status!=="ACTIVE")throw new CloudError(403,"Hospital settings are read-only");
   if(role&&actualRole!==role)throw new CloudError(403,"Insufficient permissions");
   return handler(tx,Object.freeze({...principal,hospitalId,role:actualRole,status}));
  },{maxWait:maxWaitMs,timeout:transactionTimeoutMs});
 }
 return {run,authenticate};
}
module.exports={createTenantContext,CloudError,ISSUER,AUDIENCE};
