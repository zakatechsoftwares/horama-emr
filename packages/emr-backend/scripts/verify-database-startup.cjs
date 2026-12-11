// Fail closed before startup. No automatic repair of historical customer databases.
const {PrismaClient}=require("@prisma/client");
const {execFileSync}=require("node:child_process");
const {readFileSync}=require("node:fs");
const {createHash}=require("node:crypto");
const mode=process.env.DATABASE_STARTUP_MODE;
if(!["BASELINE_V1","VERIFIED_EXISTING"].includes(mode))throw Error("Set DATABASE_STARTUP_MODE to BASELINE_V1 (new database) or VERIFIED_EXISTING (separately migrated and verified database)");
if(process.env.DEPLOYMENT_MODE!=="SINGLE_TENANT")throw Error("Only SINGLE_TENANT startup is supported; Cloud tenant isolation is not implemented");
let url;
try{url=new URL(process.env.DATABASE_URL||"");}catch{throw Error("Valid PostgreSQL DATABASE_URL is required");}
if(!["postgres:","postgresql:"].includes(url.protocol))throw Error("PostgreSQL DATABASE_URL required");
const schema=url.searchParams.get("schema")||"public";
const baseline="prisma/baseline-v1/schema.prisma";
const migration="20261210000000_baseline_v1";
const expected="85db1ed9073a1149efe1f01e11ebb31d33c3e1e9a197f2b02f86974e021a34f5";
const db=new PrismaClient();
function cli(args){execFileSync("npx",["--no-install","prisma",...args],{stdio:"inherit",env:process.env});}
async function relations(){
 return db.$queryRaw`SELECT c.relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=${schema} AND c.relkind IN ('r','p','v','m','f','S')`;
}
async function ledger(){
 return db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations`;
}
function validLedger(rows){
 return rows.length===1&&rows[0].migration_name===migration&&rows[0].checksum===expected&&rows[0].finished_at!==null&&rows[0].rolled_back_at===null;
}
async function main(){
 if(mode==="BASELINE_V1"){
   if(schema!=="public")throw Error("BASELINE_V1 is restricted to the public schema of a new dedicated database");
   const hash=createHash("sha256").update(readFileSync("prisma/baseline-v1/migrations/"+migration+"/migration.sql")).digest("hex");
   if(hash!==expected)throw Error("Baseline SQL checksum mismatch");
   const names=await relations();
   if(names.length===0){
     console.log("[startup] Empty schema confirmed; applying immutable baseline");
     cli(["migrate","deploy","--schema",baseline]);
   } else {
     if(!names.some(r=>r.relname==="_prisma_migrations")||!validLedger(await ledger()))throw Error("Existing or legacy schema: refusing baseline installation");
     console.log("[startup] Existing baseline ledger verified; no migration applied");
   }
   if(!validLedger(await ledger()))throw Error("Baseline migration ledger verification failed");
 } else {
   console.log("[startup] Existing database selected; no DDL will be applied by startup verifier");
 }
 cli(["migrate","diff","--from-schema-datasource","prisma/schema.prisma","--to-schema-datamodel","prisma/schema.prisma","--exit-code"]);
 console.log("[startup] PASS schema verification; application startup allowed");
}
main().catch(e=>{console.error("[startup] BLOCKED:",e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
