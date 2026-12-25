// Reviewed staging-only owner-management migration. Never print database rows or credentials.
const fs=require("node:fs"),crypto=require("node:crypto"),{spawnSync}=require("node:child_process");
const {env}=process;
const SRC="zakatech_cloud_staging",HOST="postgres-n8lf.railway.internal",MODE=env.OWNER_CONTROLS_MODE;
const FILE="/app/20261225_horama_owner_controls.sql",MARKER="/private/owner-controls-20261225.json";
function check(ok,message){if(!ok)throw Error(message)}
const base={PATH:env.PATH,PGHOST:HOST,PGPORT:"5432",PGUSER:"postgres",PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGCONNECT_TIMEOUT:"10",PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=120000"};
function run(cmd,args,input){
 const r=spawnSync(cmd,args,{input,encoding:"utf8",maxBuffer:8*1024*1024,timeout:600000,env:base});
 if(r.status!==0)throw Error(cmd+" failed (exit "+String(r.status)+")");
 return r.stdout.trim();
}
const q=(db,sql)=>run("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-d",db],sql);
const prior=`SELECT to_regclass('cloud_core.horama_payment_reviews') IS NOT NULL
 AND to_regprocedure('cloud_core.horama_claim_hospital(uuid,uuid,text,text)') IS NOT NULL
 AND to_regprocedure('cloud_core.horama_access(boolean)') IS NOT NULL
 AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='cloud_core.subscription_invoices'::regclass AND conname='restart_same_hospital_amount')`;
const installed=`SELECT (to_regclass('cloud_core.horama_facility_actions') IS NOT NULL)::int ||
 '/' || (to_regprocedure('cloud_core.horama_manage_facility(uuid,uuid,uuid,uuid,uuid,text,integer,text)') IS NOT NULL)::int ||
 '/' || (to_regprocedure('cloud_core.horama_operator_management(uuid,uuid,text,integer)') IS NOT NULL)::int ||
 '/' || (to_regprocedure('cloud_core.horama_management_due()') IS NOT NULL)::int`;
const verified=`SELECT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='cloud_core.horama_facility_actions'::regclass)
 AND (SELECT count(*) FROM pg_policies WHERE schemaname='cloud_core' AND tablename='horama_facility_actions')=3
 AND EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='cloud_core.hospitals'::regclass AND polname='management_hospital_status')
 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['zak_horama_api','zak_cloud_provision','zak_cloud_runtime','zak_cloud_auth']) AS role(name)
  WHERE has_table_privilege(role.name,'cloud_core.horama_facility_actions','SELECT,INSERT,UPDATE,DELETE'))
 AND has_function_privilege('zak_ops_provision','cloud_core.horama_manage_facility(uuid,uuid,uuid,uuid,uuid,text,integer,text)','EXECUTE')
 AND has_function_privilege('zak_ops_provision','cloud_core.horama_operator_management(uuid,uuid,text,integer)','EXECUTE')
 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['zak_horama_api','zak_cloud_runtime','zak_cloud_auth']) AS role(name)
  WHERE has_function_privilege(role.name,'cloud_core.horama_manage_facility(uuid,uuid,uuid,uuid,uuid,text,integer,text)','EXECUTE')
  OR has_function_privilege(role.name,'cloud_core.horama_operator_management(uuid,uuid,text,integer)','EXECUTE'))
 AND position('complimentaryUntil' IN pg_get_functiondef('cloud_core.horama_access(boolean)'::regprocedure))>0
 AND has_function_privilege('zak_horama_api','cloud_core.horama_access(boolean)','EXECUTE')`;
const snapshot=`SELECT 'hospitals',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.hospitals t
 UNION ALL SELECT 'subscriptions',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.subscriptions t
 UNION ALL SELECT 'invoices',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.subscription_invoices t
 UNION ALL SELECT 'receipts',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.subscription_receipts t
 UNION ALL SELECT 'charges',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM cloud_core.horama_charges t
 ORDER BY 1`;
function verify(db){
 check(q(db,installed)==="1/1/1/1","Incomplete owner-control schema");
 check(q(db,verified)==="t","Owner-control security verification failed");
}
module.exports=function rollout(){
 check(env.RAILWAY_PROJECT_ID==="352c0475-0844-49d9-8e2f-a7130cfa86c5"&&env.RAILWAY_SERVICE_ID==="ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9"&&env.RAILWAY_ENVIRONMENT_ID==="8191156f-0889-4eac-b9ef-3872603d7832"&&env.CLOUD_STAGING_PRIVATE_HOST===HOST&&env.DB_PASS&&env.DB_PASS!=="disarmed","Wrong staging target");
 check(["drill","apply"].includes(MODE),"Invalid owner-control mode");
 check(env.RAILWAY_VOLUME_MOUNT_PATH==="/private","Missing private marker volume");
 check(q(SRC,"SELECT current_database()")===SRC&&q(SRC,prior)==="t","Reviewed reactivation and stewardship required");
 const sql=fs.readFileSync(FILE,"utf8"),digest=crypto.createHash("sha256").update(sql).digest("hex");
 check(sql.startsWith("-- Owner management actions, staging and disposable CI only.")&&/COMMIT;\s*$/.test(sql),"Unexpected migration file");
 const state=q(SRC,installed);
 if(state==="1/1/1/1"){verify(SRC);console.log("PASS owner-control schema already installed and security verified");return}
 check(state==="0/0/0/0","Partial migration detected; stop");
 if(MODE==="drill"){
  const db="zakatech_owner_drill_"+crypto.randomBytes(8).toString("hex");
  let created=false;
  const dir=fs.mkdtempSync("/tmp/owner-controls-");fs.chmodSync(dir,0o700);
  const dump=dir+"/staging.dump";
  try{
   try{fs.unlinkSync(MARKER)}catch(e){if(e.code!=="ENOENT")throw e}
   run("pg_dump",["-Fc","-f",dump,"-d",SRC,"--lock-wait-timeout=5000"]);
   q("postgres","CREATE DATABASE "+db+" TEMPLATE template0");created=true;
   q("postgres","REVOKE CONNECT ON DATABASE "+db+" FROM PUBLIC");
   run("pg_restore",["--exit-on-error","-d",db,dump]);
   check(q(db,"SELECT current_database()")===db&&q(db,prior)==="t","Restore target mismatch");
   check(q(db,installed)==="0/0/0/0","Unexpected restored schema");
   const before=q(db,snapshot);
   const guard="IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;";
   check(sql.split(guard).length===2,"Migration guard changed");
   q(db,sql.replace(guard,()=> "IF current_database() <> '"+db+"' THEN RAISE EXCEPTION 'Rehearsal database only'; END IF;"));
   verify(db);
   check(q(db,snapshot)===before,"Migration changed restored hospital or billing history");
   check(q(db,"SELECT count(*) FROM cloud_core.horama_facility_actions")==="0","Unexpected action rows");
   console.log("PASS owner controls: private restored copy migrated; hospitals, subscriptions, invoices, receipts and charges unchanged; security verified");
  }finally{
   try{if(created)q("postgres","DROP DATABASE "+db)}finally{fs.rmSync(dir,{recursive:true,force:true})}
  }
  fs.writeFileSync(MARKER,JSON.stringify({digest,at:Date.now(),environment:env.RAILWAY_ENVIRONMENT_ID}),{mode:0o600});
  console.log("PASS owner-control rehearsal complete; disposable copy removed; approval marker written");
  return;
 }
 const marker=JSON.parse(fs.readFileSync(MARKER,"utf8"));
 check(marker.digest===digest&&marker.environment===env.RAILWAY_ENVIRONMENT_ID&&Date.now()-marker.at>=0&&Date.now()-marker.at<3600000,"Fresh matching rehearsal required");
 q(SRC,sql);
 verify(SRC);
 check(q(SRC,"SELECT count(*) FROM cloud_core.horama_facility_actions")==="0","Unexpected action rows");
 fs.unlinkSync(MARKER);
 console.log("PASS staging owner-control migration installed; new schema and security verified; audit initially empty");
};
