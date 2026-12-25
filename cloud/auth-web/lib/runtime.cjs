// Isolated login application; no import into the existing emr-web workspace.
const {PrismaClient}=require("@prisma/client");
const {PrismaClient:ClinicalPrisma}=require("../../prisma/generated");
const {createClinicalWorkspace}=require("../../server/clinical-workspace.cjs");
const {createPublicKey}=require("node:crypto");
const {createAuthentication}=require("../../server/authentication.cjs");
const {passwordHash,createNextAuthBridge}=require("../../server/nextauth-bridge.cjs");
const {createTenantContext}=require("../../server/tenant-context.cjs");
const {createHospitalPortal}=require("../../server/hospital-portal.cjs");
const {createCloudAuthOptions}=require("./options.cjs");
let instance;
function configuration(){
 if(instance)return instance;
 const env=process.env,required=["CLOUD_AUTH_DATABASE_URL","CLOUD_RUNTIME_DATABASE_URL","CLOUD_TENANT_SECRET","CLOUD_OPERATOR_SECRET","CLOUD_BRIDGE_ISSUER","CLOUD_BRIDGE_PRIVATE_KEY","CLOUD_BRIDGE_KEY_ID","NEXTAUTH_SECRET","NEXTAUTH_URL","GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET"];
 for(const k of required)if(!env[k])throw Error("Cloud login configuration missing");
 if(new URL(env.NEXTAUTH_URL).protocol!=="https:"||new Set([env.NEXTAUTH_SECRET,env.CLOUD_TENANT_SECRET,env.CLOUD_OPERATOR_SECRET]).size!==3)throw Error("HTTPS and distinct secrets required");
 // Each request holds one pooled connection for its tenant transaction; size the pools for bursts of
 // concurrent staff instead of Prisma's CPU-based default, unless the URL already sets a limit.
 const pooled=(url,n)=>{const u=new URL(url);if(!u.searchParams.has("connection_limit"))u.searchParams.set("connection_limit",String(n));if(!u.searchParams.has("pool_timeout"))u.searchParams.set("pool_timeout","20");return u.href;};
 const db=new PrismaClient({datasourceUrl:pooled(env.CLOUD_AUTH_DATABASE_URL,5)}),runtimeDb=new PrismaClient({datasourceUrl:pooled(env.CLOUD_RUNTIME_DATABASE_URL,10)});
 const privateKey=env.CLOUD_BRIDGE_PRIVATE_KEY.replace(/\\n/g,"\n");
 const exchange=createAuthentication(db,{issuer:env.CLOUD_BRIDGE_ISSUER,publicKey:createPublicKey(privateKey).export({type:"spki",format:"pem"}),keyId:env.CLOUD_BRIDGE_KEY_ID,tenantSecret:env.CLOUD_TENANT_SECRET,operatorSecret:env.CLOUD_OPERATOR_SECRET});
 const bridge=createNextAuthBridge({db,exchange,issuer:env.CLOUD_BRIDGE_ISSUER,privateKey,keyId:env.CLOUD_BRIDGE_KEY_ID});
 const clinicalUrl=new URL(pooled(env.CLOUD_RUNTIME_DATABASE_URL,10));clinicalUrl.searchParams.set("schema","cloud_emr");
 const clinicalDb=new ClinicalPrisma({datasourceUrl:clinicalUrl.href});
 const issuer=env.CLOUD_BRIDGE_ISSUER;
 async function activateStaff({hash,site,password}){
  const [available]=await db.$queryRaw`SELECT cloud_core.staff_activation_invitation(${hash}::text,${site}::text,${issuer}::text) IS NOT NULL AS available`;
  if(!available?.available)return null;
  const digest=await passwordHash(password);
  const [result]=await db.$queryRaw`SELECT cloud_core.activate_staff(${hash}::text,${site}::text,${issuer}::text,${digest}::text) AS result`;
  return result?.result;
 }
 instance={activateStaff,clinical:createClinicalWorkspace(clinicalDb,{secret:env.CLOUD_TENANT_SECRET}),portal:createHospitalPortal(runtimeDb,db,{secret:env.CLOUD_TENANT_SECRET}),options:createCloudAuthOptions({bridge,googleClientId:env.GOOGLE_CLIENT_ID,googleClientSecret:env.GOOGLE_CLIENT_SECRET,secret:env.NEXTAUTH_SECRET}),tenant:createTenantContext(runtimeDb,{secret:env.CLOUD_TENANT_SECRET})};
 return instance;
}
module.exports={configuration};
