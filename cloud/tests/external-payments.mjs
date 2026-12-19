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
