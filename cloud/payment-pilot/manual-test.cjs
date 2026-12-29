// Run after local setup --apply. No network connections or persistent writes.
const assert = require("node:assert/strict");
const {Client} = require("pg");
const host = process.env.PILOT_SOCKET;
assert(!process.env.RAILWAY_PROJECT_ID && /^\/tmp\/zak92[a-zA-Z0-9_-]+$/.test(host));
const db = new Client({host,port:55492,user:require("os").userInfo().username,database:"zakatech_cloud_payment_pilot"});
async function check() {
  await db.connect();
  try {
    await db.query("BEGIN; SET LOCAL ROLE zak_pilot_horama");
    await db.query("SELECT set_config('zakatech.hospital_id','92000000-0000-4000-8000-000000000001',true)");
    const reserve = method => db.query(`INSERT INTO cloud_core.horama_collection_references
      (hospital_id,reference,target_kind,target_id,amount,method,actor_id)
      SELECT hospital_id,'TEST-REF','INVOICE',id,123.45,$1,'payment-pilot-a' FROM cloud_emr.invoices
      ON CONFLICT DO NOTHING`,[method]);
    assert.equal((await reserve("PAYSTACK_EXTERNAL")).rowCount,1);
    for(const method of ["POS","BANK_TRANSFER","PAYSTACK_EXTERNAL"]) assert.equal((await reserve(method)).rowCount,0);
    const payment = await db.query(`INSERT INTO cloud_emr.payments
      (hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference)
      SELECT hospital_id,'fictional',id,'payment-pilot-a',123.45,'PAYSTACK_EXTERNAL','TEST-REC','TEST-REF'
      FROM cloud_emr.invoices RETURNING "processedById",payment_source`);
    assert.deepEqual(payment.rows,[{processedById:"payment-pilot-a",payment_source:null}]);
    await db.query("SELECT set_config('zakatech.hospital_id','92000000-0000-4000-8000-000000000002',true)");
    assert.equal((await db.query("SELECT id FROM cloud_emr.payments")).rowCount,0);
    console.log("PASS reference reuse blocked, cashier attributed, no provider evidence, tenant isolated");
  } finally {
    await db.query("ROLLBACK");
    await db.end();
  }
}
check().catch(error=>{console.error(error.code||error.message);process.exitCode=1});
