const assert=require('node:assert/strict'),crypto=require('node:crypto'),{worker}=require('../server/sandbox-worker.cjs');
const secretKey='synthetic-test-secret',raw=Buffer.from(JSON.stringify({eventType:'SUCCESSFUL_TRANSACTION',eventData:{paymentReference:'ZC-SBX-'+crypto.randomUUID()}}));
let calls=0;
const w=worker({$queryRaw:async()=>{calls++;return []}},{secretKey});
const sig=crypto.createHmac('sha512',secretKey).update(raw).digest('hex');
assert.equal(w.webhook(raw,''),401);
assert.equal(w.webhook(Buffer.concat([raw,Buffer.from(' ')]),sig),401);
assert.equal(calls,0);
assert.equal(w.webhook(raw,sig),200);
assert.equal(w.webhook(raw,sig),200);
assert.equal(calls,1);
console.log('PASS signed webhook, tampering and duplicate suppression');

async function verifyPeriod() {
 const original=process.env.CLOUD_SANDBOX_RECONCILIATION;
 process.env.CLOUD_SANDBOX_RECONCILIATION='on';
 const item={invoiceId:crypto.randomUUID(),hospitalId:crypto.randomUUID(),reference:'ZC-SBX-'+crypto.randomUUID(),
  transactionReference:'test-transaction-1',amountKobo:'10000'};
 let paid='99.99',writes=0;
 const db={$queryRaw:async(sql,...params)=>{
  if(sql[0].includes('horama_sbx_pending'))return [{item}];
  assert.match(sql[0],/horama_sbx_paid/);
  assert.deepEqual(params,[item.hospitalId,item.invoiceId,item.reference,item.transactionReference,item.amountKobo]);
  writes++;return [{ok:true}];
 }};
 const fetchImpl=async url=>Response.json({requestSuccessful:true,responseCode:'0',
  responseBody:url.endsWith('/login')?{accessToken:'fictional'}:{
   paymentReference:item.reference,transactionReference:item.transactionReference,
   currencyCode:'NGN',paymentStatus:'PAID',amountPaid:paid,totalPayable:'100.00'}});
 try {
  const scanner=worker(db,{secretKey,apiKey:'MK_TEST_mock',contractCode:'1234',redirectUrl:'https://example.invalid/',fetchImpl});
  await scanner.scan();assert.equal(writes,0);
  paid='100.00';await scanner.scan();assert.equal(writes,1);
  console.log('PASS provider re-query and exact sandbox period amount');
 } finally {
  if(original===undefined)delete process.env.CLOUD_SANDBOX_RECONCILIATION;
  else process.env.CLOUD_SANDBOX_RECONCILIATION=original;
 }
}
verifyPeriod().catch(err=>{console.error(err);process.exitCode=1});
