// Single-purpose private staging migration helper. Never print row data or secrets.
const fs=require('node:fs'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const e=process.env,SRC='zakatech_cloud_staging',HOST='postgres-n8lf.railway.internal',MODE=e.RENEWAL_REMINDERS_MODE;
const FILE='/app/20261225_horama_renewal_reminders.sql',MARKER='/private/renewal-reminders-20261225.json';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const base={PATH:e.PATH,PGHOST:HOST,PGPORT:'5432',PGUSER:'postgres',PGPASSWORD:e.DB_PASS,PGSSLMODE:'require',PGCONNECT_TIMEOUT:'10',PGOPTIONS:'-c lock_timeout=5000 -c statement_timeout=120000'};
function run(cmd,args,input){
 const r=spawnSync(cmd,args,{input,encoding:'utf8',maxBuffer:8*1024*1024,timeout:600000,env:base});
 if(r.status!==0)throw Error(cmd+' failed (exit '+String(r.status)+')');
 return r.stdout.trim();
}
const q=(db,sql)=>run('psql',['-X','-qAtw','-v','ON_ERROR_STOP=1','-d',db],sql);
const prior="SELECT to_regclass('cloud_core.horama_facility_actions') IS NOT NULL AND to_regprocedure('cloud_core.horama_manage_facility(uuid,uuid,uuid,uuid,uuid,text,integer,text)') IS NOT NULL AND to_regprocedure('cloud_core.horama_owner(uuid)') IS NOT NULL";
const tables=['horama_reminder_preferences','horama_reminder_deliveries'];
const functions=['horama_reminder_preference(uuid,uuid,uuid,text,boolean)','horama_reminder_overview(uuid,uuid,text,integer)','horama_reminder_claim()','horama_reminder_finish(uuid,text)','horama_reminder_contacts()','horama_reminder_candidates(timestamp with time zone)'];
const installed='SELECT '+[...tables.map(n=>"(to_regclass('cloud_core."+n+"') IS NOT NULL)::int"),...functions.map(n=>"(to_regprocedure('cloud_core."+n+"') IS NOT NULL)::int")].join(" || '/' || ");
const empty=tables.map(()=>0).concat(functions.map(()=>0)).join('/'),complete=tables.map(()=>1).concat(functions.map(()=>1)).join('/');
const tnames=tables.map(t=>"'cloud_core."+t+"'").join(',');
const funcs=functions.map(f=>"'cloud_core."+f+"'").join(',');
const publicFunctions=functions.slice(0,4).map(f=>"'cloud_core."+f+"'").join(',');
const privateFunctions=functions.slice(4).map(f=>"'cloud_core."+f+"'").join(',');
const verified=`SELECT (SELECT count(*) FROM pg_class WHERE oid IN (SELECT t::regclass FROM unnest(ARRAY[${tnames}]) t) AND relrowsecurity AND relforcerowsecurity)=2
 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['zak_horama_api','zak_cloud_provision','zak_cloud_runtime','zak_cloud_auth','zak_cloud_control','zak_ops_provision']) r(name)
 CROSS JOIN unnest(ARRAY[${tnames}]) t(name) WHERE has_table_privilege(r.name,t.name,'SELECT,INSERT,UPDATE,DELETE'))
 AND NOT EXISTS (SELECT FROM unnest(ARRAY['zak_horama_api','zak_cloud_runtime','zak_cloud_auth','zak_cloud_control']) r(name) CROSS JOIN unnest(ARRAY[${funcs}]) f(name)
 WHERE has_function_privilege(r.name,f.name,'EXECUTE'))
 AND NOT EXISTS (SELECT FROM unnest(ARRAY[${publicFunctions}]) f(name) WHERE NOT has_function_privilege('zak_ops_provision',f.name,'EXECUTE'))
 AND NOT EXISTS (SELECT FROM unnest(ARRAY[${privateFunctions}]) f(name) WHERE has_function_privilege('zak_ops_provision',f.name,'EXECUTE'))
 AND (SELECT count(*) FROM pg_proc WHERE oid IN (SELECT f::regprocedure FROM unnest(ARRAY[${publicFunctions}]) f) AND prosecdef AND proowner='zak_cloud_owner'::regrole)=4`;
const snapshot=['hospitals','subscriptions','subscription_invoices','subscription_receipts','horama_charges','horama_facility_actions','hospital_onboarding','identities'].map(t=>`SELECT '${t}',count(*),md5(coalesce(string_agg(md5(to_jsonb(x)::text),'' ORDER BY md5(to_jsonb(x)::text)),'')) FROM cloud_core.${t} x`).join(' UNION ALL ')+' ORDER BY 1';
function verify(db){
 check(q(db,installed)===complete,'Incomplete reminder schema');
 check(q(db,verified)==='t','Reminder security verification failed');
 check(q(db,'SELECT (SELECT count(*) FROM cloud_core.horama_reminder_preferences)+(SELECT count(*) FROM cloud_core.horama_reminder_deliveries)')==='0','Unexpected notification or preference rows');
}
module.exports=function rollout(){
 check(e.RAILWAY_PROJECT_ID==='352c0475-0844-49d9-8e2f-a7130cfa86c5'&&e.RAILWAY_SERVICE_ID==='ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9'&&e.RAILWAY_ENVIRONMENT_ID==='8191156f-0889-4eac-b9ef-3872603d7832'&&e.CLOUD_STAGING_PRIVATE_HOST===HOST&&e.DB_PASS&&e.DB_PASS!=='disarmed','Wrong staging target');
 check(['drill','apply'].includes(MODE)&&e.RAILWAY_VOLUME_MOUNT_PATH==='/private','Wrong mode or missing marker volume');
 check(q(SRC,'SELECT current_database()')===SRC&&q(SRC,prior)==='t','Reviewed owner controls required');
 const sql=fs.readFileSync(FILE,'utf8'),digest=crypto.createHash('sha256').update(sql).digest('hex');
 check(sql.startsWith('-- Cloud staging and disposable CI only. No payment or entitlement mutation.')&&/COMMIT;\s*$/.test(sql),'Unexpected migration');
 const state=q(SRC,installed);
 if(state===complete){verify(SRC);console.log('PASS renewal reminder schema is installed and empty');return}
 check(state===empty,'Partial migration detected; stop');
 if(MODE==='drill'){
  const db='zakatech_reminder_drill_'+crypto.randomBytes(8).toString('hex');
  let created=false;
  const dir=fs.mkdtempSync('/tmp/renewal-reminders-');fs.chmodSync(dir,0o700);
  const dump=dir+'/staging.dump';
  try{
   try{fs.unlinkSync(MARKER)}catch(err){if(err.code!=='ENOENT')throw err}
   run('pg_dump',['-Fc','-f',dump,'-d',SRC,'--lock-wait-timeout=5000']);
   q('postgres','CREATE DATABASE '+db+' TEMPLATE template0');created=true;
   q('postgres','REVOKE CONNECT ON DATABASE '+db+' FROM PUBLIC');
   run('pg_restore',['--exit-on-error','-d',db,dump]);
   check(q(db,'SELECT current_database()')===db&&q(db,prior)==='t'&&q(db,installed)===empty,'Restore target mismatch');
   const before=q(db,snapshot);
   const guard="IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') OR\n to_regclass('cloud_core.horama_facility_actions') IS NULL THEN";
   check(sql.split(guard).length===2,'Install guard changed');
   q(db,sql.replace(guard,"IF current_database() <> '"+db+"' OR\n to_regclass('cloud_core.horama_facility_actions') IS NULL THEN"));
   verify(db);
   check(q(db,snapshot)===before,'Migration changed existing hospital or financial records');
   console.log('PASS renewal reminder private restore: existing hospital, identity, billing and owner audit records unchanged; notification tables empty and privileges verified');
  }finally{
   try{if(created)q('postgres','DROP DATABASE '+db)}finally{fs.rmSync(dir,{recursive:true,force:true})}
  }
  fs.writeFileSync(MARKER,JSON.stringify({digest,at:Date.now(),environment:e.RAILWAY_ENVIRONMENT_ID}),{mode:0o600});
  console.log('PASS renewal reminder rehearsal complete; disposable copy removed; approval marker written');
  return;
 }
 const marker=JSON.parse(fs.readFileSync(MARKER,'utf8'));
 check(marker.digest===digest&&marker.environment===e.RAILWAY_ENVIRONMENT_ID&&Date.now()-marker.at>=0&&Date.now()-marker.at<3600000,'Fresh matching rehearsal required');
 q(SRC,sql);verify(SRC);fs.unlinkSync(MARKER);
 console.log('PASS staging renewal reminder migration installed; security verified; preferences and deliveries empty');
};
