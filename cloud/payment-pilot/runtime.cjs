const fs=require("node:fs"),assert=require("node:assert/strict"),e=process.env;
assert.equal(e.RAILWAY_PROJECT_ID,'d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea');
assert.equal(e.RAILWAY_ENVIRONMENT_ID,'68463a57-d65a-4eae-83bf-d4c518cf07e0');
assert.equal(e.RAILWAY_SERVICE_ID,'5d6502df-281d-489d-b7df-7694a252d3c1');
assert.equal(e.PGPASSWORD==='DISARMED'&&!e.DATABASE_URL,true);
const h='92000000-0000-4000-8000-000000000001';
assert.equal(e.CLOUD_PAYMENT_PILOT_HOSPITAL,h);
async function boot(){
 fs.chmodSync("/pilot",0o711);
 const fd=fs.openSync("/pilot/session",fs.constants.O_CREAT|fs.constants.O_RDWR|fs.constants.O_NOFOLLOW,0o600);
 assert(fs.fstatSync(fd).isFile());
 fs.fchmodSync(fd,0o600);fs.fchownSync(fd,1000,1000);fs.closeSync(fd);
 const {app,jwt,refresh,merchant,factor}=JSON.parse(fs.readFileSync('/pilot/private/runtime','utf8'));
 const db=new(require('pg').Client)({host:'pilot-postgres.railway.internal',port:5432,database:'zakatech_cloud_payment_pilot',user:'zak_pilot_horama',password:app});
 await db.connect();
 const {rows:[r]}=await db.query("SELECT session_user AS login,current_database() AS db,(SELECT id FROM cloud_core.horama_hospital('payment-pilot-a')) AS hospital,(SELECT count(*)::int FROM cloud_emr.invoices) AS unscoped");
 assert.deepEqual(r,{login:'zak_pilot_horama',db:'zakatech_cloud_payment_pilot',hospital:h,unscoped:0});
 await db.query("SELECT set_config('zakatech.hospital_id',$1,false)",[h]);
 assert.equal((await db.query('SELECT id FROM cloud_emr.invoices')).rowCount,3);
 await db.end();
 console.log('PILOT_RUNTIME_OK restricted role, scope and private database verified');
 for(const [name,value] of [['merchant',merchant],['factor',factor]]){
   const file='/run/pilot-'+name;
   fs.writeFileSync(file,JSON.stringify([value]),{mode:0o400});
   fs.chownSync(file,1000,1000);
 }
 Object.assign(e,{DATABASE_URL:'postgresql://zak_pilot_horama:'+app+'@pilot-postgres.railway.internal:5432/zakatech_cloud_payment_pilot?schema=cloud_emr',
   JWT_SECRET:jwt,JWT_REFRESH_SECRET:refresh,CLOUD_MERCHANT_KEY_FILE:'/run/pilot-merchant',CLOUD_FACTOR_KEY_FILE:'/run/pilot-factor',
   CLOUD_AUTO_PILOT:'on',CLOUD_MERCHANT_SANDBOX_MODE:'on',CLOUD_MERCHANT_TEST_CHECKOUT:'on',CLOUD_MERCHANT_TEST_WEBHOOKS:'on',CLOUD_TEST_INVOICE_POSTING:'on'});
 await require("./owner.cjs")();
 // The web process must never inherit the owner role or access the private volume directory.
 const child=require('node:child_process').spawn(process.execPath,['dist/index.js'],{uid:1000,gid:1000,stdio:'inherit',env:e});
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
 child.on('exit',code=>process.exit(code??1));
}
boot().catch(err=>{console.error("PILOT_RUNTIME_STOP",err.code||"guard");process.exit(1);});
