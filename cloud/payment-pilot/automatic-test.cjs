// Offline only. Uses ephemeral synthetic input and injected provider responses.
const ts=require("typescript"),fs=require("node:fs"),crypto=require("node:crypto"),assert=require("node:assert/strict");
function service(name){
  const src=fs.readFileSync("packages/emr-backend/src/services/cloudMerchant"+name+".ts","utf8");
  const out={};
  new Function("require","exports",ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(require,out);
  return out;
}
async function test(){
  const c=service("Credentials"),w=service("Webhook"),p=service("Checkout");
  const provider="PAYSTACK",proof="FICTIONAL-PROOF",key="sk_test_"+crypto.randomBytes(20).toString("hex");
  delete process.env.CLOUD_AUTO_PILOT;
  assert.throws(()=>c.validateCredential(provider,key,proof));
  process.env.CLOUD_AUTO_PILOT="on";
  assert.throws(()=>c.validateCredential(provider,key.replace("test","live"),proof));
  const stored=c.serializeMerchantCredential(provider,key,proof);
  const intent={reference:"ZAK-TEST-"+crypto.randomUUID(),amountKobo:12345};
  const data={domain:"test",currency:"NGN",reference:intent.reference,status:"success",amount:12345,id:123};
  const raw=Buffer.from(JSON.stringify({event:"charge.success",data}));
  const paystack=crypto.createHmac("sha512",key).update(raw).digest("hex");
  assert(w.verifyWebhookSignature(provider,raw,{paystack},key));
  assert(!w.verifyWebhookSignature(provider,Buffer.concat([raw,Buffer.from(" ")]),{paystack},key));
  assert(!w.verifyWebhookSignature(provider,raw,{},key));
  assert.equal(w.readSandboxWebhookEvent(provider,raw).transactionId,"123");
  const original={...data,reference:proof};
  const mock=(url)=>Promise.resolve(Response.json({status:true,data:url.endsWith(proof)?original:data}));
  await c.proveSandboxConnection(provider,key,proof,mock);
  const verify=()=>p.verifySandboxCheckout(provider,stored,intent,null,mock);
  assert.deepEqual(await verify(),{state:"VERIFIED",transactionId:"123"});
  for(const [field,value] of Object.entries({domain:"live",currency:"USD",amount:100,reference:proof,status:"failed"})){
    const prev=data[field];data[field]=value;
    assert.notEqual((await verify()).state,"VERIFIED");
    data[field]=prev;
  }
  console.log("PASS TEST-only connection, raw signature, event and independent verification checks");
}
test().catch(e=>{console.error(e.name,e.stack.split("\n").filter(l=>l.includes("automatic-test.cjs")));process.exitCode=1});
