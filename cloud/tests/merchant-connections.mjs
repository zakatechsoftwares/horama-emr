import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { merchantEncryptionKey, encryptMerchantSecret, decryptMerchantSecret, proveSandboxConnection } from "../../packages/emr-backend/src/services/cloudMerchantCredentials.ts";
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
