import test from "node:test";
import assert from "node:assert/strict";
import {collectionAmount,collectionReference,incomingMethod,validCollectionNote} from "../../packages/emr-backend/src/services/cloudCollectionValidation.ts";
test("collection amount is exactly positive decimal and not a coerced value",()=>{
  assert.equal(collectionAmount("00012.3"),"12.30");
  assert.equal(collectionAmount(12.3),"12.30");
  assert.equal(collectionAmount("9999999999.99"),"9999999999.99");
  for(const value of [true,null,undefined,{},0,-1,"-1","1e3","12.345","12foo","1 ","10000000000",Infinity,NaN])assert.equal(collectionAmount(value),null);
});
test("external references cannot be omitted, normalized to a single canonical identity",()=>{
  assert.equal(collectionReference("POS","  ref-123/abc "),"REF-123/ABC");
  for(const value of ["","ab","abc def","a\nbc",null,123,"x".repeat(129)])assert.equal(collectionReference("BANK_TRANSFER",value),null);
});
test("cash receipts acquire random unique references without accepting malformed inputs",()=>{
  const a=collectionReference("CASH",undefined),b=collectionReference("CASH",undefined);
  assert.match(a,/^CASH-[A-F0-9-]{36}$/);assert.notEqual(a,b);
  assert.equal(collectionReference("CASH"," cash-123 "),"CASH-123");
  assert.equal(collectionReference("CASH",{}),null);
});
test("only the three explicit external collection methods and bounded notes are allowed",()=>{
  for(const method of ["CASH","POS","BANK_TRANSFER"])assert.equal(incomingMethod(method),true);
  for(const method of ["PAYMENT_LINK","INSURANCE","TRANSFER",undefined,{}])assert.equal(incomingMethod(method),false);
  assert.equal(validCollectionNote(null),true);assert.equal(validCollectionNote("ok"),true);
  assert.equal(validCollectionNote("x".repeat(1001)),false);assert.equal(validCollectionNote({}),false);
});
