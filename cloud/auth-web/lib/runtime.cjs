// Isolated login application; no import into the existing emr-web workspace.
const {PrismaClient}=require("@prisma/client");
const {PrismaClient:ClinicalPrisma}=require("../../prisma/generated");
const {createClinicalWorkspace}=require("../../server/clinical-workspace.cjs");
const {createPublicKey}=require("node:crypto");
const {createAuthentication}=require("../../server/authentication.cjs");
const {createNextAuthBridge}=require("../../server/nextauth-bridge.cjs");
const {createTenantContext}=require("../../server/tenant-context.cjs");
const {createHospitalPortal}=require("../../server/hospital-portal.cjs");
const {createObjectStorage}=require("../../server/image-object-storage.cjs");
const {createImaging}=require("../../server/imaging.cjs");
const {createCloudAuthOptions}=require("./options.cjs");
let instance;
function configuration(){
 if(instance)return instance;
 const env=process.env,required=["CLOUD_AUTH_DATABASE_URL","CLOUD_RUNTIME_DATABASE_URL","CLOUD_TENANT_SECRET","CLOUD_OPERATOR_SECRET","CLOUD_BRIDGE_ISSUER","CLOUD_BRIDGE_PRIVATE_KEY","CLOUD_BRIDGE_KEY_ID","NEXTAUTH_SECRET","NEXTAUTH_URL","GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET"];
 for(const k of required)if(!env[k])throw Error("Cloud login configuration missing");
 if(new URL(env.NEXTAUTH_URL).protocol!=="https:"||new Set([env.NEXTAUTH_SECRET,env.CLOUD_TENANT_SECRET,env.CLOUD_OPERATOR_SECRET]).size!==3)throw Error("HTTPS and distinct secrets required");
 const db=new PrismaClient({datasourceUrl:env.CLOUD_AUTH_DATABASE_URL}),runtimeDb=new PrismaClient({datasourceUrl:env.CLOUD_RUNTIME_DATABASE_URL});
 const privateKey=env.CLOUD_BRIDGE_PRIVATE_KEY.replace(/\\n/g,"\n");
 const exchange=createAuthentication(db,{issuer:env.CLOUD_BRIDGE_ISSUER,publicKey:createPublicKey(privateKey).export({type:"spki",format:"pem"}),keyId:env.CLOUD_BRIDGE_KEY_ID,tenantSecret:env.CLOUD_TENANT_SECRET,operatorSecret:env.CLOUD_OPERATOR_SECRET});
 const bridge=createNextAuthBridge({db,exchange,issuer:env.CLOUD_BRIDGE_ISSUER,privateKey,keyId:env.CLOUD_BRIDGE_KEY_ID});
 const clinicalUrl=new URL(env.CLOUD_RUNTIME_DATABASE_URL);clinicalUrl.searchParams.set("schema","cloud_emr");
 const clinicalDb=new ClinicalPrisma({datasourceUrl:clinicalUrl.href});
 const imageOptions={storage:createObjectStorage(env),writeToBucket:env.CLOUD_IMAGE_WRITE_BUCKET==="on"};
 instance={clinical:createClinicalWorkspace(clinicalDb,{secret:env.CLOUD_TENANT_SECRET}),imaging:createImaging(clinicalDb,{secret:env.CLOUD_TENANT_SECRET},imageOptions),portal:createHospitalPortal(runtimeDb,db,{secret:env.CLOUD_TENANT_SECRET}),options:createCloudAuthOptions({bridge,googleClientId:env.GOOGLE_CLIENT_ID,googleClientSecret:env.GOOGLE_CLIENT_SECRET,secret:env.NEXTAUTH_SECRET}),tenant:createTenantContext(runtimeDb,{secret:env.CLOUD_TENANT_SECRET})};
 return instance;
}
module.exports={configuration};
