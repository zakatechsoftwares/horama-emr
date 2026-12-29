// One-shot non-HTTP bootstrap. Only Railway PostgreSQL generates private material.
const fs=require('node:fs'),assert=require('node:assert/strict'),e=process.env;
const h='92000000-0000-4000-8000-000000000001';
let stage='guard';
async function main(){
 assert.equal(e.RAILWAY_PROJECT_ID,'d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea');
 assert.equal(e.RAILWAY_ENVIRONMENT_ID,'68463a57-d65a-4eae-83bf-d4c518cf07e0');
 assert.equal(e.RAILWAY_SERVICE_ID,'5d6502df-281d-489d-b7df-7694a252d3c1');
 assert.equal(e.RAILWAY_VOLUME_MOUNT_PATH,'/pilot');
 assert.equal(e.PGHOST,'pilot-postgres.railway.internal');
 assert.equal(e.PGDATABASE,'zakatech_cloud_payment_pilot');
 assert(!e.DATABASE_URL&&!fs.existsSync('/pilot/private'));
 const db=new(require('pg').Client)();
 try{
  await db.connect();
  await db.query('BEGIN');
  const query=(q,p)=>db.query(q,p);
  stage='target';
  const {rows:[check]}=await query(`SELECT current_database() AS name,
   (SELECT count(*)::int FROM cloud_core.hospitals) AS tenants,
   (SELECT count(*)::int FROM cloud_emr.patients) AS patients,
   (SELECT count(*)::int FROM cloud_emr.users WHERE "isActive") AS active,
   (SELECT rolcanlogin OR rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='zak_pilot_horama') AS unsafe`);
  assert.deepEqual(check,{name:e.PGDATABASE,tenants:2,patients:2,active:0,unsafe:false});
  stage='fixtures';
  await query("SELECT set_config('zakatech.hospital_id',$1,true)",[h]);
  await query(`INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","totalAmount","netAmount","balanceDue","paymentType",status,"updatedAt")
    SELECT $1::uuid,gen_random_uuid()::text,'CI-PILOT-'||n,$1::uuid::text,123.45,123.45,123.45,'OUT_OF_POCKET','ISSUED',now() FROM generate_series(2,3) n`,[h]);
  stage='roles';
  await query(`CREATE ROLE pilot_issuer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    GRANT CONNECT ON DATABASE zakatech_cloud_payment_pilot TO pilot_issuer;
    GRANT USAGE ON SCHEMA cloud_core,cloud_emr TO pilot_issuer;
    GRANT SELECT(id,role,hospital_id),INSERT,UPDATE("passwordHash","isActive") ON cloud_emr.users TO pilot_issuer;
    CREATE POLICY issue_staff ON cloud_emr.users TO pilot_issuer USING(hospital_id='${h}' AND id IN ('pilot-admin','pilot-owner','pilot-cash','pilot-finance'));
    GRANT INSERT,DELETE,SELECT(actor_id,hospital_id) ON cloud_core.merchant_factors TO pilot_issuer;
    CREATE POLICY issue_factors ON cloud_core.merchant_factors TO pilot_issuer USING(hospital_id='${h}' AND actor_id IN ('pilot-admin','pilot-owner'));
    SET LOCAL password_encryption='scram-sha-256';
    CREATE FUNCTION pg_temp.new_login(r text) RETURNS text LANGUAGE plpgsql AS $$
    DECLARE v text:=encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex');
    BEGIN IF r IS NOT NULL THEN EXECUTE format('ALTER ROLE %I LOGIN PASSWORD %L',r,v); END IF; RETURN v; END $$;`);
  const {rows:[v]}=await query(`SELECT pg_temp.new_login('pilot_issuer') AS issuer,pg_temp.new_login('zak_pilot_horama') AS app,
    pg_temp.new_login(NULL) AS jwt,pg_temp.new_login(NULL) AS refresh,pg_temp.new_login(NULL) AS merchant,pg_temp.new_login(NULL) AS factor`);
  stage='private volume';
  fs.mkdirSync('/pilot/private',{mode:0o700});
  fs.writeFileSync('/pilot/private/runtime',JSON.stringify(v),{mode:0o600,flag:'wx'});
  await query('COMMIT');
  console.log('PILOT_ACCESS_OK restricted roles, three test invoices and no active staff');
 }finally{await db.end();}
}
main().catch(err=>{console.error('PILOT_ACCESS_STOP',stage,err.code||'guard');process.exitCode=1;});
