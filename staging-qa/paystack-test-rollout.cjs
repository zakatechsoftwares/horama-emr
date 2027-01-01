// Staging only: install the Paystack TEST migrations (126-155) and switch it on for chosen hospitals.
//   PAYSTACK_ROLLOUT=rehearse  restore staging into a private, uniquely named copy, install there, check, drop that copy.
//                              Needs PAYSTACK_BACKUP_ID (the Railway backup taken just before). Records the result.
//   PAYSTACK_ROLLOUT=apply     install on staging. Needs PAYSTACK_BACKUP_ID and PAYSTACK_REHEARSAL_ID of a passed
//                              rehearsal of the same files, taken from the same staging state, under 24 hours old.
//   PAYSTACK_ROLLOUT=enable    switch Paystack TEST on for PAYSTACK_TEST_HOSPITAL (a hospital code)
//   PAYSTACK_ROLLOUT=disable   switch it off again for PAYSTACK_TEST_HOSPITAL
//   PAYSTACK_ROLLOUT=find      read-only lookup of hospital codes by name (PAYSTACK_FIND)
// Prints only counts, names, ids and check results, never row contents or secrets.
//
// Review C7: each file and its ledger row commit in ONE transaction, under an advisory lock, with the file's
// sha256. An interrupted run leaves either both or neither. Changed files are refused.
// Review C6: checks compare against the state before installation and test explicit switched-on and
// switched-off hospitals inside a rolled-back transaction on the private copy.
const {spawnSync}=require("node:child_process");
const {createHash,randomBytes}=require("node:crypto");
const fs=require("node:fs");
const {env}=process;
const SRC="zakatech_cloud_staging";
const FILES=["126_horama_merchant_connections","127_horama_merchant_sandbox_checkout","129_horama_merchant_sandbox_webhooks",
 "130_horama_external_disbursements","131_horama_payment_security","139_horama_sandbox_events","140_horama_merchant_factor",
 "141_horama_pilot_orders","142_horama_pilot_finance","143_horama_merchant_enrollment","144_horama_pilot_recovery",
 "145_horama_pilot_receipt_policy","147_merchant_webhook_limits","148_pilot_resolution","146_pilot_posting_hold",
 "149_pilot_payment_source","150_merchant_keys","151_pilot_returns","152_horama_paystack_test_hospitals","153_merchant_first_factor",
 "154_merchant_email_codes","155_horama_paystack_test_patients"];
const RLS_TABLES=["horama_merchant_connections","horama_merchant_sandbox_intents","horama_pilot_orders","merchant_factors",
 "horama_paystack_test_hospitals","merchant_email_codes","horama_paystack_test_patients"];
const LOCK="hashtext('zakatech.paystack_rollout')";
// Disposable CI only (CLOUD_DISPOSABLE_CI=true): a local database server and the repository's SQL files.
const CI=env.CLOUD_DISPOSABLE_CI==="true";
const DIR=CI&&env.PAYSTACK_FILES_DIR?env.PAYSTACK_FILES_DIR:"/app/paystack";
const base={PATH:env.PATH,PGHOST:CI?"127.0.0.1":"postgres-n8lf.railway.internal",PGPORT:CI&&env.PGPORT?env.PGPORT:"5432",
 PGUSER:CI&&env.PGUSER?env.PGUSER:"postgres",PGPASSWORD:env.DB_PASS,PGSSLMODE:CI?"disable":"require",PGCONNECT_TIMEOUT:"10",
 PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=300000"};
function run(cmd,args,input){
 const r=spawnSync(cmd,args,{encoding:"utf8",maxBuffer:256*1024*1024,env:base,input});
 if(r.status!==0)throw Error(cmd+" failed: "+(r.stderr||"").split("\n").slice(0,4).join(" | ").replace(/\S+@\S+/g,"[address]"));
 return r.stdout;
}
const q=(db,sql)=>run("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-d",db],sql).trim();
const last=out=>out.split("\n").filter(l=>l&&l!=="t"&&l!=="BEGIN"&&l!=="ROLLBACK").pop();
const sha=text=>createHash("sha256").update(text).digest("hex");
const raw=name=>fs.readFileSync(DIR+"/"+name+".sql","utf8");
const checksums=()=>FILES.map(n=>[n,sha(raw(n))]);
const filesPrint=()=>sha(checksums().map(([n,c])=>n+":"+c).join("\n"));
const safeId=v=>/^[A-Za-z0-9._:-]{4,120}$/.test(v||"");

function sql(name,db,checksum){
 const text=raw(name);
 if(!/^BEGIN;$/m.test(text)||!/COMMIT;\s*$/.test(text))throw Error("Unexpected file "+name);
 // The private copy has another name; let the staging-only guards accept it there, and only there.
 const scoped=db===SRC?text:text.replaceAll("'zakatech_cloud_staging'","'"+db+"'");
 // The ledger row is written first inside the file's own transaction, under the rollout lock.
 return scoped.replace(/^BEGIN;$/m,`BEGIN;
SELECT pg_advisory_xact_lock(${LOCK});
INSERT INTO cloud_core.paystack_rollout(name,checksum) VALUES('${name}','${checksum}');`);
}
function ledger(db){
 q(db,`BEGIN; SELECT pg_advisory_xact_lock(${LOCK});
  CREATE TABLE IF NOT EXISTS cloud_core.paystack_rollout(name text PRIMARY KEY,installed_at timestamptz NOT NULL DEFAULT now());
  ALTER TABLE cloud_core.paystack_rollout ADD COLUMN IF NOT EXISTS checksum text;
  ALTER TABLE cloud_core.paystack_rollout ADD COLUMN IF NOT EXISTS checksum_adopted boolean NOT NULL DEFAULT false;
  REVOKE ALL ON cloud_core.paystack_rollout FROM PUBLIC; COMMIT;`);
 const rows=q(db,"SELECT name||'|'||coalesce(checksum,'') FROM cloud_core.paystack_rollout ORDER BY name").split("\n").filter(Boolean);
 return new Map(rows.map(r=>r.split("|")));
}
// Read-only fingerprint of the ledger. Works on the original ledger (name, installed_at only) as well: the
// checksum is read through to_jsonb, so a missing column reads as empty and nothing is changed (C7 recheck).
function ledgerPrint(db){
 if(q(db,"SELECT to_regclass('cloud_core.paystack_rollout') IS NOT NULL")!=="t")return sha("");
 return sha(q(db,"SELECT coalesce(string_agg(p.name||':'||coalesce(to_jsonb(p)->>'checksum',''),E'\\n' ORDER BY p.name),'') FROM cloud_core.paystack_rollout p"));
}
function install(db){
 const done=ledger(db),sums=new Map(checksums());
 if(!done.size&&q(db,"SELECT to_regclass('cloud_core.horama_merchant_connections') IS NOT NULL")==="t")
  throw Error("Payment tables exist but were not installed by this helper; stop and check by hand");
 for(const [name,checksum] of sums){
  if(!done.has(name))continue;
  const recorded=done.get(name);
  if(!recorded){
   // Rows written before checksums existed: record today's file, marked as adopted rather than proven.
   q(db,`UPDATE cloud_core.paystack_rollout SET checksum='${checksum}',checksum_adopted=true WHERE name='${name}' AND checksum IS NULL`);
   console.log("Paystack rollout: "+name+" checksum recorded (installed before checksums)");
  }else if(recorded!==checksum)throw Error(name+" changed after it was installed; stop and check by hand");
  else console.log("Paystack rollout: "+name+" already installed");
 }
 for(const [name,checksum] of sums){
  if(done.has(name))continue;
  try{q(db,sql(name,db,checksum));}
  catch(e){
   // Another run may have installed it in the meantime; its ledger row proves it.
   if(ledger(db).get(name)===checksum){console.log("Paystack rollout: "+name+" installed by another run");continue;}
   throw e;
  }
  console.log("Paystack rollout: installed "+name);
 }
}
// State that installation must not change (C6): data counts, switched-on hospitals, factors and email codes.
function baseline(db){
 const has=t=>q(db,`SELECT to_regclass('cloud_core.${t}') IS NOT NULL`)==="t";
 const count=(t,extra="")=>has(t)?q(db,`SELECT count(*) FROM cloud_core.${t} ${extra}`):"absent";
 return JSON.stringify({
  patients:q(db,"SELECT count(*) FROM cloud_emr.patients"),payments:q(db,"SELECT count(*) FROM cloud_emr.payments"),
  invoices:q(db,"SELECT count(*) FROM cloud_emr.invoices"),
  enabled:has("horama_paystack_test_hospitals")?q(db,"SELECT coalesce(string_agg(hospital_id::text,',' ORDER BY hospital_id),'') FROM cloud_core.horama_paystack_test_hospitals WHERE disabled_at IS NULL"):"absent",
  factors:count("merchant_factors"),codes:count("merchant_email_codes"),marks:count("horama_paystack_test_patients")});
}
function same(before,after){
 const b=JSON.parse(before),a=JSON.parse(after);
 for(const k of Object.keys(b)){
  if(b[k]==="absent")continue; // created by this rollout
  if(b[k]!==a[k])throw Error("Installation changed existing "+k);
 }
}
function structure(db){
 const list=RLS_TABLES.map(t=>`'${t}'`).join(",");
 const forced=q(db,`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cloud_core'
  AND c.relname IN (${list}) AND c.relrowsecurity AND c.relforcerowsecurity`);
 if(forced!==String(RLS_TABLES.length))throw Error(`Row-level security missing on payment tables (${forced}/${RLS_TABLES.length})`);
}
// Behaviour checks on the private copy only, all inside one rolled-back transaction.
function behaviour(db){
 const hospitals=q(db,"SELECT id FROM cloud_core.hospitals WHERE status='ACTIVE' ORDER BY created_at LIMIT 2").split("\n").filter(Boolean);
 if(hospitals.length<2)throw Error("Need two active hospitals on the copy to check switched-on and switched-off behaviour");
 const [on,off]=hospitals;
 const result=last(q(db,`BEGIN;
  INSERT INTO cloud_core.horama_paystack_test_hospitals(hospital_id) SELECT '${on}'::uuid
   WHERE NOT EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_hospitals WHERE hospital_id='${on}');
  UPDATE cloud_core.horama_paystack_test_hospitals SET disabled_at=NULL WHERE hospital_id='${on}';
  UPDATE cloud_core.horama_paystack_test_hospitals SET disabled_at=now() WHERE hospital_id='${off}';
  SET LOCAL ROLE zak_horama_api;
  DO $$
  DECLARE admin text;
  BEGIN
   PERFORM set_config('zakatech.hospital_id','${on}',true);
   IF (SELECT count(*) FROM cloud_core.horama_paystack_test_hospitals WHERE disabled_at IS NULL)<>1 THEN RAISE EXCEPTION 'switched-on hospital does not see exactly its own switch'; END IF;
   IF EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_hospitals WHERE hospital_id<>'${on}') THEN RAISE EXCEPTION 'API sees another hospital switch'; END IF;
   IF EXISTS(SELECT 1 FROM cloud_core.merchant_factors WHERE hospital_id<>'${on}') THEN RAISE EXCEPTION 'API sees another hospital factor'; END IF;
   IF EXISTS(SELECT 1 FROM cloud_core.merchant_email_codes WHERE hospital_id<>'${on}') THEN RAISE EXCEPTION 'API sees another hospital email code'; END IF;
   IF EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_patients WHERE hospital_id<>'${on}') THEN RAISE EXCEPTION 'API sees another hospital test patient'; END IF;
   BEGIN
    INSERT INTO cloud_core.horama_paystack_test_hospitals(hospital_id) VALUES('${off}');
    RAISE EXCEPTION 'API role could switch a hospital on';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   IF cloud_core.enroll_first_merchant_factor('not-a-user-'||md5(random()::text),repeat('a',64),'v2.check') THEN RAISE EXCEPTION 'unknown actor enrolled'; END IF;
   PERFORM set_config('zakatech.hospital_id','${off}',true);
   IF EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_hospitals WHERE disabled_at IS NULL) THEN RAISE EXCEPTION 'switched-off hospital looks switched on'; END IF;
   SELECT id INTO admin FROM cloud_emr.users WHERE role::text IN ('ADMIN','PROPRIETOR') AND "isActive" LIMIT 1;
   IF admin IS NOT NULL AND cloud_core.enroll_first_merchant_factor(admin,repeat('b',64),'v2.check') THEN RAISE EXCEPTION 'switched-off hospital enrolled a factor'; END IF;
  END $$;
  SELECT 'behaviour-ok';
  ROLLBACK;`));
 if(result!=="behaviour-ok")throw Error("Behaviour checks did not finish");
}
function evidenceTable(){
 q("postgres",`CREATE TABLE IF NOT EXISTS public.zak_paystack_rehearsals(id text PRIMARY KEY,backup_id text NOT NULL,files text NOT NULL,
  staging_ledger text NOT NULL,drill_db text NOT NULL,passed_at timestamptz NOT NULL DEFAULT now());
  REVOKE ALL ON public.zak_paystack_rehearsals FROM PUBLIC;`);
}
module.exports=function paystackRollout(){
 const mode=env.PAYSTACK_ROLLOUT;
 if(mode==="rehearse"){
  const backup=env.PAYSTACK_BACKUP_ID;
  if(!safeId(backup))throw Error("Set PAYSTACK_BACKUP_ID to the Railway backup taken just before this rehearsal");
  const stamp=new Date().toISOString().replace(/\D/g,"").slice(0,12),id=stamp+"-"+randomBytes(3).toString("hex");
  const drill="zakatech_paystack_drill_"+id.replace("-","_"),file="/tmp/"+drill+".dump";
  let created=false;
  try{
   const stagingLedger=ledgerPrint(SRC); // read-only, legacy ledger included
   run("pg_dump",["-Fc","-f",file,"-d",SRC]);
   console.log(`Paystack rehearsal ${id}: dump ${(fs.statSync(file).size/1048576).toFixed(1)} MB (backup ${backup})`);
   q("postgres",`CREATE DATABASE ${drill} TEMPLATE template0`);created=true;
   run("pg_restore",["--exit-on-error","-d",drill,file]);
   const before=baseline(drill);
   install(drill);install(drill); // second run must change nothing
   structure(drill);same(before,baseline(drill));behaviour(drill);same(before,baseline(drill));
   evidenceTable();
   q("postgres",`INSERT INTO public.zak_paystack_rehearsals(id,backup_id,files,staging_ledger,drill_db) VALUES('${id}','${backup}','${filesPrint()}','${stagingLedger}','${drill}')`);
   console.log(`PASS Paystack rehearsal ${id}: existing data, switches, factors and codes unchanged; behaviour checks passed. Use PAYSTACK_REHEARSAL_ID=${id}`);
  }finally{
   // Drop only the copy this run created.
   if(created){try{q("postgres",`DROP DATABASE ${drill}`);console.log("Paystack rehearsal: private copy dropped")}catch(e){console.log("Paystack rehearsal: could not drop "+drill+": "+e.message)}}
   try{fs.unlinkSync(file)}catch{}
  }
 }else if(mode==="apply"){
  if(q(SRC,"SELECT current_database()")!==SRC)throw Error("Wrong database");
  const backup=env.PAYSTACK_BACKUP_ID,rehearsal=env.PAYSTACK_REHEARSAL_ID;
  if(!safeId(backup)||!/^\d{12}-[0-9a-f]{6}$/.test(rehearsal||""))throw Error("Set PAYSTACK_BACKUP_ID and PAYSTACK_REHEARSAL_ID from a passed rehearsal");
  evidenceTable();
  // Freshness as an explicit word: boolean||text gives 'true', while psql shows a bare boolean as 't' (C7 recheck).
  const proof=q("postgres",`SELECT backup_id||'|'||files||'|'||staging_ledger||'|'||CASE WHEN passed_at>now()-interval '24 hours' THEN 'fresh' ELSE 'stale' END
   FROM public.zak_paystack_rehearsals WHERE id='${rehearsal}'`);
  if(!proof)throw Error("No passed rehearsal "+rehearsal);
  const [pb,pf,pl,fresh]=proof.split("|");
  const stagingLedger=ledgerPrint(SRC);
  if(pb!==backup)throw Error("Rehearsal used another backup");
  if(pf!==filesPrint())throw Error("Migration files changed since the rehearsal");
  if(pl!==stagingLedger)throw Error("Staging changed since the rehearsal; rehearse again");
  if(fresh!=="fresh")throw Error("Rehearsal is older than 24 hours; rehearse again");
  const before=baseline(SRC);
  install(SRC);structure(SRC);same(before,baseline(SRC));
  console.log(`PASS Paystack TEST migrations installed on Cloud staging (rehearsal ${rehearsal}, backup ${backup}); existing data and switches unchanged`);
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
module.exports.forTests={sql,FILES,RLS_TABLES,ledgerPrint};
if(require.main===module){try{module.exports()}catch(e){console.error("FAILED: "+e.message);process.exit(1)}}
