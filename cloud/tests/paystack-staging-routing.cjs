// Browser selection is a routing choice only. Both APIs authenticate independently.
const assert=require("node:assert/strict");
const ts=require("typescript");
const source=require("fs").readFileSync("packages/emr-web/src/lib/paymentTest.ts","utf8");
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
const cloud="https://cloud-horama-web-staging.up.railway.app";
const hospital="?hospital=payment-pilot-a";
const values=new Map();
const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
function load(pathname,search="",origin=cloud,mode="on"){
  const result={};
  new Function("process","window","sessionStorage","exports","require",code)(
    {env:{NEXT_PUBLIC_CLOUD_MODE:mode}},{location:{origin,pathname,search}},storage,result,
    ()=>({get:()=>"standard-session",set:()=>assert.fail(),remove:()=>assert.fail()}));
  return result;
}
assert(!load("/login").PAYMENT_TEST);
const test=load("/login",hospital);
assert(test.PAYMENT_TEST);
assert.equal(test.staffSession.get("emr_access_token"),undefined);
test.staffSession.set("emr_access_token","test-session",{});
assert.equal(load("/admin/settings").staffSession.get("emr_access_token"),"test-session");
assert(!load("/login",hospital,"https://example.invalid").PAYMENT_TEST);
assert(!load("/login",hospital,cloud,"off").PAYMENT_TEST);
assert.equal(load("/login","?hospital=other").staffSession.get("emr_access_token"),"standard-session");
assert(!load("/accountant/payments").PAYMENT_TEST);
assert(!load("/login","?hospital=payment-pilot-b").PAYMENT_TEST);
console.log("PASS Cloud staging and TEST hospital routing, independent session storage, host and build guards");
