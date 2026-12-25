// Explicit, one-shot staging migration. Never call payment providers or print rows/credentials.
const fs=require("node:fs");
const crypto=require("node:crypto");
const {spawnSync}=require("node:child_process");
const {env}=process;
const SRC="zakatech_cloud_staging", HOST="postgres-n8lf.railway.internal";
const MODE=env.REACTIVATION_MODE;
const FILE="/app/20261225_horama_reactivation.sql";
const MARKER="/private/reactivation-20261225.json";
function check(condition,message){if(!condition)throw Error(message)}
const base={PATH:env.PATH,PGHOST:HOST,PGPORT:"5432",PGUSER:"postgres",PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGCONNECT_TIMEOUT:"10",PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=120000"};
function run(cmd,args,input){
 const r=spawnSync(cmd,args,{input,encoding:"utf8",maxBuffer:8*1024*1024,timeout:600000,env:base});
 // Do not log SQL errors: they can contain patient identifiers or connection details.
 if(r.status!==0)throw Error(cmd+" failed (exit "+String(r.status)+")");
 return r.stdout.trim();
}
const q=(db,sql)=>run("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-d",db],sql);
const installed=`SELECT (to_regclass('cloud_core.horama_payment_reviews') IS NOT NULL)::int ||
 '/' || (EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='cloud_core' AND table_name='subscription_invoices' AND column_name='superseded_by'))::int ||
 '/' || (to_regprocedure('cloud_core.horama_monthly_quote(uuid)') IS NOT NULL)::int`;
const prior=`SELECT to_regprocedure('cloud_core.horama_administration(text,text,text,text,boolean)') IS NOT NULL
 AND EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='cloud_core.hospital_export_events'::regclass AND polname='native_admin_export')`;
const verified=`SELECT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='cloud_core.horama_payment_reviews'::regclass)
 AND NOT has_table_privilege('zak_horama_api','cloud_core.horama_payment_reviews','SELECT')
 AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='cloud_core.subscription_invoices'::regclass AND conname='restart_same_hospital_amount')
 AND EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='cloud_core.hospital_export_events'::regclass AND polname='native_admin_export')
 AND (SELECT count(*) FROM pg_policies WHERE schemaname='cloud_core' AND tablename='horama_payment_reviews')=3`;
const snapshot=`SELECT 'hospitals',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.hospitals t
 UNION ALL SELECT 'subscriptions',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.subscriptions t
 UNION ALL SELECT 'invoices',count(*),md5(coalesce(string_agg(md5((to_jsonb(t)-'superseded_by')::text),'' ORDER BY md5((to_jsonb(t)-'superseded_by')::text)),'')) FROM cloud_core.subscription_invoices t
 UNION ALL SELECT 'receipts',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.subscription_receipts t
 ORDER BY 1`;
function verify(db){
 check(q(db,installed)==="1/1/1","Incomplete reactivation schema");
 check(q(db,verified)==="t","Reactivation security verification failed");
}
module.exports=function rollout(){
 check(env.RAILWAY_SERVICE_ID==="ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9"&&env.RAILWAY_ENVIRONMENT_ID==="8191156f-0889-4eac-b9ef-3872603d7832"&&env.CLOUD_STAGING_PRIVATE_HOST===HOST&&env.DB_PASS&&env.DB_PASS!=="disarmed","Wrong staging target");
 check(["drill","apply"].includes(MODE),"Invalid reactivation mode");
 check(env.RAILWAY_VOLUME_MOUNT_PATH==="/private","Missing private marker volume");
 check(q(SRC,"SELECT current_database()")==SRC&&q(SRC,prior)==="t","Reviewed staging migration 124 required");
 const sql=fs.readFileSync(FILE,"utf8");
 const digest=crypto.createHash("sha256").update(sql).digest("hex");
 check(sql.startsWith("-- Post-grace reactivation, staging and disposable CI only.")&&/COMMIT;\s*$/.test(sql),"Unexpected migration file");
 const state=q(SRC,installed);
 if(state==="1/1/1"){verify(SRC);console.log("PASS reactivation schema already installed and security verified");return}
 check(state==="0/0/0","Partial migration detected; stop");
 if(MODE==="drill"){
  // A unique temporary copy on the existing private staging database server.
  // Never delete a database we did not create in this invocation.
  const db="zakatech_reactivation_drill_"+crypto.randomBytes(8).toString("hex");
  let created=false;
  const dir=fs.mkdtempSync("/tmp/reactivation-");
  fs.chmodSync(dir,0o700);
  const dump=dir+"/staging.dump";
  try{
   try{fs.unlinkSync(MARKER)}catch(e){if(e.code!=="ENOENT")throw e}
   run("pg_dump",["-Fc","-f",dump,"-d",SRC,"--lock-wait-timeout=5000"]);
   q("postgres","CREATE DATABASE "+db+" TEMPLATE template0");
   created=true;
   q("postgres","REVOKE CONNECT ON DATABASE "+db+" FROM PUBLIC");
   run("pg_restore",["--exit-on-error","-d",db,dump]);
   check(q(db,"SELECT current_database()")===db&&q(db,prior)==="t","Restore target mismatch");
   check(q(db,installed)==="0/0/0","Unexpected restored schema");
   const before=q(db,snapshot);
   // Only the initial target guard is adapted for the uniquely named rehearsal copy.
   // The migration installed into staging is byte-for-byte the reviewed file.
   const guard="IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;";
   check(sql.includes(guard),"Migration guard changed");
   q(db,sql.replace(guard,()=> "IF current_database() <> '"+db+"' THEN RAISE EXCEPTION 'Rehearsal database only'; END IF;"));
   verify(db);
   check(q(db,snapshot)===before,"Migration changed restored billing history");
   check(q(db,"SELECT count(*) FROM cloud_core.horama_payment_reviews")==="0","Unexpected review rows");
   console.log("PASS reactivation: private restored copy migrated; existing invoices, receipts, subscriptions and hospitals unchanged; security checks passed");
  }finally{
   try{if(created)q("postgres","DROP DATABASE "+db)}finally{fs.rmSync(dir,{recursive:true,force:true})}
  }
  fs.writeFileSync(MARKER,JSON.stringify({digest,at:Date.now(),environment:env.RAILWAY_ENVIRONMENT_ID}),{mode:0o600});
  console.log("PASS reactivation rehearsal complete; disposable copy removed; approval marker written");
  return;
 }
 const marker=JSON.parse(fs.readFileSync(MARKER,"utf8"));
 check(marker.digest===digest&&marker.environment===env.RAILWAY_ENVIRONMENT_ID&&Date.now()-marker.at>=0&&Date.now()-marker.at<3600000,"Fresh matching rehearsal required");
 // The reviewed migration itself is one transaction; never replay setup or fixture scripts.
 q(SRC,sql);
 verify(SRC);
 fs.unlinkSync(MARKER);
 console.log("PASS staging reactivation migration installed; new schema and security verified");
};
