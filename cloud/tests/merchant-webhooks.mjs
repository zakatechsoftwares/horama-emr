import test from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomBytes} from "node:crypto";
import {verifyWebhookSignature,readSandboxWebhookEvent,validateWebhookSecret,webhookOrigin,monnifyWebhookSecret} from "../../packages/emr-backend/src/services/cloudMerchantWebhook.ts";
import {encryptMerchantSecret,decryptMerchantSecret} from "../../packages/emr-backend/src/services/cloudMerchantCredentials.ts";

const id="20000000-0000-4000-8000-000000000001",ref="ZAK-TEST-"+id,now=1797523200;
const paySecret="whsec_fictional_webhook_secret_012345",flwSecret="fictional_flutterwave_webhook_hash_123456",mnSecret="fictional_monnify_secret";
const payRaw=Buffer.from(JSON.stringify({event:"charge.success",data:{domain:"test",status:"success",currency:"NGN",reference:ref,id:100}}));
const flwRaw=Buffer.from(JSON.stringify({event:"charge.completed",data:{status:"successful",currency:"NGN",tx_ref:ref,id:200}}));
const mnRaw=Buffer.from(JSON.stringify({eventType:"SUCCESSFUL_TRANSACTION",eventData:{paymentReference:ref,paymentStatus:"PAID",currency:"NGN",transactionReference:"MNFY|TEST|300"}}));
const hex=(s,b)=>createHmac("sha512",s).update(b).digest("hex");
const payHeader=(raw,t=now)=>`t=${t},v1=whk_fictional:${hex(paySecret,Buffer.concat([Buffer.from(t+"."),raw]))}`;
test("Paystack signing secret verifies raw body, key rotation entries and 300-second timestamp",()=>{
 const header=payHeader(payRaw);
 assert(verifyWebhookSignature("PAYSTACK",payRaw,{paystack:header},paySecret,now));
 assert(verifyWebhookSignature("PAYSTACK",payRaw,{paystack:header+",v1=whk_old:"+"0".repeat(128)},paySecret,now));
 for(const bad of [header+",t="+now,payHeader(payRaw,now-301),payHeader(payRaw,now+301),"v1=whk_x:"+"0".repeat(128),header.replace(/.$/,"z")])
  assert(!verifyWebhookSignature("PAYSTACK",payRaw,{paystack:bad},paySecret,now));
 assert(!verifyWebhookSignature("PAYSTACK",Buffer.concat([payRaw,Buffer.from(" ")]),{paystack:header},paySecret,now));
 assert(!verifyWebhookSignature("PAYSTACK",payRaw,{paystack:header},"sk_test_fictional",now));
 assert(!verifyWebhookSignature("PAYSTACK",payRaw,{},paySecret,now));
});
test("Flutterwave V3 matches only the configured test hash; no body authenticity claim",()=>{
 assert(verifyWebhookSignature("FLUTTERWAVE",flwRaw,{flutterwave:flwSecret},flwSecret));
 assert(!verifyWebhookSignature("FLUTTERWAVE",flwRaw,{flutterwave:"x"},flwSecret));
 assert(!validateWebhookSecret("FLUTTERWAVE","short"));
});
test("Monnify uses HMAC SHA512 with existing sandbox secret, not concatenated hash",()=>{
 assert(verifyWebhookSignature("MONNIFY",mnRaw,{monnify:hex(mnSecret,mnRaw)},mnSecret));
 assert(!verifyWebhookSignature("MONNIFY",Buffer.concat([mnRaw,Buffer.from(" ")]),{monnify:hex(mnSecret,mnRaw)},mnSecret));
 assert(!verifyWebhookSignature("MONNIFY",mnRaw,{monnify:"a".repeat(128)},mnSecret));
 assert.equal(monnifyWebhookSecret(JSON.stringify({apiKey:"MK_TEST_FICTIONAL",secretKey:mnSecret})),mnSecret);
 assert.equal(monnifyWebhookSecret(JSON.stringify({apiKey:"MK_LIVE_FICTIONAL",secretKey:mnSecret})),null);
});
test("only successful fictional NGN payment events provide lookup hints; never amounts or clinical data",()=>{
 assert.deepEqual(readSandboxWebhookEvent("PAYSTACK",payRaw),{intentId:id,transactionId:"100"});
 assert.deepEqual(readSandboxWebhookEvent("FLUTTERWAVE",flwRaw),{intentId:id,transactionId:"200"});
 assert.deepEqual(readSandboxWebhookEvent("MONNIFY",mnRaw),{intentId:id,transactionId:"MNFY|TEST|300"});
 for(const changed of [
  {domain:"live"},{reference:"REAL-1000"},{currency:"USD"},{status:"failed"},{id:null}
 ]){
  const e=JSON.parse(payRaw);Object.assign(e.data,changed);assert.equal(readSandboxWebhookEvent("PAYSTACK",Buffer.from(JSON.stringify(e))),null);
 }
 assert.equal(readSandboxWebhookEvent("MONNIFY",Buffer.from('{"eventType":"SUCCESSFUL_DISBURSEMENT"}')),null);
 assert.equal(readSandboxWebhookEvent("FLUTTERWAVE",Buffer.from("not-json")),null);
});
test("webhook encryption is bound to hospital, provider and purpose, not interchangeable with collection credential",()=>{
 const k=randomBytes(32),h="10000000-0000-4000-8000-000000000001",h2="10000000-0000-4000-8000-000000000002";
 const envelope=encryptMerchantSecret(k,h,"PAYSTACK",paySecret,"webhook");
 assert.equal(decryptMerchantSecret(k,h,"PAYSTACK",envelope,"webhook"),paySecret);
 assert.throws(()=>decryptMerchantSecret(k,h,"PAYSTACK",envelope));
 assert.throws(()=>decryptMerchantSecret(k,h2,"PAYSTACK",envelope,"webhook"));
 assert.throws(()=>decryptMerchantSecret(k,h,"FLUTTERWAVE",envelope,"webhook"));
});
test("webhook origin must be a trusted HTTPS origin only; oversized bodies fail closed",()=>{
 assert.equal(webhookOrigin("https://sandbox.example.test"),"https://sandbox.example.test");
 for(const u of ["http://sandbox.example.test","https://sandbox.example.test/query","https://user:pw@example.test","https://example.test/?foo=bar","https://example.test/#x"])
  assert.equal(webhookOrigin(u),null);
 assert(!verifyWebhookSignature("FLUTTERWAVE",Buffer.alloc(65537),{flutterwave:flwSecret},flwSecret));
});

import {webhookAddress} from "../../packages/emr-backend/src/services/merchantWebhookAddress.ts";
test("M1a uses one Railway edge address and ignores direct client headers",()=>{
  assert.equal(webhookAddress("127.0.0.1","192.0.2.2",false),"127.0.0.1");
  assert.equal(webhookAddress("10.0.0.1","192.0.2.2",true),"192.0.2.2");
  assert.equal(webhookAddress("10.0.0.1","2001:0db8:0:0:0:0:0:1",true),"2001:db8:0:0::/64");
  assert.equal(webhookAddress("2001:db8::ffff",undefined,false),"2001:db8:0:0::/64");
  assert.equal(webhookAddress("::ffff:192.0.2.1",undefined,false),"192.0.2.1");
  assert.notEqual(webhookAddress("2001:db8:0:1::",undefined,false),"2001:db8:0:0::/64");
  for(const invalid of [undefined,"","192.0.2.1, 192.0.2.2","bad","fe80::1%eth0"])
    assert.equal(webhookAddress("10.0.0.1",invalid,true),"unknown");
});
