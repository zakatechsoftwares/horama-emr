import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { merchantEncryptionKey, encryptMerchantSecret, decryptMerchantSecret, proveSandboxConnection, serializeMerchantCredential, providers } from "../../packages/emr-backend/src/services/cloudMerchantCredentials.ts";
const h1="00000000-0000-4000-8000-000000000001",h2="00000000-0000-4000-8000-000000000002";
const key=randomBytes(32), token="rk_fictional_restricted_key", reference="sandbox-ref";
const fake=(data,check=()=>{})=>async(url,opts)=>{check(url,opts);return new Response(JSON.stringify(data));};
const paystack={status:true,data:{domain:"test",reference,status:"success",currency:"NGN"}};
const flw={status:"success",data:{tx_ref:reference,status:"successful",currency:"NGN"}};
const mp={environment:"SANDBOX",authMethod:"API_KEY",scopes:["transaction:read"],businesses:[{id:1,businessName:"Fictional Hospital"}]};
test("only a dedicated valid 32 byte key is accepted",()=>{
 assert.equal(merchantEncryptionKey("bad"),null);assert.deepEqual(merchantEncryptionKey(key.toString("hex")),key);
});
test("authenticated encryption binds credential to exact hospital, provider and key",()=>{
 const cipher=encryptMerchantSecret(key,h1,"PAYSTACK",token);
 assert(!cipher.includes(token));assert.equal(decryptMerchantSecret(key,h1,"PAYSTACK",cipher),token);
 assert.notEqual(cipher,encryptMerchantSecret(key,h1,"PAYSTACK",token));
 for(const [k,h,p] of [[key,h2,"PAYSTACK"],[key,h1,"FLUTTERWAVE"],[randomBytes(32),h1,"PAYSTACK"]])
  assert.throws(()=>decryptMerchantSecret(k,h,p,cipher));
 const parts=cipher.split(".");parts[2]=randomBytes(16).toString("base64url");assert.throws(()=>decryptMerchantSecret(key,h1,"PAYSTACK",parts.join(".")));
});
test("Paystack verifies only a restricted test transaction, fixed host, no redirects",async()=>{
 assert.deepEqual(await proveSandboxConnection("PAYSTACK",token,reference,fake(paystack,(url,o)=>{
  assert.equal(url,"https://api.paystack.co/transaction/verify/sandbox-ref");
  assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.headers.Authorization,"Bearer "+token);
 })),{verified:true,environment:"SANDBOX"});
 for(const bad of [{...paystack.data,domain:"live"},{...paystack.data,reference:"wrong"},{...paystack.data,status:"failed"},{...paystack.data,currency:"USD"}])
  await assert.rejects(proveSandboxConnection("PAYSTACK",token,reference,fake({status:true,data:bad})));
 await assert.rejects(proveSandboxConnection("PAYSTACK","sk_live_example_0123",reference,()=>assert.fail("must not call provider")));
 await assert.rejects(proveSandboxConnection("PAYSTACK",token,"../../transfers",()=>assert.fail("must not call provider")));
});
test("Flutterwave rejects live keys before network; verifies the expected test reference",async()=>{
 const t="FLWSECK_TEST-fictional-X";
 assert.equal((await proveSandboxConnection("FLUTTERWAVE",t,reference,fake(flw,(u,o)=>{
  assert.equal(u,"https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=sandbox-ref");assert.equal(o.method,"GET");
 }))).verified,true);
 await assert.rejects(proveSandboxConnection("FLUTTERWAVE","FLWSECK-live-123456",reference,()=>assert.fail("must not call provider")));
 await assert.rejects(proveSandboxConnection("FLUTTERWAVE",t,reference,fake({...flw,data:{...flw.data,tx_ref:"wrong"}})));
});
test("Moniepoint introspection rejects live, excessive privileges and multi-business keys",async()=>{
 assert.equal((await proveSandboxConnection("MONIEPOINT_POS","fictional_POS_key",null,fake(mp,(u,o)=>{assert.equal(u,"https://api.pos.moniepoint.com/v1/introspect");assert.equal(o.method,"GET");}))).verified,true);
 for(const invalid of [{...mp,environment:"LIVE"},{...mp,scopes:["transaction:read","transfer:write"]},{...mp,scopes:[]},{...mp,businesses:[...mp.businesses,{id:2,businessName:"Other"}]}])
  await assert.rejects(proveSandboxConnection("MONIEPOINT_POS","fictional_POS_key",null,fake(invalid)));
});
test("bad provider response does not disclose raw text or credentials",async()=>{
 await assert.rejects(proveSandboxConnection("PAYSTACK",token,reference,async()=>new Response(token,{status:401})),err=>!err.message.includes(token));
 await assert.rejects(proveSandboxConnection("PAYSTACK",token,reference,async()=>{throw Error(token)}),err=>!err.message.includes(token));
});



const monnifyTest={apiKey:"MK_TEST_FICTIONAL",secretKey:"fictional_sandbox_secret",contractCode:"1234567890"};
const monnifyLogin={requestSuccessful:true,responseCode:"0",responseBody:{accessToken:"fictional_bearer"}};
const monnifyTransaction={requestSuccessful:true,responseCode:"0",responseBody:{paymentReference:reference,paymentStatus:"PAID",currencyCode:"NGN"}};
test("Monnify is an independent fourth sandbox provider; bundle encrypted and tenant/provider-bound",()=>{
 assert.deepEqual(providers,["PAYSTACK","FLUTTERWAVE","MONIEPOINT_POS","MONNIFY"]);
 const serialized=serializeMerchantCredential("MONNIFY",monnifyTest,reference);
 const encrypted=encryptMerchantSecret(key,h1,"MONNIFY",serialized);
 assert(!encrypted.includes(monnifyTest.secretKey));
 assert.deepEqual(JSON.parse(decryptMerchantSecret(key,h1,"MONNIFY",encrypted)),monnifyTest);
 assert.throws(()=>decryptMerchantSecret(key,h2,"MONNIFY",encrypted));
 assert.throws(()=>decryptMerchantSecret(key,h1,"MONIEPOINT_POS",encrypted));
});
test("Monnify uses only sandbox login followed by read-only verification",async()=>{
 let calls=0;
 const result=await proveSandboxConnection("MONNIFY",monnifyTest,reference,async(url,opts)=>{
   assert.equal(opts.redirect,"error");
   calls++;
   if(calls===1){
    assert.equal(url,"https://sandbox.monnify.com/api/v1/auth/login");
    assert.equal(opts.method,"POST");
    assert.equal(opts.headers.Authorization,"Basic "+Buffer.from(monnifyTest.apiKey+":"+monnifyTest.secretKey).toString("base64"));
    return new Response(JSON.stringify(monnifyLogin));
   }
   assert.equal(url,"https://sandbox.monnify.com/api/v2/merchant/transactions/query?paymentReference=sandbox-ref");
   assert.equal(opts.method,"GET");
   assert.equal(opts.headers.Authorization,"Bearer fictional_bearer");
   return new Response(JSON.stringify(monnifyTransaction));
 });
 assert.deepEqual(result,{verified:true,environment:"SANDBOX"});
 assert.equal(calls,2);
});
test("Monnify live/malformed credentials are rejected before network",async()=>{
 for(const input of [{...monnifyTest,apiKey:"MK_PROD_FICTIONAL"},{...monnifyTest,secretKey:"bad"},{...monnifyTest,contractCode:"invalid"},"credential"])
   await assert.rejects(proveSandboxConnection("MONNIFY",input,reference,()=>assert.fail("must not contact provider")));
 await assert.rejects(proveSandboxConnection("MONNIFY",monnifyTest,"../wrong",()=>assert.fail("must not contact provider")));
});
test("Monnify rejects unpaid, foreign-reference, foreign-currency and failed responses without leaking details",async()=>{
 for(const tx of [{...monnifyTransaction.responseBody,paymentStatus:"PENDING"},{...monnifyTransaction.responseBody,paymentReference:"other"},{...monnifyTransaction.responseBody,currencyCode:"USD"}]){
  let calls=0;
  await assert.rejects(proveSandboxConnection("MONNIFY",monnifyTest,reference,async()=>new Response(JSON.stringify(++calls===1?monnifyLogin:{...monnifyTransaction,responseBody:tx}))));
 }
 await assert.rejects(proveSandboxConnection("MONNIFY",monnifyTest,reference,async()=>{throw Error(monnifyTest.secretKey)}),e=>!e.message.includes(monnifyTest.secretKey));
});

import {writeFileSync,rmSync,mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {factorKey} from "../../packages/emr-backend/src/services/cloudMerchantCredentials.ts";
test("H3 historical keys decrypt during rotation only and cannot double as factor keys",()=>{
 const dir=mkdtempSync(tmpdir()+"/rotate-"),file=dir+"/ring",next=randomBytes(32);
 const previous=process.env.CLOUD_MERCHANT_KEY_FILE,oldFactors=process.env.CLOUD_FACTOR_KEY_FILE;
 try{
  const old=encryptMerchantSecret(key,h1,"PAYSTACK",token);
  assert.match(old,/^v2\.[a-f0-9]{24}\./);
  process.env.CLOUD_MERCHANT_KEY_FILE=process.env.CLOUD_FACTOR_KEY_FILE=file;
  writeFileSync(file,JSON.stringify([next,key].map(k=>k.toString("hex"))),{mode:0o600});
  assert.throws(()=>factorKey());
  const updated=encryptMerchantSecret(merchantEncryptionKey(),h1,"PAYSTACK",decryptMerchantSecret(next,h1,"PAYSTACK",old));
  writeFileSync(file,JSON.stringify([next.toString("hex")]));
  assert.throws(()=>decryptMerchantSecret(next,h1,"PAYSTACK",old));
  assert.equal(decryptMerchantSecret(next,h1,"PAYSTACK",updated),token);
 }finally{
  if(previous)process.env.CLOUD_MERCHANT_KEY_FILE=previous;else delete process.env.CLOUD_MERCHANT_KEY_FILE;
  if(oldFactors)process.env.CLOUD_FACTOR_KEY_FILE=oldFactors;else delete process.env.CLOUD_FACTOR_KEY_FILE;
  rmSync(dir,{recursive:true});
 }
});

import {permitsMerchantUse} from "../../packages/emr-backend/src/services/cloudMerchantCredentials.ts";
test("H4 no provider has live scope evidence",async()=>{
 for(const provider of providers){
  assert.equal(permitsMerchantUse(provider,"SANDBOX"),provider==="PAYSTACK");
  for(const env of ["LIVE","PRODUCTION",undefined])assert.equal(permitsMerchantUse(provider,env),false);
 }
 for(const extra of ["transaction:push","webhook:write","webhook:delete"])
   await assert.rejects(proveSandboxConnection("MONIEPOINT_POS",token,null,fake({...mp,scopes:["transaction:read",extra]})));
});
