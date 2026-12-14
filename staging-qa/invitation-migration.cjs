const fs=require("node:fs");
const {spawnSync}=require("node:child_process");
const {env}=process;
const host="postgres-n8lf.railway.internal";
const database="zakatech_cloud_staging";
if(env.RAILWAY_SERVICE_ID!=="ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9"
 ||env.RAILWAY_ENVIRONMENT_ID!=="8191156f-0889-4eac-b9ef-3872603d7832"
 ||env.CLOUD_STAGING_PRIVATE_HOST!==host||!env.DB_PASS)throw Error("Wrong target for Cloud staging migration");
function psql(input){
 const result=spawnSync("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-v","VERBOSITY=default"],{
  input,encoding:"utf8",env:{PATH:env.PATH,PGHOST:host,PGDATABASE:database,PGPORT:"5432",PGUSER:"postgres",
   PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=60000",PGCONNECT_TIMEOUT:"10"}
 });
 if(result.status!==0)throw Error((result.stderr||"Staging database connection failed").split("\n").filter((line,index)=>index===0||/PL\/pgSQL function .* line \d+/.test(line)).slice(0,4).join(" | ").replace(/\S+@\S+/g,"[address]"));
 return result.stdout.trim();
}
const guard=psql("SELECT current_database()='zakatech_cloud_staging' AND to_regprocedure('cloud_core.any_staff()') IS NOT NULL");
if(guard!=="t")throw Error("Reviewed Cloud database is required");
const state=psql("SELECT (to_regprocedure('cloud_core.admin_invite_delivery(text,text,text,text,text,text,text)') IS NOT NULL)::int+(to_regprocedure('cloud_core.activate_staff(text,text,text,text)') IS NOT NULL)::int");
if(state==="1")throw Error("Partial invitation migration detected");
const migration=fs.readFileSync("/app/migration.sql","utf8");
const test=fs.readFileSync("/app/smoke.sql","utf8");
if(!/COMMIT;\s*$/.test(migration))throw Error("Expected one transactional migration");
const sql=state==="2"?"BEGIN;\n":migration.replace(/COMMIT;\s*$/,"");
psql(sql+"\n"+test+"\nCOMMIT;");
console.log("PASS staff invitation issue, resend, hospital isolation, password setup and single use");
