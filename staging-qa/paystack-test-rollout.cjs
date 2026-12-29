// Staging only: install the Paystack TEST migrations (126-153) and switch it on for chosen hospitals.
//   PAYSTACK_ROLLOUT=rehearse  back up staging, restore into a throwaway copy, install there, check, drop the copy
//   PAYSTACK_ROLLOUT=apply     install on staging (each file once, recorded in cloud_core.paystack_rollout)
//   PAYSTACK_ROLLOUT=enable    switch Paystack TEST on for PAYSTACK_TEST_HOSPITAL (a hospital code)
//   PAYSTACK_ROLLOUT=disable   switch it off again for PAYSTACK_TEST_HOSPITAL
// Prints only counts, names and check results, never row contents or secrets.
const {spawnSync}=require("node:child_process");
const fs=require("node:fs");
const {env}=process;
const SRC="zakatech_cloud_staging",DST="zakatech_restore_drill";
const FILES=["126_horama_merchant_connections","127_horama_merchant_sandbox_checkout","129_horama_merchant_sandbox_webhooks",
 "130_horama_external_disbursements","131_horama_payment_security","139_horama_sandbox_events","140_horama_merchant_factor",
 "141_horama_pilot_orders","142_horama_pilot_finance","143_horama_merchant_enrollment","144_horama_pilot_recovery",
 "145_horama_pilot_receipt_policy","147_merchant_webhook_limits","148_pilot_resolution","146_pilot_posting_hold",
 "149_pilot_payment_source","150_merchant_keys","151_pilot_returns","152_horama_paystack_test_hospitals","153_merchant_first_factor","154_merchant_email_codes"];
const base={PATH:env.PATH,PGHOST:"postgres-n8lf.railway.internal",PGPORT:"5432",PGUSER:"postgres",PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGCONNECT_TIMEOUT:"10",
 PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=300000"};
function run(cmd,args,input){
 const r=spawnSync(cmd,args,{encoding:"utf8",maxBuffer:256*1024*1024,env:base,input});
 if(r.status!==0)throw Error(cmd+" failed: "+(r.stderr||"").split("\n").slice(0,4).join(" | ").replace(/\S+@\S+/g,"[address]"));
 return r.stdout;
}
const q=(db,sql)=>run("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-d",db],sql).trim();
const sql=(name,db)=>{
 const text=fs.readFileSync("/app/paystack/"+name+".sql","utf8");
 if(!/^BEGIN;|\nBEGIN;/.test(text)||!/COMMIT;\s*$/.test(text))throw Error("Unexpected file "+name);
 // The copy has another name; let the staging-only guards accept it there, and only there.
 return db===DST?text.replaceAll("'zakatech_cloud_staging'","'"+DST+"'"):text;
};
function install(db){
 q(db,`CREATE TABLE IF NOT EXISTS cloud_core.paystack_rollout(name text PRIMARY KEY,installed_at timestamptz NOT NULL DEFAULT now());
  REVOKE ALL ON cloud_core.paystack_rollout FROM PUBLIC;`);
 const done=new Set(q(db,"SELECT name FROM cloud_core.paystack_rollout").split("\n").filter(Boolean));
 if(!done.size&&q(db,"SELECT to_regclass('cloud_core.horama_merchant_connections') IS NOT NULL")==="t")
  throw Error("Payment tables exist but were not installed by this helper; stop and check by hand");
 for(const name of FILES){
  if(done.has(name)){console.log("Paystack rollout: "+name+" already installed");continue;}
  q(db,sql(name,db));
  q(db,`INSERT INTO cloud_core.paystack_rollout(name) VALUES('${name}')`);
  console.log("Paystack rollout: installed "+name);
 }
}
function checks(db){
 const forced=q(db,`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cloud_core'
  AND c.relname IN ('horama_merchant_connections','horama_merchant_sandbox_intents','horama_pilot_orders','merchant_factors','horama_paystack_test_hospitals')
  AND c.relrowsecurity AND c.relforcerowsecurity`);
 if(forced!=="5")throw Error("Row-level security missing on payment tables ("+forced+"/5)");
 const h=q(db,"SELECT id FROM cloud_core.hospitals WHERE status='ACTIVE' ORDER BY created_at LIMIT 1");
 if(!/^[0-9a-f-]{36}$/.test(h))throw Error("No active hospital to check");
 // As the API role: not switched on yet, so no list entry is visible and first enrolment is refused.
 const seen=q(db,`BEGIN; SET LOCAL ROLE zak_horama_api; SELECT set_config('zakatech.hospital_id','${h}',true) IS NOT NULL;
  SELECT (SELECT count(*) FROM cloud_core.horama_paystack_test_hospitals)||'/'||(SELECT count(*) FROM cloud_core.merchant_factors);
  ROLLBACK;`).split("\n").filter(l=>l&&l!=="t").pop();
 if(seen!=="0/0")throw Error("API role sees unexpected payment rows: "+seen);
 let refused=false;
 try{q(db,`BEGIN; SET LOCAL ROLE zak_horama_api; INSERT INTO cloud_core.horama_paystack_test_hospitals(hospital_id) VALUES('${h}'); ROLLBACK;`);}catch{refused=true;}
 if(!refused)throw Error("API role could switch Paystack TEST on by itself");
 console.log("Paystack rollout: checks passed (row security on 5 tables; API role cannot switch itself on; nothing switched on)");
}
module.exports=function paystackRollout(){
 const mode=env.PAYSTACK_ROLLOUT;
 if(mode==="rehearse"){
  const file="/tmp/paystack.dump";
  q("postgres",`DROP DATABASE IF EXISTS ${DST}`);
  try{
   run("pg_dump",["-Fc","-f",file,"-d",SRC]);
   console.log(`Paystack rehearsal: backup ${(fs.statSync(file).size/1048576).toFixed(1)} MB`);
   q("postgres",`CREATE DATABASE ${DST} TEMPLATE template0`);
   run("pg_restore",["--exit-on-error","-d",DST,file]);
   const before=q(DST,"SELECT count(*) FROM cloud_emr.patients")+"/"+q(DST,"SELECT count(*) FROM cloud_emr.payments");
   install(DST);install(DST); // second run must change nothing
   checks(DST);
   const after=q(DST,"SELECT count(*) FROM cloud_emr.patients")+"/"+q(DST,"SELECT count(*) FROM cloud_emr.payments");
   if(before!==after)throw Error("Patient or payment rows changed");
   console.log("PASS Paystack rehearsal on a restored copy; patients/payments unchanged ("+after+")");
  }finally{
   try{q("postgres",`DROP DATABASE IF EXISTS ${DST}`);console.log("Paystack rehearsal: throwaway copy dropped")}catch(e){console.log("Paystack rehearsal: could not drop copy: "+e.message)}
   try{fs.unlinkSync(file)}catch{}
  }
 }else if(mode==="apply"){
  if(q(SRC,"SELECT current_database()")!==SRC)throw Error("Wrong database");
  install(SRC);checks(SRC);
  console.log("PASS Paystack TEST migrations installed on Cloud staging; no hospital switched on");
 }else if(mode==="enable"||mode==="disable"){
  const code=env.PAYSTACK_TEST_HOSPITAL||"";
  if(!/^[a-z0-9][a-z0-9-]{1,62}$/.test(code))throw Error("PAYSTACK_TEST_HOSPITAL must be a hospital code");
  const id=q(SRC,`SELECT cloud_core.set_paystack_test('${code}',${mode==="enable"})`);
  const on=q(SRC,`SELECT string_agg(h.slug,' ' ORDER BY h.slug) FROM cloud_core.horama_paystack_test_hospitals p
   JOIN cloud_core.hospitals h ON h.id=p.hospital_id WHERE p.disabled_at IS NULL`);
  console.log(`Paystack TEST ${mode}d for ${code} (${id.slice(0,8)}…). Switched on now: ${on||"none"}`);
 }else if(mode==="find"){
  // Read-only: hospital codes whose name matches PAYSTACK_FIND (letters, digits and spaces only).
  const words=(env.PAYSTACK_FIND||"").trim();
  if(!/^[A-Za-z0-9 ]{3,60}$/.test(words))throw Error("PAYSTACK_FIND must be 3-60 letters, digits or spaces");
  const rows=q(SRC,`SELECT slug||' | '||name||' | '||status||' | '||created_at::date FROM cloud_core.hospitals
   WHERE name ILIKE '%${words.replace(/ +/g,"%")}%' ORDER BY created_at LIMIT 20`);
  console.log("Paystack find: "+(rows?rows.split("\n").join(" ;; "):"no hospital matches"));
 }else throw Error("PAYSTACK_ROLLOUT must be rehearse, apply, enable, disable or find");
};
