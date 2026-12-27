// First installation only. No database URLs, staging roles or exported credentials.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {Client}=require("pg");
const root=path.resolve(__dirname,"../..");
const database="zakatech_cloud_payment_pilot";
const env=process.env;
const local=env.PILOT_SOCKET;
const hospitals=["a","b"].map((suffix,i)=>({slug:"payment-pilot-"+suffix,id:"92000000-0000-4000-8000-00000000000"+(i+1)}));
const files=[...require("../staging-migrations.json"),"cloud/sql/141_horama_pilot_orders.sql","cloud/sql/142_horama_pilot_finance.sql","cloud/sql/144_horama_pilot_recovery.sql","cloud/sql/145_horama_pilot_receipt_policy.sql","cloud/sql/146_pilot_posting_hold.sql","cloud/sql/148_pilot_resolution.sql","cloud/sql/149_pilot_payment_source.sql","cloud/sql/151_pilot_returns.sql"];
let stage="target validation";
async function main(){
  const mode=process.argv[2];
  assert(process.argv.length===3&&["--check","--apply","--verify","--manual"].includes(mode));
  assert(!env.DATABASE_URL&&!env.CLOUD_STAGING_ADMIN_URL&&!env.PGOPTIONS);
  if(local){
    assert(!env.RAILWAY_PROJECT_ID&&/^\/tmp\/zak92[a-zA-Z0-9_-]+$/.test(local));
  }else{
    assert.equal(env.RAILWAY_PROJECT_ID,"d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea");
    assert.equal(env.RAILWAY_ENVIRONMENT_ID,"68463a57-d65a-4eae-83bf-d4c518cf07e0");
    assert.equal(env.PGHOST,"pilot-postgres.railway.internal");
    assert.equal(env.PGDATABASE,database);
    assert(env.PGUSER&&env.PGPASSWORD);
  }
  const db=new Client({host:local||env.PGHOST,port:local?55492:5432,database,user:local?require("node:os").userInfo().username:env.PGUSER,connectionTimeoutMillis:5000});
  await db.connect();
  const query=(sql,values)=>db.query(sql,values);
  const one=async(sql,values)=>(await query(sql,values)).rows[0];
  try{
    const scope=await one(`SELECT current_database() AS name,current_setting('server_version_num')::int AS version,
      inet_server_addr() IS NULL AS socket,pg_try_advisory_lock(9200145) AS locked`);
    assert(scope.name===database&&scope.socket===!!local&&scope.locked&&scope.version>=180000&&scope.version<190000);
    if(mode==="--manual"){
      if(!local)assert.equal(env.RAILWAY_SERVICE_ID,"f6d467f6-8cff-4694-bf51-94237ea4f6a0");

      await query(readFileSync(path.join(root,"cloud/sql/pilot_manual.sql"),"utf8"));
      console.log("PILOT_MANUAL_READY");
      return;
    }
    if(mode!=="--verify"){
      stage="fresh cluster guard";
      const guard=await one(`SELECT NOT EXISTS(SELECT FROM pg_roles WHERE rolname LIKE 'zak%')
        AND NOT EXISTS(SELECT FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('public','information_schema'))
        AND NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)
        AND NOT EXISTS(SELECT FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres',current_database())) AS empty`);
      assert(guard.empty);
      console.log("Fresh isolated PostgreSQL 18 target verified");
      if(mode==="--check")return;
      assert.equal(env.PILOT_CONFIRM,"EMPTY_FICTIONAL_PILOT");
      stage="schema generation";
      execFileSync(process.execPath,["cloud/scripts/generate-tenant-schema.cjs"],{cwd:root});
      for(const file of files){
        assert(/^(cloud\/sql\/[0-9a-z_]+\.sql|audit-output\/cloud-emr-candidate\.sql)$/.test(file));
        stage=file;
        await query(readFileSync(path.join(root,file),"utf8"));
        await query("DISCARD TEMP");
      }
      stage="pilot fixtures";
      await query(`BEGIN;
        REVOKE CONNECT,TEMPORARY ON DATABASE zakatech_cloud_payment_pilot FROM PUBLIC;
        CREATE ROLE zak_pilot_horama NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE zak_horama_api;
        GRANT CONNECT ON DATABASE zakatech_cloud_payment_pilot TO zak_pilot_horama;`);
      for(const h of hospitals){
        await query("INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES($1,$2,$3,'ACTIVE')",[h.id,h.slug,"Fictional "+h.slug]);
        await query("SELECT set_config('zakatech.hospital_id',$1,true)",[h.id]);
        await query(`INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt")
          VALUES($1,$2,$2,$3,'DISABLED','Fictional','Registration','CASHIER',false,now())`,[h.id,h.slug,h.slug+"@example.invalid"]);
        await query(`INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName","registeredById","updatedAt")
          VALUES($1,$2,$3,'Fictional','Patient',$4,now())`,[h.id,h.id,"CI-"+h.slug,h.slug]);
        await query(`INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","totalAmount","netAmount","balanceDue","paymentType",status,"updatedAt")
          VALUES($1,$2,$3,$2,123.45,123.45,123.45,'OUT_OF_POCKET','ISSUED',now())`,[h.id,h.id,"CI-"+h.slug]);
      }
      await query("COMMIT");
      await query(readFileSync(path.join(root,"cloud/sql/pilot_manual.sql"),"utf8"));
    }
    stage="tenant checks";
    await query("BEGIN; SET LOCAL ROLE zak_pilot_horama");
    const counts=()=>one(`SELECT (SELECT count(*)::int FROM cloud_emr.patients) AS patients,
      (SELECT count(*)::int FROM cloud_emr.invoices) AS invoices`);
    assert.deepEqual(await counts(),{patients:0,invoices:0});
    for(const h of hospitals){
      await query("SELECT set_config('zakatech.hospital_id',$1,true)",[h.id]);
      assert.deepEqual(await counts(),{patients:1,invoices:1});
      assert.equal((await one("SELECT id FROM cloud_core.horama_hospital($1)",[h.slug])).id,h.id);
      assert.equal((await one('SELECT "invoiceNo" AS number FROM cloud_emr.invoices')).number,"CI-"+h.slug);
      for(const table of ["horama_pilot_orders","horama_pilot_finance","horama_pilot_recovery","horama_merchant_connections","merchant_factors","return_requests","return_decisions","late_payment_links","provider_statements"]){
        assert((await one("SELECT row_security_active($1::regclass) AS active",["cloud_core."+table])).active);
      }
    }
    await query("ROLLBACK");
    console.log("PASS two fictional hospitals, separate invoices, empty unscoped reads, active payment isolation");
  }finally{await db.end();}
}
main().catch(e=>{console.error("Stopped at",stage,e.code||"guard",e.position||"");process.exitCode=1;});
