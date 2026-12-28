// Offline only. Uses ephemeral synthetic input and injected provider responses.
const ts=require("typescript"),fs=require("node:fs"),crypto=require("node:crypto"),assert=require("node:assert/strict");
function service(name,imports={},path="services/cloudMerchant"+name){
  const src=fs.readFileSync("packages/emr-backend/src/"+path+".ts","utf8");
  const out={};
  new Function("require","exports",ts.transpileModule(src,{compilerOptions:{esModuleInterop:true,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id=>imports[id]||require(id),out);
  return out;
}
async function test(){
  const c=service("Credentials"),w=service("Webhook"),p=service("Checkout");
  const provider="PAYSTACK",proof="FICTIONAL-PROOF",key="sk_test_"+crypto.randomBytes(20).toString("hex");
  delete process.env.CLOUD_AUTO_PILOT;
  assert.throws(()=>c.validateCredential(provider,key,proof));
  process.env.CLOUD_AUTO_PILOT="on";
  assert.throws(()=>c.validateCredential(provider,key,proof));
  assert.throws(()=>c.validateCredential(provider,key.replace("test","live"),proof,true));
  const stored=c.serializeMerchantCredential(provider,key,proof,true);
  const intent={reference:"ZAK-TEST-"+crypto.randomUUID(),amountKobo:12345};
  const data={domain:"test",currency:"NGN",reference:intent.reference,status:"success",amount:12345,id:123};
  const raw=Buffer.from(JSON.stringify({event:"charge.success",data}));
  const paystack=crypto.createHmac("sha512",key).update(raw).digest("hex");
  assert(!w.verifyWebhookSignature(provider,raw,{paystack},key));
  assert(w.verifyWebhookSignature(provider,raw,{paystack},key,undefined,true));
  assert(!w.verifyWebhookSignature(provider,Buffer.concat([raw,Buffer.from(" ")]),{paystack},key,undefined,true));
  assert(!w.verifyWebhookSignature(provider,raw,{},key,undefined,true));
  assert.equal(w.readSandboxWebhookEvent(provider,raw).transactionId,"123");
  const router=service("",{
    "../services/merchantWebhookAddress":service("",{},"services/merchantWebhookAddress"),
    "../services/cloudMerchantCheckout":p,"../services/cloudMerchantWebhook":w,
    "../lib/prisma":{allowMerchantWebhook:async()=>true}
  },"controllers/cloudMerchantWebhookRouter");
  const app=require("express")();
  let calls=0;
  app.use(router.createSandboxMerchantWebhookRouter({
    enabled:()=>true,resolveHospital:async()=>({id:"fictional"}),runInHospital:(_,fn)=>fn(),
    readSecret:async()=>({paystackTest:key}),allowed:async()=>true,reconcile:async event=>{
      assert.equal(event.intentId,intent.reference.slice(9));calls++;return {state:"VERIFIED"};
    }
  }));
  const server=app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  try{
    const url="http://127.0.0.1:"+server.address().port+"/payment-pilot-a/PAYSTACK/"+crypto.randomUUID();
    const post=async(headers,body=raw)=>(await fetch(url,{method:"POST",headers:{"content-type":"application/json",...headers},body})).status;
    assert.equal(await post({"paystack-signature":paystack}),401);
    assert.equal(await post({"x-paystack-signature":paystack},raw.toString()+" "),401);
    assert.equal(await post({"x-paystack-signature":paystack}),200);
    assert.equal(calls,1);
  }finally{server.close()}
  const original={...data,reference:proof};
  const mock=(url)=>Promise.resolve(Response.json({status:true,data:url.endsWith(proof)?original:data}));
  await c.proveSandboxConnection(provider,key,proof,mock,true);
  const verify=()=>p.verifySandboxCheckout(provider,stored,intent,null,mock,true);
  assert.deepEqual(await verify(),{state:"VERIFIED",transactionId:"123"});
  for(const [field,value] of Object.entries({domain:"live",currency:"USD",amount:100,reference:proof,status:"failed"})){
    const prev=data[field];data[field]=value;
    assert.notEqual((await verify()).state,"VERIFIED");
    data[field]=prev;
  }
  console.log("PASS TEST-only connection, raw signature, event and independent verification checks");
}
test().catch(e=>{console.error(e.name,e.stack.split("\n").filter(l=>l.includes("automatic-test.cjs")));process.exitCode=1});
