// Staging only: an actual backup and restore of the Cloud staging database, in isolation.
// pg_dump reads zakatech_cloud_staging (read-only) and pg_restore loads it into a separate database,
// zakatech_restore_drill, on the same server, which no application connects to. The restored copy is
// compared with the source (row counts and content hashes per table, security policies, row-level
// security flags), hospital isolation is checked in the copy, and the copy is always dropped at the end.
// Prints only counts, sizes, timings and table names — never row contents.
const {spawnSync}=require("node:child_process");
const fs=require("node:fs");
const crypto=require("node:crypto");
const {env}=process;
const SRC="zakatech_cloud_staging",DST="zakatech_restore_drill";
const base={PATH:env.PATH,PGHOST:"postgres-n8lf.railway.internal",PGPORT:"5432",PGUSER:"postgres",PGPASSWORD:env.DB_PASS,PGSSLMODE:"require",PGCONNECT_TIMEOUT:"10"};
function run(cmd,args,opts={}){
 const r=spawnSync(cmd,args,{encoding:"utf8",maxBuffer:256*1024*1024,env:{...base,...(opts.env||{})},input:opts.input});
 if(r.status!==0)throw Error(cmd+" failed: "+(r.stderr||"").split("\n").slice(0,3).join(" | ").replace(/\S+@\S+/g,"[address]"));
 return r.stdout;
}
const q=(db,sql,extra={})=>run("psql",["-X","-qAtw","-v","ON_ERROR_STOP=1","-d",db],{input:sql,env:extra}).trim();
const COMPARE=`SELECT format('SELECT %L,count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'''' ORDER BY md5(row_to_json(t)::text)),'''')) FROM %I.%I t',schemaname||'.'||tablename,schemaname,tablename)
FROM pg_tables WHERE schemaname IN ('cloud_core','cloud_emr') ORDER BY schemaname,tablename
\\gexec
SELECT 'policy',schemaname,tablename,policyname,roles,cmd,permissive,
 md5(regexp_replace(regexp_replace(coalesce(qual,''),'::[A-Za-z_."]+(\\[\\])?','','g'),'[()[:space:]]','','g')),
 md5(regexp_replace(regexp_replace(coalesce(with_check,''),'::[A-Za-z_."]+(\\[\\])?','','g'),'[()[:space:]]','','g'))
FROM pg_policies WHERE schemaname IN ('cloud_core','cloud_emr') ORDER BY 2,3,4;
SELECT 'rls',n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('cloud_core','cloud_emr') AND c.relkind IN ('r','p') ORDER BY 2,3;
`;
// Each hospital sees only its own staff and patients through the application role.
function isolation(db){
 const hs=q(db,"SELECT id FROM cloud_core.hospitals WHERE status='ACTIVE' ORDER BY slug").split("\n").filter(Boolean);
 return hs.map(h=>{
  const own=q(db,`SELECT (SELECT count(*) FROM cloud_emr.users WHERE hospital_id='${h}')||'/'||(SELECT count(*) FROM cloud_emr.patients WHERE hospital_id='${h}')`);
  const seen=q(db,`BEGIN READ ONLY; SET LOCAL ROLE zak_horama_api; SELECT set_config('zakatech.hospital_id','${h}',true) IS NOT NULL;
   SELECT (SELECT count(*) FROM cloud_emr.users)||'/'||(SELECT count(*) FROM cloud_emr.patients); COMMIT;`).split("\n").filter(l=>l&&l!=="t").pop();
  return {own,seen};
 });
}
module.exports=function restoreDrill(){
 if(!/^[a-z_]+$/.test(DST))throw Error("bad target");
 const file="/tmp/staging.dump";
 q("postgres",`DROP DATABASE IF EXISTS ${DST}`); // only this throwaway name, left over from an interrupted drill
 try{
  let t=Date.now();
  run("pg_dump",["-Fc","-f",file,"-d",SRC]);
  const dumpSecs=(Date.now()-t)/1000,size=fs.statSync(file).size;
  t=Date.now();
  q("postgres",`CREATE DATABASE ${DST} TEMPLATE template0`);
  run("pg_restore",["--exit-on-error","-d",DST,file]);
  const restoreSecs=(Date.now()-t)/1000;
  console.log(`Restore drill: backup ${(size/1048576).toFixed(1)} MB in ${dumpSecs.toFixed(1)} s; restore ${restoreSecs.toFixed(1)} s into a separate database`);
  const a=q(SRC,COMPARE).split("\n"),b=q(DST,COMPARE).split("\n");
  const tables=a.filter(l=>l.startsWith("cloud_")),rows=tables.reduce((n,l)=>n+Number(l.split("|")[1]),0);
  const bad=a.filter((l,i)=>l!==b[i]).map(l=>l.split("|").slice(0,l.startsWith("cloud_")?1:4).join("."));
  console.log(`Restore drill: compared ${tables.length} tables (${rows} rows), ${a.filter(l=>l.startsWith("policy")).length} policies, ${a.filter(l=>l.startsWith("rls")).length} row-security flags`);
  if(a.length!==b.length||bad.length)throw Error("Restored copy differs: "+bad.slice(0,10).join(", "));
  const protectedTables=q(DST,"SELECT count(*) FROM pg_tables WHERE schemaname='cloud_emr' AND rowsecurity");
  if(Number(protectedTables)<95)throw Error("Restored copy lost row-level security");
  const iso=isolation(DST),leaks=iso.filter(x=>x.own!==x.seen).length;
  console.log(`Restore drill: isolation in the copy — ${iso.length} active hospitals, each sees only its own staff/patients: ${leaks===0?"yes":"NO ("+leaks+")"}`);
  if(leaks)throw Error("Isolation check failed in restored copy");
  console.log("PASS restore drill: staging backup restored in isolation and matches the source");
 }finally{
  try{q("postgres",`DROP DATABASE IF EXISTS ${DST}`);console.log("Restore drill: throwaway copy dropped")}catch(e){console.log("Restore drill: could not drop copy: "+e.message)}
  try{fs.unlinkSync(file)}catch{}
 }
};
