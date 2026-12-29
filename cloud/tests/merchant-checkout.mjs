import test from "node:test";
import assert from "node:assert/strict";
import {initializeSandboxCheckout,verifySandboxCheckout,sandboxCheckoutConfig,sandboxAmount,nairaToKobo,sandboxReference} from "../../packages/emr-backend/src/services/cloudMerchantCheckout.ts";
import {serializeMerchantCredential} from "../../packages/emr-backend/src/services/cloudMerchantCredentials.ts";

const reference=sandboxReference("10000000-0000-4000-8000-000000000001");
const intent={reference,amountKobo:12345};
const config={email:"fixture@example.test",redirect:"https://sandbox.example.test/return"};
const restricted="rk_fictional_0123456789";
const proofReference="fixture-reference";
const paystackCredential=serializeMerchantCredential("PAYSTACK",restricted,proofReference);
const flutterwaveCredential="FLWSECK_TEST-fictional_12345";
const monnifyCredential=JSON.stringify({apiKey:"MK_TEST_FICTIONAL",secretKey:"fictional_secret_12345",contractCode:"123456789"});
const paystackProof={status:true,data:{domain:"test",reference:proofReference,status:"success",currency:"NGN"}};
const monnifyAuth={requestSuccessful:true,responseCode:"0",responseBody:{accessToken:"fictional_Bearer_token"}};
const payloads=(items,checks=[])=>{
 let i=0;
 return async (url,opts)=>{
  assert(i<items.length,"Unexpected provider call");
  assert.equal(opts.redirect,"error");assert(opts.signal);
  checks[i]?.(url,opts);
  return new Response(JSON.stringify(items[i++]));
 };
};
test("amount parser uses exact minor units, no rounding or ambiguous values",()=>{
 assert.equal(sandboxAmount("100.01"),10001);assert.equal(sandboxAmount("10000"),1000000);
 for(const bad of [100,"100.001","1e2","10001","99.99","-100","100garbage","NaN","100."," 100","Infinity"]) assert.equal(sandboxAmount(bad),null);
 assert.equal(nairaToKobo(123.45),12345);assert.equal(nairaToKobo("123.4"),12340);
});
test("trusted checkout config cannot be supplied as a URL with credentials, query or insecure scheme",()=>{
 assert.deepEqual(sandboxCheckoutConfig(config.email,config.redirect),config);
 for(const url of ["http://example.com","https://user:pw@example.com","https://example.com/?x=1","https://example.com/#fragment"]) assert.equal(sandboxCheckoutConfig(config.email,url),null);
});
test("Paystack re-proves restricted key test domain; initializes exact kobo and returns allowed hosted URL",async()=>{
 const result=await initializeSandboxCheckout("PAYSTACK",paystackCredential,intent,config,payloads([paystackProof,{status:true,data:{reference,authorization_url:"https://checkout.paystack.com/fictional"}}],[
 (url,opts)=>{assert.equal(url,"https://api.paystack.co/transaction/verify/"+proofReference);assert.equal(opts.method,"GET");assert.equal(opts.headers.Authorization,"Bearer "+restricted);},
 (url,opts)=>{assert.equal(url,"https://api.paystack.co/transaction/initialize");const body=JSON.parse(opts.body);assert.equal(body.amount,"12345");assert.equal(body.reference,reference);assert.equal(body.email,config.email);assert.deepEqual(body.channels,["card"]);}
 ]));
 assert.equal(result.url,"https://checkout.paystack.com/fictional");
});
test("Paystack refuses old key-only envelope, master key, live proof or foreign checkout URL",async()=>{
 const never=()=>assert.fail("provider must not be called");
 await assert.rejects(initializeSandboxCheckout("PAYSTACK",restricted,intent,config,never));
 await assert.rejects(initializeSandboxCheckout("PAYSTACK",JSON.stringify({key:"sk_live_123456789",proofReference}),intent,config,never));
 let calls=0;
 await assert.rejects(initializeSandboxCheckout("PAYSTACK",paystackCredential,intent,config,async()=>{calls++;return new Response(JSON.stringify({...paystackProof,data:{...paystackProof.data,domain:"live"}}));}));
 assert.equal(calls,1);
 for(const url of ["https://checkout.paystack.com.attacker.test/","https://attacker.test@checkout.paystack.com/","http://checkout.paystack.com/"])
  await assert.rejects(initializeSandboxCheckout("PAYSTACK",paystackCredential,intent,config,payloads([paystackProof,{status:true,data:{reference,authorization_url:url}}])));
});
test("Flutterwave checkout requires test key, correct amount/redirect, allowlisted host",async()=>{
 const r=await initializeSandboxCheckout("FLUTTERWAVE",flutterwaveCredential,intent,config,payloads([{status:"success",data:{link:"https://checkout.flutterwave.com/v3/hosted/test"}}],[
 (url,opts)=>{assert.equal(url,"https://api.flutterwave.com/v3/payments");assert.equal(opts.headers.Authorization,"Bearer "+flutterwaveCredential);const b=JSON.parse(opts.body);assert.equal(b.amount,123.45);assert.equal(b.tx_ref,reference);assert.equal(b.redirect_url,config.redirect);assert.equal(b.customer.email,config.email);}
 ]));
 assert.match(r.url,/^https:\/\/checkout\.flutterwave\.com\//);
 await assert.rejects(initializeSandboxCheckout("FLUTTERWAVE","FLWSECK-LIVE-fictional",intent,config,()=>assert.fail("live key")));
});
test("Monnify initializes only on sandbox origin using saved test contract and validates response identity",async()=>{
 const data={requestSuccessful:true,responseCode:"0",responseBody:{paymentReference:reference,transactionReference:"MNFY|123|456",checkoutUrl:"https://sandbox.sdk.monnify.com/checkout/MNFY%7C123%7C456",apiKey:"MK_TEST_FICTIONAL"}};
 const r=await initializeSandboxCheckout("MONNIFY",monnifyCredential,intent,config,payloads([monnifyAuth,data],[
 (url,opts)=>assert.equal(url,"https://sandbox.monnify.com/api/v1/auth/login"),
 (url,opts)=>{assert.equal(url,"https://sandbox.monnify.com/api/v1/merchant/transactions/init-transaction");const b=JSON.parse(opts.body);assert.equal(b.contractCode,"123456789");assert.equal(b.paymentReference,reference);assert.equal(b.amount,123.45);}
 ]));
 assert.equal(r.transactionId,"MNFY|123|456");
 await assert.rejects(initializeSandboxCheckout("MONNIFY",monnifyCredential,intent,config,payloads([monnifyAuth,{...data,responseBody:{...data.responseBody,apiKey:"MK_TEST_DIFFERENT"}}])));
 await assert.rejects(initializeSandboxCheckout("MONNIFY",monnifyCredential,intent,config,payloads([monnifyAuth,{...data,responseBody:{...data.responseBody,checkoutUrl:"https://sdk.monnify.com/checkout/live"}}])));
});
test("Paystack reconciliation denies mismatched currency, live domain, reference, overpayment, underpayment",async()=>{
 const valid={domain:"test",reference,status:"success",currency:"NGN",amount:12345,id:1234};
 const verify=d=>verifySandboxCheckout("PAYSTACK",paystackCredential,intent,null,payloads([paystackProof,{status:true,data:d}]));
 assert.deepEqual(await verify(valid),{state:"VERIFIED",transactionId:"1234"});
 for(const change of [{domain:"live"},{reference:"other"},{currency:"USD"},{amount:12344},{amount:12346},{id:null}]) assert.equal((await verify({...valid,...change})).state,"REVIEW");
 assert.equal((await verify({...valid,status:"failed"})).state,"PENDING");
});
test("Flutterwave checks both amount and actual charged amount with exact NGN/reference/status",async()=>{
 const valid={tx_ref:reference,status:"successful",currency:"NGN",amount:123.45,charged_amount:123.45,id:1234};
 const verify=d=>verifySandboxCheckout("FLUTTERWAVE",flutterwaveCredential,intent,null,payloads([{status:"success",data:d}]));
 assert.deepEqual(await verify(valid),{state:"VERIFIED",transactionId:"1234"});
 for(const change of [{currency:"USD"},{tx_ref:"other"},{amount:123.44},{charged_amount:123.46},{charged_amount:undefined},{id:null}]) assert.equal((await verify({...valid,...change})).state,"REVIEW");
 assert.equal((await verify({...valid,status:"pending"})).state,"PENDING");
});
test("Monnify requires initialized transaction ID, exact actual NGN paid and payable amount",async()=>{
 const valid={paymentReference:reference,paymentStatus:"PAID",currencyCode:"NGN",amountPaid:"123.45",totalPayable:123.45,transactionReference:"MNFY|123|456"};
 const verify=(d,id="MNFY|123|456")=>verifySandboxCheckout("MONNIFY",monnifyCredential,intent,id,payloads([monnifyAuth,{requestSuccessful:true,responseCode:"0",responseBody:d}]));
 assert.deepEqual(await verify(valid),{state:"VERIFIED",transactionId:"MNFY|123|456"});
 for(const change of [{currencyCode:"USD"},{paymentReference:"other"},{amountPaid:"123.44"},{totalPayable:123.46},{transactionReference:"MNFY|other"}]) assert.equal((await verify({...valid,...change})).state,"REVIEW");
 assert.equal((await verify(valid,null)).state,"REVIEW");
 assert.equal((await verify({...valid,paymentStatus:"PENDING"})).state,"PENDING");
});
test("Moniepoint terminal purchase never called by hosted checkout; non-test refs and payloads fail closed",async()=>{
 const never=()=>assert.fail("network should not be called");
 await assert.rejects(initializeSandboxCheckout("MONIEPOINT_POS","fictional",intent,config,never));
 await assert.rejects(initializeSandboxCheckout("PAYSTACK",paystackCredential,{...intent,reference:"real-invoice"},config,never));
 await assert.rejects(verifySandboxCheckout("FLUTTERWAVE",flutterwaveCredential,{...intent,amountKobo:1},null,never));
});
test("provider rejection is sanitized; credentials and upstream payload not exposed",async()=>{
 await assert.rejects(initializeSandboxCheckout("FLUTTERWAVE",flutterwaveCredential,intent,config,async()=>{throw Error(flutterwaveCredential)}),e=>!e.message.includes(flutterwaveCredential));
});

import {verifyPaystackRefund} from "../../packages/emr-backend/src/services/cloudMerchantCheckout.ts";
test("H1 exact processed test refund only",async()=>{
 const data={domain:"test",status:"processed",amount:12345,currency:"NGN",id:77,transaction:{id:90}};
 const check=changes=>verifyPaystackRefund(paystackCredential,"77","90",12345,payloads([paystackProof,{status:true,data:{...data,...changes}}]));
 assert.equal(await check({}),true);
 for(const invalid of [{domain:"live"},{status:"pending"},{amount:12346},{id:78},{transaction:91},{currency:"USD"}])await assert.rejects(check(invalid));
});

import {paystackSettlement} from "../../packages/emr-backend/src/services/cloudMerchantCheckout.ts";
test("H1 settlement requires the provider batch and an exact transaction report",async()=>{
 const common={currency:"NGN",domain:"test",status:"success"};
 const check=(batch={},item={})=>paystackSettlement(paystackCredential,"11","90",reference,12345,payloads([
   paystackProof,{status:true,data:[{...common,id:11,total_processed:12345,total_processed_count:1,total_amount:12245,total_fees:100,...batch}]},
   paystackProof,{status:true,meta:{total:1},data:[{...common,id:90,reference,amount:12345,fees:100,...item}]}
 ]));
 assert.equal((await check()).netKobo,12245);
 for(const change of [{domain:"live"},{total_amount:0},{total_processed_count:2}])await assert.rejects(check(change));
 for(const change of [{reference:"other"},{id:91},{fees:99}])await assert.rejects(check({},change));
});
