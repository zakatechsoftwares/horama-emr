// Staging only: install migration 117 (Enterprise server on the Cloud database), give the Enterprise
// server its own database login, and add fictional Enterprise staff accounts to the demo hospital.
const fs=require("node:fs");
const {spawnSync}=require("node:child_process");
const {env}=process;
const host="postgres-n8lf.railway.internal";
const database="zakatech_cloud_staging";
const demo="46ddcd49-dd30-45ff-877c-0634f21fd781";
if(env.RAILWAY_SERVICE_ID!=="ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9"
 ||env.RAILWAY_ENVIRONMENT_ID!=="8191156f-0889-4eac-b9ef-3872603d7832"
 ||env.CLOUD_STAGING_PRIVATE_HOST!==host||!env.DB_PASS)throw Error("Wrong target for Cloud staging migration");
if(env.DB_PASS==="disarmed") {
 console.log("Staging migration helper disarmed");
 process.exit(0);
}
if(env.REACTIVATION_MODE){
 require("/app/reactivation-rollout.cjs")();
 process.exit(0);
}
if(!/^[0-9a-f]{48}$/.test(env.HORAMA_DB_PASS||""))throw Error("HORAMA_DB_PASS must be 48 hex characters");
if(!/^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/.test(env.HORAMA_STAFF_HASH||""))throw Error("HORAMA_STAFF_HASH must be a bcrypt hash");
function psql(input,vars={}){
 const args=["-X","-qAtw","-v","ON_ERROR_STOP=1","-v","VERBOSITY=default"];
 for(const [k,v] of Object.entries(vars))args.push("-v",`${k}=${v}`);
 const result=spawnSync("psql",args,{input,encoding:"utf8",env:{PATH:env.PATH,PGHOST:host,PGDATABASE:database,PGPORT:"5432",PGUSER:"postgres",
  PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGOPTIONS:"-c lock_timeout=5000 -c statement_timeout=120000",PGCONNECT_TIMEOUT:"10"}});
 if(result.status!==0)throw Error((result.stderr||"Staging database connection failed").split("\n").slice(0,4).join(" | ").replace(/\S+@\S+/g,"[address]"));
 return result.stdout.trim();
}
if(psql("SELECT current_database()='zakatech_cloud_staging' AND to_regprocedure('cloud_core.any_staff()') IS NOT NULL")!=="t")throw Error("Reviewed Cloud database is required");
if(psql(`SELECT count(*) FROM cloud_core.hospitals WHERE id='${demo}' AND slug='zakatech-demo' AND status='ACTIVE'`)!=="1")throw Error("Demo hospital not found");

// PROXY_CHECK=on: check that Railway's edge overwrites X-Real-IP for the operator's sign-up limits; nothing else.
if(env.PROXY_CHECK==="on"){
 require("/app/proxy-check.cjs")().then(()=>process.exit(0),e=>{console.error(e.message);process.exit(1)});
 return;
}

// PAYSTACK_ROLLOUT=rehearse|apply|enable|disable: Paystack TEST migrations and per-hospital switch; nothing else.
if(env.PAYSTACK_ROLLOUT){
 require("/app/paystack-test-rollout.cjs")();
 process.exit(0);
}

// RESTORE_DRILL=on: back up staging and restore it into a separate throwaway database, compare, drop; nothing else.
if(env.RESTORE_DRILL==="on"){
 require("/app/restore-drill.cjs")();
 process.exit(0);
}

// LOAD_TEST=on: concurrent read load on the real API as a throwaway fictional doctor; nothing else.
if(env.LOAD_TEST==="on"){
 require("/app/load-test.cjs")(psql,demo).then(()=>process.exit(0),e=>{console.error(e.message);process.exit(1)});
 return;
}

// An isolated schema upgrade must not replay setup, fixture or payment walkthroughs.
if(env.CLOUD_PLAN_MIGRATION==="124"){
 const installed="SELECT to_regprocedure('cloud_core.horama_administration(text,text,text,text,boolean)') IS NOT NULL";
 if(psql(installed)!=="t"){
  if(psql("SELECT to_regprocedure('cloud_core.horama_plan(text,text)') IS NOT NULL")!=="t")throw Error("Apply 123 first");
  const migration=fs.readFileSync("/app/124_horama_administration.sql","utf8");
  if(!migration.startsWith("-- 124.")||!/COMMIT;\s*$/.test(migration))throw Error("Unexpected administration migration");
  psql(migration);
 }
 if(psql(installed)!=="t")throw Error("Administration function missing");
 console.log("Staging administration migration 124 verified");
 process.exit(0);
}
if(env.CLOUD_PLAN_MIGRATION==="123"){
 const installed="SELECT to_regprocedure('cloud_core.horama_plan(text,text)') IS NOT NULL";
 if(psql(installed)!=="t"){
  const migration=fs.readFileSync("/app/123_horama_plan.sql","utf8");
  if(!migration.startsWith("-- 123.")||!/COMMIT;\s*$/.test(migration))throw Error("Unexpected plan migration");
  psql(migration);
 }
 if(psql(installed)!=="t")throw Error("Plan function missing after installation");
 console.log("Staging plan migration 123 verified");
 process.exit(0);
}

if(psql("SELECT to_regrole('zak_horama_api') IS NULL")==="t"){
 const migration=fs.readFileSync("/app/117_horama_api.sql","utf8");
 if(!/^-- 117:/.test(migration)||!/COMMIT;\s*$/.test(migration))throw Error("Unexpected migration file");
 psql(migration);
 console.log("Installed migration 117");
}else console.log("Migration 117 already installed");
if(psql("SELECT to_regclass('cloud_core.horama_admin_setup') IS NULL")==="t"){
 const m118=fs.readFileSync("/app/118_horama_admin_setup.sql","utf8");
 if(!/^-- 118:/.test(m118)||!/COMMIT;\s*$/.test(m118))throw Error("Unexpected migration 118 file");
 psql(m118);
 console.log("Installed migration 118");
}else console.log("Migration 118 already installed");
if(psql("SELECT to_regprocedure('cloud_core.horama_encounters_held(text[])') IS NULL")==="t"){
 const m119=fs.readFileSync("/app/119_horama_draft_check.sql","utf8");
 if(!/^-- 119 /.test(m119)||!/COMMIT;\s*$/.test(m119))throw Error("Unexpected migration 119 file");
 psql(m119);
 console.log("Installed migration 119");
}else console.log("Migration 119 already installed");
if(psql("SELECT to_regprocedure('cloud_core.horama_access(boolean)') IS NULL")==="t"){
 const m120=fs.readFileSync("/app/120_horama_access.sql","utf8");
 if(!/CREATE FUNCTION cloud_core\.horama_access\(sandbox boolean\)/.test(m120)||!/COMMIT;\s*$/.test(m120))throw Error("Unexpected migration 120 file");
 psql(m120);
 console.log("Installed migration 120");
}else console.log("Migration 120 already installed");
if(psql("SELECT to_regprocedure('cloud_core.horama_pay_settle(text,text,bigint)') IS NULL")==="t"){
 const m121=fs.readFileSync("/app/121_horama_self_service.sql","utf8");
 if(!/^-- 121:/.test(m121)||!/COMMIT;\s*$/.test(m121))throw Error("Unexpected migration 121 file");
 psql(m121);
 console.log("Installed migration 121 (self-service sign-up and payments)");
}else console.log("Migration 121 already installed");
if(psql("SELECT to_regprocedure('cloud_core.horama_change_owner(uuid,uuid,text,text,text)') IS NULL")==="t"){
 const m122=fs.readFileSync("/app/122_horama_trial_guards.sql","utf8");
 if(!/^-- 122:/.test(m122)||!/COMMIT;\s*$/.test(m122))throw Error("Unexpected migration 122 file");
 psql(m122);
 console.log("Installed migration 122 (trial guards: lookalike sign-ups, owner email)");
}else console.log("Migration 122 already installed");
if(psql("SELECT to_regprocedure('cloud_core.horama_claim_hospital(uuid,uuid,text,text)') IS NULL")==="t"){
 const m125=fs.readFileSync("/app/125_horama_stewardship.sql","utf8");
 if(!/^-- 125:/.test(m125)||!/COMMIT;\s*$/.test(m125))throw Error("Unexpected migration 125 file");
 psql(m125);
 console.log("Installed migration 125 (operator responsibility for self-service hospitals)");
}else console.log("Migration 125 already installed");
if(psql("SELECT to_regprocedure('cloud_core.signup_challenge_take(text,text,text)') IS NULL")==="t"){
 const m128=fs.readFileSync("/app/128_durable_limits.sql","utf8");
 if(!/^-- 128:/.test(m128)||!/COMMIT;\s*$/.test(m128))throw Error("Unexpected migration 128 file");
 psql(m128);
 console.log("Installed migration 128 (durable sign-in throttle and sign-up verification)");
}else console.log("Migration 128 already installed");
if(psql("SELECT to_regprocedure('cloud_core.horama_plan_tier()') IS NULL")==="t"){
 const m132=fs.readFileSync("/app/132_horama_plans.sql","utf8");
 if(!/^-- 132:/.test(m132)||!/COMMIT;\s*$/.test(m132))throw Error("Unexpected migration 132 file");
 psql(m132);
 console.log("Installed migration 132 (Basic, Standard and Premium plans)");
}else console.log("Migration 132 already installed");
if(psql("SELECT count(*) FROM information_schema.columns WHERE table_schema='cloud_emr' AND table_name IN ('vital_signs','inpatient_vitals') AND column_name='avpu'")!=="2"){
 const m133=fs.readFileSync("/app/133_meows_avpu.sql","utf8");
 if(!/^-- 133:/.test(m133)||!/COMMIT;\s*$/.test(m133))throw Error("Unexpected migration 133 file");
 psql(m133);
 console.log("Installed migration 133 (MEOWS consciousness)");
}else console.log("Migration 133 already installed");
if(psql("SELECT to_regclass('cloud_emr.fertility_couples') IS NULL")==="t"){
 const m134=fs.readFileSync("/app/134_fertility_ent.sql","utf8");
 if(!/^-- 134:/.test(m134)||!/COMMIT;\s*$/.test(m134))throw Error("Unexpected migration 134 file");
 psql(m134);
 console.log("Installed migration 134 (Fertility clinic and ENT)");
}else console.log("Migration 134 already installed");
if(psql("SELECT to_regclass('cloud_emr.iv_fluid_administrations') IS NULL")==="t"){
 const m135=fs.readFileSync("/app/135_iv_fluids.sql","utf8");
 if(!/^-- 135:/.test(m135)||!/COMMIT;\s*$/.test(m135))throw Error("Unexpected migration 135 file");
 psql(m135);
 console.log("Installed migration 135 (IV fluid tracking)");
}else console.log("Migration 135 already installed");
if(psql("SELECT count(*) FROM information_schema.columns WHERE table_schema='cloud_emr' AND table_name='inpatient_vitals' AND column_name IN ('weight','height','muac')")!=="3"){
 const m136=fs.readFileSync("/app/136_child_growth.sql","utf8");
 if(!/^-- 136:/.test(m136)||!/COMMIT;\s*$/.test(m136))throw Error("Unexpected migration 136 file");
 psql(m136);
 console.log("Installed migration 136 (child growth on ward vitals)");
}else console.log("Migration 136 already installed");
if(psql("SELECT to_regclass('cloud_emr.iv_fluid_changes') IS NULL")==="t"){
 const m137=fs.readFileSync("/app/137_iv_fluid_changes.sql","utf8");
 if(!/^-- 137:/.test(m137)||!/COMMIT;\s*$/.test(m137))throw Error("Unexpected migration 137 file");
 psql(m137);
 console.log("Installed migration 137 (IV fluid rate log)");
}else console.log("Migration 137 already installed");
if(psql("SELECT to_regclass('cloud_emr.consent_capture_settings') IS NULL")==="t"){
 const m138=fs.readFileSync("/app/138_consent_capture_settings.sql","utf8");
 if(!/^-- 138:/.test(m138)||!/COMMIT;\s*$/.test(m138))throw Error("Unexpected migration 138 file");
 psql(m138);
 console.log("Installed migration 138 (thumbprint consent switch)");
}else console.log("Migration 138 already installed");

psql(`DO $$BEGIN IF to_regrole('zak_staging_horama') IS NULL THEN
 CREATE ROLE zak_staging_horama LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE zak_horama_api;
END IF;END$$;
ALTER ROLE zak_staging_horama PASSWORD :'pw';
GRANT CONNECT ON DATABASE zakatech_cloud_staging TO zak_horama_api;`,{pw:env.HORAMA_DB_PASS});
if(psql("SELECT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper AND pg_has_role('zak_staging_horama','zak_horama_api','MEMBER') FROM pg_roles WHERE rolname='zak_staging_horama'")!=="t")throw Error("Enterprise server login is not limited");
console.log("Enterprise server login ready");

// Fictional Enterprise staff in the demo hospital, one per role, all with the same walkthrough password.
const staff=[["RECEPTIONIST","Reception","Desk"],["NURSE","Nkechi","Nurse"],["DOCTOR","Dayo","Doctor"],["CASHIER","Chidi","Cashier"],
 ["LAB_SCIENTIST","Lara","Scientist"],["PHARMACIST","Femi","Pharmacist"],["RADIOLOGIST","Rafiu","Radiologist"],["ADMIN","Ada","Admin"]];
const values=staff.map(([role,first,last])=>`('${demo}','horama-${role.toLowerCase().replace(/_/g,"-")}','HZ-${role}','${role.toLowerCase().replace(/_/g,".")}@zakatech-demo.test',:'hash','${first}','${last} (fictional)','${role}',now())`).join(",\n");
psql(`INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
${values}
ON CONFLICT (hospital_id,email) DO UPDATE SET "passwordHash"=EXCLUDED."passwordHash","isActive"=true,"updatedAt"=now();`,{hash:env.HORAMA_STAFF_HASH});
// A fictional administrator with no password yet, like a new hospital's first administrator (068).
psql(`INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES('${demo}','horama-first-admin','HZ-FIRST-ADMIN','first.admin@zakatech-demo.test','DISABLED-NOT-A-PASSWORD-HASH','Funmi','First Admin (fictional)','ADMIN',now())
 ON CONFLICT (hospital_id,email) DO NOTHING;`);
// A fictional administrator for testing set-up emails: Resend's test inbox, so no real person gets mail.
psql(`INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES('${demo}','horama-email-test','HZ-EMAIL-TEST','delivered@resend.dev','DISABLED-NOT-A-PASSWORD-HASH','Eze','Email Test (fictional)','ADMIN',now())
 ON CONFLICT (hospital_id,email) DO NOTHING;`);
console.log("Fictional Enterprise staff:",psql(`SELECT string_agg(email,' ' ORDER BY email) FROM cloud_emr.users WHERE hospital_id='${demo}' AND email LIKE '%@zakatech-demo.test'`));

// The Enterprise login must see exactly the demo hospital's rows when it names that hospital.
const check=spawnSync("psql",["-X","-qAtw","-c",`SELECT count(*) FROM cloud_emr.users WHERE email LIKE '%@zakatech-demo.test'`],{encoding:"utf8",env:{PATH:env.PATH,PGHOST:host,PGDATABASE:database,PGPORT:"5432",PGUSER:"zak_staging_horama",PGPASSWORD:env.HORAMA_DB_PASS,PGSSLMODE:"require",PGOPTIONS:`-c zakatech.hospital_id=${demo}`}});
const none=spawnSync("psql",["-X","-qAtw","-c","SELECT count(*) FROM cloud_emr.users"],{encoding:"utf8",env:{PATH:env.PATH,PGHOST:host,PGDATABASE:database,PGPORT:"5432",PGUSER:"zak_staging_horama",PGPASSWORD:env.HORAMA_DB_PASS,PGSSLMODE:"require"}});
// Compare with the demo hospital's real count (read as the owner), so new staff don't break the check.
const expected=psql(`SELECT count(*) FROM cloud_emr.users WHERE hospital_id='${demo}' AND email LIKE '%@zakatech-demo.test'`);
if(check.stdout.trim()!==expected||none.stdout.trim()!=="0")throw Error(`Isolation check failed (${expected} expected, got ${check.stdout.trim()||check.stderr.split("\n")[0]} / ${none.stdout.trim()||none.stderr.split("\n")[0]})`);
console.log("PASS Enterprise server login sees only the hospital it names");

// Optional, for testing subscription access on the fictional demo hospital (staging only).
//   ACCESS_TEST=show     print the demo hospital's subscription
//   ACCESS_TEST=grace    end the period 1 day ago (inside the 7-day grace: a renewal invoice is issued)
//   ACCESS_TEST=expire   move its period 8 days into the past (after the 7-day grace → read-only)
//   ACCESS_TEST=restore  put back ACCESS_TEST_RESTORE_START / _END (from the "show"/"expire" log)
const task=env.ACCESS_TEST||"";
if(task){
 const show=()=>psql(`SELECT coalesce((SELECT status||' '||coalesce(period_start::text,'-')||' → '||coalesce(period_end::text,'-') FROM cloud_core.subscriptions WHERE hospital_id='${demo}'),'none')`);
 console.log("Demo subscription before:",show());
 console.log("Demo onboarding record:",psql(`SELECT count(*) FROM cloud_core.hospital_onboarding WHERE hospital_id='${demo}'`));
 console.log("Demo invoices:",psql(`SELECT coalesce(string_agg(period_start::date||'→'||period_end::date||' '||amount_kobo||'k '||CASE WHEN EXISTS(SELECT FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id) THEN 'paid' ELSE 'open' END,'; '),'none') FROM cloud_core.subscription_invoices i WHERE hospital_id='${demo}'`));
 if(task==="grace"){
  psql(`UPDATE cloud_core.subscriptions SET period_start=now()-interval '31 days',period_end=now()-interval '1 day' WHERE hospital_id='${demo}'`);
 }else if(task==="expire"){
  psql(`UPDATE cloud_core.subscriptions SET period_start=now()-interval '38 days',period_end=now()-interval '8 days' WHERE hospital_id='${demo}'`);
 }else if(task==="restore"){
  const ts=/^\d{4}-\d\d-\d\d[ T][\d:.]+(?:[+-]\d\d(?::?\d\d)?|Z)?$/;
  const start=env.ACCESS_TEST_RESTORE_START||"", end=env.ACCESS_TEST_RESTORE_END||"";
  if(!ts.test(start)||!ts.test(end))throw Error("ACCESS_TEST_RESTORE_START and _END must be timestamps");
  psql(`UPDATE cloud_core.subscriptions SET period_start='${start}'::timestamptz,period_end='${end}'::timestamptz WHERE hospital_id='${demo}'`);
 }else if(task!=="show")throw Error("Unknown ACCESS_TEST");
 console.log("Demo subscription after:",show());
}

// Optional, for testing self-service payments on a fictional self-signed-up hospital (staging only).
//   SELF_PAY_TEST=<hospital code>   print its trial, setup-fee and subscription state and its current payment link
//   SELF_PAY_AGE=near-end           also move its sign-up 13 days back, so the 14-day trial ends within a day
const selfSlug=env.SELF_PAY_TEST||"";
if(selfSlug){
 if(!/^[a-z][a-z0-9-]{2,39}$/.test(selfSlug))throw Error("SELF_PAY_TEST must be a hospital code");
 const hid=psql(`SELECT h.id FROM cloud_core.hospitals h JOIN cloud_core.horama_self_service s ON s.hospital_id=h.id WHERE h.slug='${selfSlug}'`);
 if(!/^[0-9a-f-]{36}$/.test(hid))throw Error("Not a self-signed-up hospital: "+selfSlug);
 if(env.SELF_PAY_AGE==="near-end"){
  psql(`UPDATE cloud_core.hospitals SET created_at=now()-interval '13 days' WHERE id='${hid}' AND name LIKE 'Fictional%'`);
  console.log("Self-pay: sign-up moved 13 days back (trial ends within a day)");
 }
 const state=psql(`SELECT set_config('zakatech.hospital_id','${hid}',false) IS NOT NULL;
  SELECT 'access '||cloud_core.horama_access(false)::text;
  SELECT 'charges '||coalesce((SELECT string_agg(kind||' '||amount_kobo||'k '||CASE WHEN paid_at IS NULL THEN 'open' ELSE 'paid' END,'; ' ORDER BY created_at) FROM cloud_core.horama_charges WHERE hospital_id='${hid}'),'none');
  SELECT 'link '||coalesce('https://cloud-operator-staging.up.railway.app/pay/'||(cloud_core.horama_pay_link()->>'token')||' ('||(cloud_core.horama_pay_link()->>'kind')||')','nothing owed');`);
 for(const line of state.split("\n").filter(l=>l&&l!=="t"))console.log("Self-pay:",line);
}
