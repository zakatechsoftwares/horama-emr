import test from "node:test";
import assert from "node:assert/strict";
import {exactAmount,normalizeExternalEntries,externalPayloadHash,eligibleExternalStatus} from "../../packages/emr-backend/src/services/cloudExternalPayment.ts";
const expense={kind:"EXPENSE",id:"expense-a",amount:"1200.25",method:"BANK_TRANSFER",reference:" ref-a123 "};
const second={...expense,id:"expense-b",reference:"REF-B123"};
test("exact decimal amount rejects zero, negatives, malformed and overflowing values",()=>{
  assert.equal(exactAmount("0001.2"),"1.20");
  assert.equal(exactAmount("9999999999.99"),"9999999999.99");
  for(const v of ["0","-1","0.00","10000000000","1.001","2e3"," 12","1.",12,null]) assert.equal(exactAmount(v),null);
});
test("canonicalization normalizes reference and amount; ordering cannot change OTP payload",()=>{
  const a=normalizeExternalEntries([expense,second]);
  const b=normalizeExternalEntries([second,{...expense,reference:"REF-A123"}]);
  assert.deepEqual(a,b);assert.equal(a[0].reference,"REF-A123");
  assert.equal(externalPayloadHash("hospital","actor",a),externalPayloadHash("hospital","actor",b));
});
test("payload is bound to hospital, actor, target, method, amount and reference",()=>{
  const a=normalizeExternalEntries([expense]),h=externalPayloadHash("hospital","actor",a);
  for(const edit of [{id:"new"},{method:"CASH"},{amount:"1200.26"},{reference:"another"},{kind:"PAYROLL"}])
    assert.notEqual(externalPayloadHash("hospital","actor",normalizeExternalEntries([{...expense,...edit}])),h);
  assert.notEqual(externalPayloadHash("other","actor",a),h);
  assert.notEqual(externalPayloadHash("hospital","other",a),h);
});
test("duplicate target or normalized reference blocks batch",()=>{
  assert.equal(normalizeExternalEntries([expense,{...second,reference:"REF-A123"}]),null);
  assert.equal(normalizeExternalEntries([expense,{...second,id:expense.id}]),null);
});
test("invalid entries, cross-kind batches and oversize batches fail closed",()=>{
  for(const input of [[],null,[null],[{...expense,method:"PAYOUT"}],[{...expense,reference:"a"}],[{...expense,reference:"ref\n123"}],[expense,{...second,kind:"PAYROLL"}],Array.from({length:51},(_,i)=>({...expense,id:"id"+i,reference:"ref"+i}))]) assert.equal(normalizeExternalEntries(input),null);
});
test("only pending entries can be recorded",()=>{
  assert.equal(eligibleExternalStatus("DRAFT"),true);
  assert.equal(eligibleExternalStatus("APPROVED"),true);
  for(const status of ["PAID","CANCELLED","UNKNOWN"]) assert.equal(eligibleExternalStatus(status),false);
});

// Cloud email goes through Resend only and must confirm delivery.
import { sendCloudEmail, cloudEmailConfigured } from "../../packages/emr-backend/src/services/cloudEmail.ts";
test("Cloud email uses Resend and requires a confirmed message id", async () => {
  const saved = { k: process.env.RESEND_API_KEY, f: process.env.CLOUD_INVITE_FROM, fetch: globalThis.fetch };
  try {
    delete process.env.RESEND_API_KEY; delete process.env.CLOUD_INVITE_FROM;
    assert.equal(cloudEmailConfigured(), false);
    await assert.rejects(sendCloudEmail("a@example.test", "s", "t", "seed"), /not configured/);
    process.env.RESEND_API_KEY = "test-only"; process.env.CLOUD_INVITE_FROM = "CI <ci@example.test>";
    let seen;
    globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 }); };
    assert.deepEqual(await sendCloudEmail("a@example.test", "Subject", "Body", "external-payment:x"), { messageId: "msg_1" });
    assert.equal(seen.url, "https://api.resend.com/emails");
    assert.equal(seen.init.headers.Authorization, "Bearer test-only");
    assert.match(seen.init.headers["Idempotency-Key"], /^cloud-[0-9a-f]{64}$/);
    assert.deepEqual(JSON.parse(seen.init.body).to, ["a@example.test"]);
    globalThis.fetch = async () => new Response("{}", { status: 200 });
    await assert.rejects(sendCloudEmail("a@example.test", "s", "t", "seed"), /not confirmed/);
    globalThis.fetch = async () => new Response("no", { status: 422 });
    await assert.rejects(sendCloudEmail("a@example.test", "s", "t", "seed"), /refused/);
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.k === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = saved.k;
    if (saved.f === undefined) delete process.env.CLOUD_INVITE_FROM; else process.env.CLOUD_INVITE_FROM = saved.f;
  }
});
