// End-to-end rehearsal with REAL restricted Prisma/PostgreSQL and loopback HTTP,
// but simulated provider HTTPS responses. Never run with a real database/merchant key.
const assert=require("node:assert/strict");
const {createHmac,randomBytes,randomUUID}=require("node:crypto");
const path=require("node:path");
const {once}=require("node:events");
const expected="postgresql://zak_ci_horama:ci-horama-disposable-only@127.0.0.1:5432/zakatech_cloud_ci?schema=cloud_emr";
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
assert.equal(process.env.DATABASE_URL,expected);
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),
  CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",CLOUD_MERCHANT_SANDBOX_MODE:"on",
  CLOUD_MERCHANT_TEST_CHECKOUT:"on",CLOUD_MERCHANT_TEST_WEBHOOKS:"on",
  CLOUD_MERCHANT_TEST_EMAIL:"fictional@example.test",CLOUD_MERCHANT_TEST_RETURN_URL:"https://fictional.example.test/return",
  CLOUD_MERCHANT_TEST_WEBHOOK_ORIGIN:"https://fictional.example.test",CLOUD_MERCHANT_ENCRYPTION_KEY:randomBytes(32).toString("hex")});
require("ts-node/register/transpile-only");
const root="../../packages/emr-backend/src/";
const {runInHospital,setHospitalCodeResolver}=require(root+"lib/tenant");
const prisma=require(root+"lib/prisma").default;
const {encryptMerchantSecret,serializeMerchantCredential,merchantEncryptionKey}=require(root+"services/cloudMerchantCredentials");
const webhookRouter=require(root+"controllers/cloudMerchantWebhookController").default;
const {reconcileSandboxIntent}=require(root+"services/cloudMerchantReconciliation");
const express=require("express");
const httpFetch=global.fetch;
const hA="10000000-0000-4000-8000-000000000001",hB="10000000-0000-4000-8000-000000000002";
const auto=process.env.CLOUD_AUTO_PILOT==="on";
const paystackOnly=auto||!require(root+"services/cloudMerchantCheckout").isOnlineProvider("FLUTTERWAVE");
const synthetic=()=>"sk_test_"+randomBytes(20).toString("hex");
const marker=secret=>auto?"PAYSTACK_TEST_HMAC":secret;
const key=merchantEncryptionKey(),pSecret=auto?synthetic():"whsec_fictional_webhook_secret_a_12345",pSecretB=auto?synthetic():"whsec_fictional_webhook_secret_b_12345",
 fSecret="fictional_flutterwave_webhook_hash_12345",mSecret="fictional_monnify_secret_12345";
const actor="ci-sandbox-webhook-admin",proof="fictional-test-proof";
const connections={
 PAYSTACK:{credential:serializeMerchantCredential("PAYSTACK",auto?pSecret:"rk_fictional_sandbox_only",proof,auto),secret:pSecret},
 FLUTTERWAVE:{credential:"FLWSECK_TEST-fictional_key",secret:fSecret},
 MONNIFY:{credential:JSON.stringify({apiKey:"MK_TEST_FICTIONAL",secretKey:mSecret,contractCode:"123456789"}),secret:mSecret}
};
const codeFor=h=>h===hA?"sandbox-ci-a":"sandbox-ci-b";
setHospitalCodeResolver(async code=>code==="sandbox-ci-a"?{id:hA,name:"Fictional A"}:code==="sandbox-ci-b"?{id:hB,name:"Fictional B"}:null);
const response=x=>new Response(JSON.stringify(x),{status:200,headers:{"Content-Type":"application/json"}});
const mockResults=new Map();let providerCalls=0;
const hex=(s,b)=>createHmac("sha512",s).update(b).digest("hex");
function signature(provider,body,secret){
 if(auto&&provider==="PAYSTACK")return {"x-paystack-signature":hex(secret,body)};
 if(provider==="PAYSTACK"){
  const t=Math.floor(Date.now()/1000);
  return {"paystack-signature":`t=${t},v1=whk_fixture:${hex(secret,Buffer.concat([Buffer.from(t+"."),body]))}`};
 }
 if(provider==="FLUTTERWAVE")return {"verif-hash":secret};
 return {"monnify-signature":hex(secret,body)};
}
function event(provider,id,tx){
 const reference="ZAK-TEST-"+id;
 if(provider==="PAYSTACK")return Buffer.from(JSON.stringify({event:"charge.success",data:{domain:"test",status:"success",currency:"NGN",reference,id:tx}}));
 if(provider==="FLUTTERWAVE")return Buffer.from(JSON.stringify({event:"charge.completed",data:{status:"successful",currency:"NGN",tx_ref:reference,id:tx}}));
 return Buffer.from(JSON.stringify({eventType:"SUCCESSFUL_TRANSACTION",eventData:{paymentStatus:"PAID",currency:"NGN",paymentReference:reference,transactionReference:tx}}));
}
async function fixture(h,provider,secret=connections[provider].secret){
 const code=codeFor(h),endpoint=randomUUID(),version=randomUUID(),fixtureActor=h===hA?actor:actor+"-b";
 await runInHospital(h,async()=>{
  await prisma.$executeRaw`INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
   VALUES(${fixtureActor},${h===hA?"CIMWH-A":"CIMWH-B"},${code+"@example.test"},'DISABLED-NOT-A-PASSWORD-HASH','Test','User','ADMIN',now()) ON CONFLICT DO NOTHING`;
  const encrypted=encryptMerchantSecret(key,h,provider,auto?serializeMerchantCredential(provider,secret,proof,auto):connections[provider].credential);
  const sign=provider==="MONNIFY"?null:encryptMerchantSecret(key,h,provider,marker(secret),"webhook");
  await prisma.$executeRaw`INSERT INTO cloud_core.horama_merchant_connections(provider,encrypted_credential,updated_by,connection_version,
   webhook_endpoint_id,webhook_hospital_code,webhook_encrypted_secret,webhook_configured_at)
   VALUES(${provider},${encrypted},${fixtureActor},${version}::uuid,${endpoint}::uuid,${code},${sign},now())`;
 });
 return {h,provider,secret,endpoint,version,code,actor:fixtureActor};
}
async function intent(c,purpose,tx,actualAmount=12345){
 const id=randomUUID(),reference="ZAK-TEST-"+id;
 await runInHospital(c.h,()=>prisma.$executeRaw`INSERT INTO cloud_core.horama_merchant_sandbox_intents(id,request_id,provider,connection_version,purpose,amount_kobo,status,initialized_transaction_id,created_by)
 VALUES(${id}::uuid,${randomUUID()}::uuid,${c.provider},${c.version}::uuid,${purpose},12345,'PENDING',${c.provider==="MONNIFY"?tx:null},${c.actor})`);
 mockResults.set(reference,{provider:c.provider,tx,actualAmount});
 return id;
}
async function clinicalSnapshot(h){
 return runInHospital(h,()=>prisma.$queryRaw`SELECT
   (SELECT count(*)::text FROM cloud_emr.payments) AS payments,
   (SELECT count(*)::text FROM cloud_emr.family_transactions) AS family_transactions,
   (SELECT count(*)::text FROM cloud_emr.patient_wallet_transactions) AS wallet_transactions,
   (SELECT coalesce(sum("paidAmount"),0)::text FROM cloud_emr.invoices) AS invoice_paid,
   (SELECT coalesce(sum("accountBalance"),0)::text FROM cloud_emr.family_profiles) AS family_balances,
   (SELECT coalesce(sum("walletBalance"),0)::text FROM cloud_emr.patients) AS wallet_balances`);
}
async function record(h,id){
 return runInHospital(h,async()=>{
   const [row]=await prisma.$queryRaw`SELECT i.status,r.receipt_no,r.verification_source,r.verified_by,r.transaction_id
    FROM cloud_core.horama_merchant_sandbox_intents i LEFT JOIN cloud_core.horama_merchant_sandbox_receipts r
    ON r.hospital_id=i.hospital_id AND r.intent_id=i.id WHERE i.id=${id}::uuid`;
   return row;
 });
}
const checkoutRefs=[];
let onVerify=null;
// Only a fixed set of mocked provider calls is accepted; never network-forward.
global.fetch=async(url,opts)=>{
 providerCalls++;
 const u=new URL(url);assert.equal(opts.redirect,"error");
 if(u.hostname==="api.paystack.co"&&u.pathname==="/transaction/initialize"){
   const body=JSON.parse(opts.body);
   assert.equal(body.amount,"12345");
   assert.equal(body.currency,"NGN");
   assert.match(body.reference,/^ZAK-TEST-/);
   checkoutRefs.push(body.reference);
   mockResults.set(body.reference,{provider:"PAYSTACK",tx:703+checkoutRefs.length,actualAmount:12345});
   return response({status:true,data:{reference:body.reference,authorization_url:"https://checkout.paystack.com/test/fictional"}});
 }
 if(u.hostname==="api.paystack.co"&&u.pathname==="/refund/904"){
   return response({status:true,data:{domain:"test",id:904,transaction:704,status:"processed",amount:4000,currency:"NGN"}});
 }
 if(u.hostname==="api.paystack.co"&&u.pathname==="/settlement"){
   assert.equal(opts.method,"GET");
   return response({status:true,data:[{id:81,status:"success",domain:"test",currency:"NGN",total_processed_count:1,
     total_processed:12345,total_fees:125,total_amount:12220}]});
 }
 if(u.hostname==="api.paystack.co"&&u.pathname==="/settlement/81/transactions"){
   const [reference]=[...mockResults].find(([,r])=>r.tx===900);
   return response({status:true,meta:{total:1},data:[{id:900,status:"success",domain:"test",currency:"NGN",reference,fees:125,amount:12345}]});
 }
 if(u.hostname==="api.paystack.co"&&u.pathname==="/refund/903"){
   return response({status:true,data:{domain:"test",id:903,transaction:902,status:"processed",amount:12345,currency:"NGN"}});
 }
 if(u.hostname==="api.paystack.co"&&u.pathname==="/refund/901"){
   assert.equal(opts.method,"GET");
   return response({status:true,data:{domain:"test",id:901,transaction:900,status:"processed",amount:12345,currency:"NGN"}});
 }
 if(u.hostname==="api.paystack.co"&&u.pathname==="/transaction/verify/"+proof){
  assert.equal(opts.method,"GET");return response({status:true,data:{domain:"test",reference:proof,status:"success",currency:"NGN"}});
 }
 if(u.hostname==="sandbox.monnify.com"&&u.pathname==="/api/v1/auth/login")return response({requestSuccessful:true,responseCode:"0",responseBody:{accessToken:"mock_bearer"}});
 const reference=u.hostname==="api.paystack.co"?decodeURIComponent(u.pathname.split("/").pop()):u.searchParams.get(u.hostname==="api.flutterwave.com"?"tx_ref":"paymentReference");
 const f=mockResults.get(reference);assert(f,"only fixture references may be queried");
 if(onVerify){const fn=onVerify;onVerify=null;await fn();}
 if(f.provider==="PAYSTACK"){assert.equal(u.hostname,"api.paystack.co");return response({status:true,data:{domain:"test",reference,status:"success",currency:"NGN",amount:f.actualAmount,id:f.tx}});}
 if(f.provider==="FLUTTERWAVE"){assert.equal(u.hostname,"api.flutterwave.com");return response({status:"success",data:{tx_ref:reference,status:"successful",currency:"NGN",amount:f.actualAmount/100,charged_amount:f.actualAmount/100,id:f.tx}});}
 assert.equal(u.hostname,"sandbox.monnify.com");return response({requestSuccessful:true,responseCode:"0",responseBody:{paymentReference:reference,paymentStatus:"PAID",currencyCode:"NGN",amountPaid:f.actualAmount/100,totalPayable:f.actualAmount/100,transactionReference:f.tx}});
};
(async()=>{
 const a=await fixture(hA,"PAYSTACK"),b=await fixture(hB,"PAYSTACK",pSecretB),f=paystackOnly?a:await fixture(hA,"FLUTTERWAVE"),m=paystackOnly?a:await fixture(hA,"MONNIFY");
 const beforeA=await clinicalSnapshot(hA),beforeB=await clinicalSnapshot(hB);
 const app=express();app.use("/api/cloud/merchant-webhooks",webhookRouter);app.use(express.json());
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/cloud/merchant-webhooks/";
 async function send(c,body,headers=signature(c.provider,body,c.secret)){
  return (await httpFetch(base+c.code+"/"+c.provider+"/"+c.endpoint,{method:"POST",headers:{"Content-Type":"application/json",...headers},body})).status;
 }
 try{
  const id=await intent(a,"INVOICE",100),raw=event("PAYSTACK",id,100);
  if(auto){
    process.env.CLOUD_DISPOSABLE_CI="false";
    try{assert.equal(await send(a,raw),503);assert.equal(providerCalls,0);}
    finally{process.env.CLOUD_DISPOSABLE_CI="true"}
  }
  assert.equal(await send(a,raw,{"paystack-signature":"forged"}),401);assert.equal(providerCalls,0);
  assert.equal(await send(b,raw,signature("PAYSTACK",raw,pSecret)),401);assert.equal(providerCalls,0);
  assert.equal(await send(b,raw),200);assert.equal(providerCalls,0); // B's valid signature cannot find A's intent.
  assert.equal(await send(a,Buffer.concat([raw,Buffer.from(" ")]),signature("PAYSTACK",raw,pSecret)),401);
  const replies=await Promise.all([send(a,raw),send(a,raw)]);
  assert(replies.includes(200));assert(replies.every(x=>x===200||x===503));
  assert.equal((await record(hA,id)).status,"VERIFIED");
  assert.equal((await record(hA,id)).verification_source,"WEBHOOK");
  assert.equal((await record(hA,id)).verified_by,null);
  assert.equal(await record(hB,id),undefined);
  const simulate=kind=>runInHospital(hA,()=>prisma.$executeRaw`INSERT INTO cloud_core.horama_sandbox_events(intent_id,kind,actor_id)
    VALUES(${id}::uuid,${kind},${actor}) ON CONFLICT DO NOTHING`);
  assert.equal(await simulate("SETTLED"),1);
  assert.equal(await simulate("SETTLED"),0);
  const returns=await Promise.all([simulate("REFUNDED"),simulate("REVERSED")]);
  assert.equal(returns[0]+returns[1],1);
  const events=h=>runInHospital(h,()=>prisma.$queryRaw`SELECT kind FROM cloud_core.horama_sandbox_events WHERE intent_id=${id}::uuid`);
  assert.equal((await events(hA)).length,2);
  assert.equal((await events(hB)).length,0);
  const calls=providerCalls;assert.equal(await send(a,raw),200);assert.equal(providerCalls,calls);
  const fid=await intent(f,"FAMILY_DEPOSIT",200),fraw=event(f.provider,fid,200);
  assert.equal(await send(f,fraw),200);assert.equal((await record(hA,fid)).status,"VERIFIED");
  const mid=await intent(m,"WALLET_DEPOSIT",paystackOnly?300:"MNFY|TEST|300"),mraw=event(m.provider,mid,paystackOnly?300:"MNFY|TEST|300");
  assert.equal(await send(m,mraw),200);assert.equal((await record(hA,mid)).status,"VERIFIED");
  const under=await intent(a,"INVOICE",400,12344);
  assert.equal(await send(a,event("PAYSTACK",under,400)),200);assert.equal((await record(hA,under)).status,"REVIEW");assert.equal((await record(hA,under)).receipt_no,null);
  const wrongId=await intent(f,"WALLET_DEPOSIT",500);
  assert.equal(await send(f,event(f.provider,wrongId,501)),200);assert.equal((await record(hA,wrongId)).status,"REVIEW");assert.equal((await record(hA,wrongId)).receipt_no,null);
  // Duplicate provider transaction across purposes cannot issue a second receipt.
  const duplicate=await intent(a,"FAMILY_DEPOSIT",100);
  assert.equal(await send(a,event("PAYSTACK",duplicate,100)),200);assert.equal((await record(hA,duplicate)).status,"REVIEW");
  // Automatic path and manual recheck share the exact same receipt transaction.
  const manual=await intent(m,"INVOICE",paystackOnly?502:"MNFY|TEST|MANUAL");
  assert.equal((await runInHospital(hA,()=>reconcileSandboxIntent(manual,{kind:"MANUAL",actor}))).state,"VERIFIED");
  assert.equal((await record(hA,manual)).verification_source,"MANUAL");assert.equal((await record(hA,manual)).verified_by,actor);
  const revoke=await intent(a,"INVOICE",600),revokeRaw=event("PAYSTACK",revoke,600);
  onVerify=()=>runInHospital(hA,()=>prisma.$executeRaw`UPDATE cloud_core.horama_merchant_connections SET webhook_endpoint_id=NULL,webhook_hospital_code=NULL,
   webhook_encrypted_secret=NULL,webhook_configured_at=NULL WHERE provider='PAYSTACK'`);
  assert.equal(await send(a,revokeRaw),200);assert.equal((await record(hA,revoke)).receipt_no,null);
  assert.equal(await send(a,revokeRaw),404);
  process.env.CLOUD_MERCHANT_TEST_WEBHOOKS="off";
  assert.equal(await send(f,fraw),404);
  assert.deepEqual(await clinicalSnapshot(hA),beforeA);assert.deepEqual(await clinicalSnapshot(hB),beforeB);
  console.log("PASS actual raw HTTP + restricted database: fictional providers, tenant isolation, duplicate/amount/ID/revocation checks, no clinical ledger changes");
  // Disposable-only consumer. Keep the normal webhook's no-clinical-write invariant above.
  process.env.CLOUD_MERCHANT_TEST_WEBHOOKS="on";
  process.env.CLOUD_TEST_INVOICE_POSTING="on";
  if(paystackOnly){
    a.endpoint=randomUUID();
    await runInHospital(hA,()=>prisma.$executeRaw`UPDATE cloud_core.horama_merchant_connections SET webhook_endpoint_id=${a.endpoint}::uuid,
      webhook_hospital_code=${a.code},webhook_encrypted_secret=${encryptMerchantSecret(key,hA,a.provider,marker(a.secret),"webhook")},webhook_configured_at=now() WHERE provider='PAYSTACK'`);
  }
  const cashier=randomUUID(),patientId=randomUUID(),invoiceId=randomUUID();
  await runInHospital(hA,async()=>{
    await prisma.user.create({data:{id:cashier,staffId:cashier,email:cashier+"@example.test",
      passwordHash:"DISABLED",firstName:"Fictional",lastName:"Cashier",role:"CASHIER",isActive:true}});
    await prisma.patient.create({data:{id:patientId,hospitalNumber:"CI-"+patientId,firstName:"Fictional",
      lastName:"Patient",paymentType:"OUT_OF_POCKET",registeredById:cashier}});
    await prisma.invoice.create({data:{id:invoiceId,invoiceNo:"CI-"+invoiceId,patientId,totalAmount:"246.90",
      netAmount:"246.90",balanceDue:"246.90",paymentType:"OUT_OF_POCKET",status:"ISSUED"}});
  });
  // Bind before checkout. No patient, invoice or cashier data comes from the callback.
  const bind=async(tx,amount=12345)=>{
    const id=await intent(f,"INVOICE",tx,amount);
    await runInHospital(hA,()=>prisma.$executeRaw`INSERT INTO cloud_core.horama_pilot_orders
      (intent_id,invoice_id,patient_id,cashier_id) VALUES(${id}::uuid,${invoiceId},${patientId},${cashier})`);
    return {id,tx};
  };
  const deliver=async order=>{
    assert.equal(await send(f,event(f.provider,order.id,order.tx)),200);
    return runInHospital(hA,()=>prisma.invoice.findUniqueOrThrow({where:{id:invoiceId},include:{payments:true}}));
  };
  assert.equal((await deliver(await bind(701,12344))).payments.length,0);
  const first=await bind(702);
  const partial=await deliver(first);
  assert.equal(partial.balanceDue.toFixed(2),"123.45");
  assert.equal(partial.isClearedToQueue,false);
  assert.equal((await deliver(first)).payments.length,1);
  const final=await deliver(await bind(703));
  assert.equal(final.isClearedToQueue,true);
  assert.equal(final.balanceDue.toFixed(2),"0.00");
  assert.equal(final.payments.length,2);
  assert(final.payments.every(p=>p.method==="PAYMENT_LINK"));
  assert.notEqual(final.payments[0].receiptNo,final.payments[1].receiptNo);
  await runInHospital(hA,async()=>{
    const bill=await prisma.invoice.findUniqueOrThrow({where:{id:invoiceId},include:{payments:true}});
    assert.equal(bill.status,"PAID");
    assert.equal(bill.payments.length,2);
    assert.equal(bill.paidAmount.toFixed(2),"246.90");
  });
  assert.deepEqual(await clinicalSnapshot(hB),beforeB);
  const {cashierCheckout}=require(root+"services/cloudCashierCheckout");
  const testBill=randomUUID();
  await runInHospital(hA,()=>prisma.invoice.create({data:{id:testBill,invoiceNo:"CI-"+testBill,patientId,totalAmount:"123.45",
    netAmount:"123.45",balanceDue:"123.45",paymentType:"OUT_OF_POCKET",status:"ISSUED"}}));
  await assert.rejects(runInHospital(hA,()=>cashierCheckout(cashier,testBill,"FLUTTERWAVE")),{status:403});
  a.endpoint=randomUUID();
  await runInHospital(hA,async()=>{
    const encrypted=encryptMerchantSecret(key,hA,a.provider,marker(a.secret),"webhook");
    await prisma.$executeRaw`UPDATE cloud_core.horama_merchant_connections SET webhook_endpoint_id=${a.endpoint}::uuid,
      webhook_hospital_code=${a.code},webhook_encrypted_secret=${encrypted},webhook_configured_at=now() WHERE provider='PAYSTACK'`;
  });
  const start=(user=cashier,bill=testBill)=>runInHospital(hA,()=>cashierCheckout(user,bill,"PAYSTACK"));
  await assert.rejects(start(actor),{status:403});
  await assert.rejects(start(cashier,invoiceId),{status:409});
  // Review C3 (second recheck): a NEW checkout needs both switches, through the real checkout path, and the
  // screen flag says exactly the same thing for every combination. Nothing is reserved when it is refused.
  {
    const {paystackTestHere}=require(root+"services/cloudPilotScope");
    const flagBill=randomUUID();
    await runInHospital(hA,()=>prisma.invoice.create({data:{id:flagBill,invoiceNo:"CI-"+flagBill,patientId,totalAmount:"123.45",
      netAmount:"123.45",balanceDue:"123.45",paymentType:"OUT_OF_POCKET",status:"ISSUED"}}));
    const orders=()=>runInHospital(hA,()=>prisma.$queryRaw`SELECT count(*)::int AS n FROM cloud_core.horama_pilot_orders WHERE invoice_id=${flagBill}`).then(r=>r[0].n);
    for(const [autoFlag,posting] of [["off","on"],["on","off"],["off","off"]]){
      process.env.CLOUD_AUTO_PILOT=autoFlag;process.env.CLOUD_TEST_INVOICE_POSTING=posting;
      const screen=await runInHospital(hA,()=>prisma.$transaction(tx=>paystackTestHere(tx)));
      assert.equal(screen,false,`screen flag for auto=${autoFlag} posting=${posting}`);
      await assert.rejects(runInHospital(hA,()=>cashierCheckout(cashier,flagBill,"PAYSTACK")),{status:403},`checkout allowed with auto=${autoFlag} posting=${posting}`);
      assert.equal(await orders(),0,`an order was reserved with auto=${autoFlag} posting=${posting}`);
    }
    process.env.CLOUD_AUTO_PILOT="on";process.env.CLOUD_TEST_INVOICE_POSTING="on";
    assert.equal(await runInHospital(hA,()=>prisma.$transaction(tx=>paystackTestHere(tx))),true,"screen flag with both on");
    console.log("PASS C3: every switch combination gives the same answer on screen and in the checkout path");
  }
  const link=await start();
  assert.equal(link,"https://checkout.paystack.com/test/fictional");
  assert.equal(await start(),link);
  assert.equal(checkoutRefs.length,1);
  // Review C2 regression: while the Paystack TEST order is open, cash for the same bill is refused under the
  // bill lock, including two cash attempts racing each other. Nothing is posted.
  const {recordCloudInvoiceCollection}=require(root+"services/cloudInvoiceCollection");
  const cash=()=>runInHospital(hA,()=>recordCloudInvoiceCollection({invoiceId:testBill,amount:"123.45",method:"CASH"},cashier));
  const raced=await Promise.allSettled([cash(),cash()]);
  assert(raced.every(r=>r.status==="rejected"&&r.reason.status===409),"C2: cash taken while a Paystack TEST order was open");
  assert.equal(await runInHospital(hA,()=>prisma.payment.count({where:{invoiceId:testBill}})),0);
  const orderId=checkoutRefs[0].slice(9);
  const notification=event("PAYSTACK",orderId,704);
  assert.equal(await send(a,notification),200);
  const firstPayment=await runInHospital(hA,()=>prisma.payment.findFirstOrThrow({where:{invoiceId:testBill}}));
  assert.equal(await send(a,notification),200);
  const paid=await runInHospital(hA,()=>prisma.invoice.findUniqueOrThrow({where:{id:testBill},include:{payments:true}}));
  assert.equal(paid.payments.length,1);
  assert.equal(paid.payments[0].id,firstPayment.id);
  assert.equal(paid.payments[0].receiptNo,firstPayment.receiptNo);
  assert.equal(paid.payments[0].processedById,null);
  const [source]=await runInHospital(hA,()=>prisma.$queryRaw`SELECT payment_source,merchant_provider,provider_transaction,link_created_by
    FROM cloud_emr.payments WHERE "invoiceId"=${testBill}`);
  assert.deepEqual(source,{payment_source:"PROVIDER_WEBHOOK",merchant_provider:"PAYSTACK",provider_transaction:"704",link_created_by:cashier});
  assert.equal(paid.status,"PAID");
  assert.equal(paid.isClearedToQueue,true);
  assert.equal(paid.balanceDue.toFixed(2),"0.00");
  await assert.rejects(start(),{status:409});
  const changedBill=randomUUID();
  await runInHospital(hA,()=>prisma.invoice.create({data:{id:changedBill,invoiceNo:"CI-"+changedBill,patientId,
    totalAmount:"123.45",netAmount:"123.45",balanceDue:"123.45",paymentType:"OUT_OF_POCKET",status:"ISSUED"}}));
  await start(cashier,changedBill);
  const changedId=checkoutRefs[1].slice(9);
  const changedEvent=event("PAYSTACK",changedId,705);
  for(const balance of ["100.00","123.45"]){
    await runInHospital(hA,()=>prisma.invoice.update({where:{id:changedBill},data:{balanceDue:balance}}));
    assert.equal(await send(a,changedEvent),200);
    assert.equal(await runInHospital(hA,()=>prisma.payment.count({where:{invoiceId:changedBill}})),0);
  }
  const [held]=await runInHospital(hA,()=>prisma.$queryRaw`SELECT review_required FROM cloud_core.horama_pilot_orders WHERE intent_id=${changedId}::uuid`);
  assert.equal(held.review_required,true);
  // C2: an order held for review still blocks other collection until it is resolved.
  await assert.rejects(runInHospital(hA,()=>recordCloudInvoiceCollection({invoiceId:changedBill,amount:"10.00",method:"CASH"},cashier)),{status:409});
  // Simulate a verified callback committed before the local posting worker ran.
  const interrupted=randomUUID();
  await runInHospital(hA,()=>prisma.invoice.create({data:{id:interrupted,invoiceNo:"CI-"+interrupted,patientId,
    totalAmount:"123.45",netAmount:"123.45",balanceDue:"123.45",paymentType:"OUT_OF_POCKET",status:"ISSUED"}}));
  await start(cashier,interrupted);
  const retryId=checkoutRefs[2].slice(9);
  process.env.CLOUD_TEST_INVOICE_POSTING="off";
  // A pause cannot turn a bound cashier order into an unbound administrator sample.
  await assert.rejects(runInHospital(hA,()=>prisma.$executeRaw`INSERT INTO cloud_core.horama_merchant_sandbox_receipts
    (intent_id,provider,transaction_id,amount_kobo,verified_by,verification_source)
    VALUES(${retryId}::uuid,'PAYSTACK','706',12345,${actor},'MANUAL')`),
    e=>e.meta?.code==="42501");
  assert.equal(await send(a,event("PAYSTACK",retryId,706)),200);
  process.env.CLOUD_TEST_INVOICE_POSTING="on";
  const {recoverPilotPosting}=require(root+"services/cloudInvoiceCollection");
  const retry=(hospital,id)=>runInHospital(hospital,()=>recoverPilotPosting(id,actor,async()=>{}));
  const beforeRecovery=providerCalls;
  await assert.rejects(runInHospital(hA,()=>prisma.$executeRaw`INSERT INTO cloud_core.horama_sandbox_events
    (intent_id,kind,actor_id) VALUES(${retryId}::uuid,'REFUNDED',${actor})`),e=>e.meta?.code==="42501");
  assert.equal(await retry(hB,retryId),false);
  assert.equal(await retry(hA,changedId),false);
  const recovered=await Promise.all([retry(hA,retryId),retry(hA,retryId)]);
  assert.equal(recovered.filter(Boolean).length,1);
  assert.equal(await retry(hA,retryId),false);
  assert.equal(providerCalls,beforeRecovery);
  await runInHospital(hA,async()=>{
    assert.equal(await prisma.payment.count({where:{invoiceId:interrupted}}),1);
    const attempts=await prisma.$queryRaw`SELECT actor_id FROM cloud_core.horama_pilot_recovery WHERE intent_id=${retryId}::uuid`;
    assert.deepEqual(attempts,[{actor_id:actor}]);
  });
  const readHold=id=>runInHospital(hA,async()=>{
    const [order]=await prisma.$queryRaw`SELECT hold_reason,payment_id FROM cloud_core.horama_pilot_orders WHERE intent_id=${id}::uuid`;
    return order;
  });
  assert.equal((await readHold(changedId)).hold_reason,"INVOICE_CHANGED");
  for(const [bill,reason] of [["ci-inactive-cashier","CASHIER_INACTIVE"],["ci-posting-fault","POSTING_ERROR"]]){
    await runInHospital(hA,()=>prisma.invoice.create({data:{id:bill,invoiceNo:"CI-"+bill,patientId,totalAmount:"123.45",
      netAmount:"123.45",balanceDue:"123.45",paymentType:"OUT_OF_POCKET",status:"ISSUED"}}));
    await start(cashier,bill);
    const ref=checkoutRefs.at(-1),id=ref.slice(9);
    const raw=event("PAYSTACK",id,mockResults.get(ref).tx);
    const active=isActive=>runInHospital(hA,()=>prisma.user.update({where:{id:cashier},data:{isActive}}));
    if(reason==="CASHIER_INACTIVE")await active(false);
    assert.equal(await send(a,raw),200);
    assert.deepEqual(await readHold(id),{hold_reason:reason,payment_id:null});
    await active(true);
    assert.equal(await send(a,raw),200);
    assert.equal(await runInHospital(hA,()=>prisma.payment.count({where:{invoiceId:bill}})),0);
    assert.equal(await retry(hA,id),false);
  }
  const {resolvePilotOrder}=require(root+"services/cloudPilotResolution");
  const close=(hospital,outcome)=>runInHospital(hospital,()=>prisma.$transaction(tx=>resolvePilotOrder(tx,changedId,actor,outcome)));
  await assert.rejects(start(cashier,changedBill),{status:409});
  assert.equal(await close(hB,"REFUNDED"),false);
  assert.equal(await close(hA,"CANCELLED"),false);
  assert.equal(await close(hA,"MANUAL_POST"),false);
  assert.equal(await close(hA,"REFUNDED"),true);
  assert.equal(await close(hA,"REFUNDED"),false);
  assert.equal(await start(cashier,changedBill),link);
  assert.equal(await send(a,changedEvent),200);
  assert.equal(await runInHospital(hA,()=>prisma.payment.count({where:{invoiceId:changedBill}})),0);
  // H1. Signed Paystack collection, separate request and approval, one compensating payment.
  const returnBill=randomUUID(),requester=randomUUID(),returnIntent=await intent(a,"INVOICE",900);
  a.endpoint=randomUUID(); // A revoked endpoint stays unavailable, including in the local negative cache.
  await runInHospital(hA,async()=>{
    const encrypted=encryptMerchantSecret(key,hA,a.provider,marker(a.secret),"webhook");
    await prisma.$executeRaw`UPDATE cloud_core.horama_merchant_connections SET webhook_endpoint_id=${a.endpoint}::uuid,
      webhook_hospital_code=${a.code},webhook_encrypted_secret=${encrypted},webhook_configured_at=now() WHERE provider='PAYSTACK'`;
    await prisma.user.create({data:{id:requester,staffId:requester,email:requester+"@example.test",
      passwordHash:"DISABLED",firstName:"Fictional",lastName:"Finance",role:"ACCOUNTANT",isActive:true}});
    await prisma.invoice.create({data:{id:returnBill,invoiceNo:"CI-"+returnBill,patientId,totalAmount:"123.45",
      netAmount:"123.45",balanceDue:"123.45",paymentType:"OUT_OF_POCKET",status:"ISSUED"}});
    await prisma.$executeRaw`INSERT INTO cloud_core.horama_pilot_orders(intent_id,invoice_id,patient_id,cashier_id,expected_balance)
      VALUES(${returnIntent}::uuid,${returnBill},${patientId},${cashier},123.45)`;
  });
  assert.equal(await send(a,event("PAYSTACK",returnIntent,900)),200);
  await runInHospital(hA,async()=>{
    const {requestReturn,decideReturn}=require(root+"services/cloudMerchantReturns");
    const {checkSettlement}=require(root+"services/cloudMerchantReturns");
    assert.equal((await checkSettlement(returnIntent,requester,"81",async()=>{})).netKobo,12220);
    const q=await prisma.$transaction(tx=>requestReturn(tx,returnIntent,requester,"REVERSAL","901",12345));
    const approve=who=>decideReturn(q.id,who,true,async()=>{});
    await assert.rejects(approve(requester));
    assert.equal((await approve(actor)).approved,true);
    await assert.rejects(approve(actor));
    const bill=await prisma.invoice.findUniqueOrThrow({where:{id:returnBill},include:{payments:true}});
    assert.equal(bill.payments.length,2);
    assert.equal(bill.balanceDue.toFixed(2),"123.45");
    assert.equal(bill.paidAmount.toFixed(2),"0.00");
    assert.equal(bill.isClearedToQueue,false);
    assert.equal(bill.status,"ISSUED");
  });
  // L9. A late signed receipt is refunded against the cancelled order only.
  const lateIntent=await intent(a,"INVOICE",902);
  await runInHospital(hA,()=>prisma.$executeRaw`INSERT INTO cloud_core.horama_pilot_orders
    (intent_id,invoice_id,patient_id,cashier_id,expected_balance,resolution,resolved_by,resolved_at)
    VALUES(${lateIntent}::uuid,${returnBill},${patientId},${cashier},123.45,'CANCELLED',${actor},now())`);
  const snapshot=await clinicalSnapshot(hA);
  assert.equal(await send(a,event("PAYSTACK",lateIntent,902)),200);
  await runInHospital(hA,async()=>{
    const {requestReturn,decideReturn}=require(root+"services/cloudMerchantReturns");
    const q=await prisma.$transaction(tx=>requestReturn(tx,lateIntent,requester,"REFUND","903",12345));
    assert.equal((await decideReturn(q.id,actor,true,async()=>{})).approved,true);
  });
  assert.deepEqual(await clinicalSnapshot(hA),snapshot);
  // L17/L18. A partial credit reopens only its amount and is not an added charge.
  await runInHospital(hA,async()=>{
    const {requestReturn,decideReturn}=require(root+"services/cloudMerchantReturns");
    const q=await prisma.$transaction(tx=>requestReturn(tx,orderId,requester,"REFUND","904",4000));
    assert.equal((await decideReturn(q.id,actor,true,async()=>{})).approved,true);
    const bill=await prisma.invoice.findUniqueOrThrow({where:{id:testBill},include:{payments:true}});
    assert.equal(bill.status,"PARTIAL");
    assert.equal(bill.paidAmount.toFixed(2),"83.45");
    assert.equal(bill.balanceDue.toFixed(2),"40.00");
    assert.equal(bill.hasUnclearedAddition,false);
    assert.equal(bill.isClearedToQueue,false);
    assert.equal(bill.payments.length,2);
    const credit=bill.payments.find(p=>p.amount.toFixed(2)==="-40.00");
    assert.equal(credit.processedById,actor);
    assert.match(credit.receiptNo,/^CREDIT-/);
  });
  // Exercise both budgets after the functional checks. No additional provider call.
  const initialCalls=providerCalls,unknown={...f,endpoint:randomUUID()};
  // M1a: all requests use the same socket peer. Railway supplies the true address.
  // The noisy sender need not know any real endpoint to consume its own IP limit.
  const priorEnvironment=process.env.RAILWAY_ENVIRONMENT_ID;
  process.env.RAILWAY_ENVIRONMENT_ID="fictional-railway";
  try{
    const noisy="192.0.2.10",quiet="192.0.2.11",shared="192.0.2.12";
    const junk=async i=>(await httpFetch(base+"junk/not-a-provider/not-an-id",{
      method:"POST",headers:{"X-Real-IP":noisy,"X-Forwarded-For":"198.51.100."+i}
    })).status;
    for(let i=1;i<=180;i++)assert.equal(await junk(i),404);
    const delivery=ip=>send(f,fraw,{...signature(f.provider,fraw,f.secret),
      "X-Real-IP":ip,"X-Forwarded-For":quiet});
    assert.equal(await delivery(noisy),429);
    assert.equal(await delivery(quiet),200);
    // Exhaust just the shared counter as if another replica had handled the traffic.
    const {allowMerchantWebhook:allow}=require(root+"lib/prisma");
    for(let i=0;i<180;i++)await allow(shared,randomUUID());
    assert.equal(await delivery(shared),429);
    assert.equal(await delivery(quiet),200);
    assert.equal(providerCalls,initialCalls);
  }finally{
    if(priorEnvironment===undefined)delete process.env.RAILWAY_ENVIRONMENT_ID;
    else process.env.RAILWAY_ENVIRONMENT_ID=priorEnvironment;
  }
  const bad={"verif-hash":"invalid"};
  for(let i=0;i<60;i++)assert.equal(await send(unknown,fraw,i%2?bad:undefined),404);
  assert.equal(await send(unknown,fraw),429);
  assert.equal(await send(f,fraw,bad),401);
  let limited=false;
  for(let i=0;i<61;i++){
    const status=await send(f,fraw,bad);
    if(status===429){limited=true;break;}
    assert.equal(status,401);
  }
  assert(limited);
  assert.equal(await send(f,fraw),429);
  assert.equal(await send({...f,endpoint:randomUUID()},fraw),404);
  for(let i=0;i<65;i++){
    const status=await send({...f,endpoint:randomUUID()},fraw);
    if(status===429)break;
    assert.equal(status,404);
  }
  assert.equal(await send({...f,endpoint:randomUUID()},fraw),429);
  assert.equal(providerCalls,initialCalls);
  const {allowMerchantWebhook}=require(root+"lib/prisma");
  const fresh=randomUUID();
  for(let i=0;i<60;i++)await allowMerchantWebhook("test-replica-a",fresh);
  assert.equal(await allowMerchantWebhook("test-replica-b",fresh),false);
  console.log("PASS disposable verified invoice posting, underpayment hold, replay and partial clearance");
 }finally{server.close();global.fetch=httpFetch;}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
