import test from "node:test";
import assert from "node:assert/strict";
import {compareSettlement} from "../../packages/emr-backend/src/services/cloudSettlement.ts";
const identity={hospitalId:"fictional-a",provider:"FLUTTERWAVE",accountVersion:"v1",transactionId:"702",currency:"NGN"};
const book={...identity,amountKobo:12345,expectedFeeKobo:125,returnedKobo:0};
const row={...identity,grossKobo:12345,feeKobo:125,refundKobo:0,netKobo:12220};
test("one settlement must match the hospital, connection, transaction and all kobo amounts",()=>{
  assert.equal(compareSettlement(book,[row]),"MATCH");
  for(const key of Object.keys(row)){
    assert.equal(compareSettlement(book,[{...row,[key]:typeof row[key]==="number"?row[key]+1:"other"}]),"REVIEW",key);
  }
  for(const rows of [[],[row,row],[{...row,feeKobo:126,netKobo:12219}]])
    assert.equal(compareSettlement(book,rows),"REVIEW");
});
test("partial and full returns use the independently expected net fee",()=>{
  for(const refund of [1,6000,12345,12346,0.5,-1]){
    const result=compareSettlement({...book,returnedKobo:refund},[{...row,refundKobo:refund,netKobo:12220-refund}]);
    assert.equal(result,[1,6000,12345].includes(refund)?"MATCH":"REVIEW");
  }
});
