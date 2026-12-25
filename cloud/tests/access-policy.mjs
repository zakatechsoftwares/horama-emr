import assert from "node:assert/strict";
import * as policy from "../../packages/emr-backend/src/lib/accessPolicy.ts";
const {decideAccess} = policy;
const time = Date.UTC(2026,11,15);
const iso = offset => new Date(time + offset).toISOString();
const day = 86400000;
const test = (status,end=1,days=0,age=0) => decideAccess({
  status, end: end===null?null:iso(end), created:iso(-age), asOf:iso(0)
},days);
for(const status of ["ACTIVE","TRIAL","SANDBOX"]) {
  assert.ok(test(status).allowed);
  assert.ok(!test(status,0).allowed);
  assert.ok(!test(status,null).allowed);
}
for (const status of ["PAST_DUE","CANCELLED","UNAVAILABLE","FUTURE","REVIEW_REQUIRED","unknown"]) {
  assert.ok(!test(status,day,14).allowed);
}
assert.ok(!test("GRACE",0).allowed);
assert.ok(!test("GRACE",1-7*day).allowed);
assert.ok(!test("GRACE",-7*day).allowed);
assert.ok(!test("NOT_STARTED",null).allowed);
assert.ok(test("NOT_STARTED",null,14,14*day-1).allowed);
assert.ok(!test("NOT_STARTED",null,14,14*day).allowed);
assert.match(test("ACTIVE",7*day).notice,/WAT/);
assert.equal(test("ACTIVE",7*day+1).notice,"");
assert.match(test("GRACE",-day).notice,/Grace/);
// Self-service: setup fee due at the end of the trial; after paying it, full access until the first
// monthly invoice is due; during grace access is read-only.
const fee = (age, due=true) => decideAccess({status:"NOT_STARTED",end:null,created:iso(-age),asOf:iso(0),setupFeeDue:due},14);
assert.equal(fee(6*day).notice, "");
assert.match(fee(8*day).notice, /setup fee/);
assert.doesNotMatch(fee(8*day,false).notice, /setup fee/);
assert.ok(!fee(14*day).allowed);
assert.ok(test("SETUP_PAID",5*day).allowed);
assert.ok(!test("SETUP_PAID",-7*day+1).allowed);
assert.ok(!test("SETUP_PAID",-7*day).allowed);
assert.match(test("SETUP_PAID",-day).notice, /First monthly payment was due/);
assert.equal(test("SETUP_PAID",8*day).notice, "");
assert.match(policy.lapsedNotice({setupFeeDue:true}), /setup fee/);
const wat = offset => new Date(time + offset).toLocaleString("en-GB",{timeZone:"Africa/Lagos"}) + " WAT";
for (const [status, offset, label] of [
  ["ACTIVE",day,"Subscription renewal due"],
  ["GRACE",0,"Subscription renewal was due"],
  ["GRACE",-day,"Subscription renewal was due"],
  ["SETUP_PAID",day,"First monthly payment due"],
  ["SETUP_PAID",0,"First monthly payment was due"],
  ["SETUP_PAID",-day,"First monthly payment was due"]
]) {
  const actual = test(status,offset);
  assert.equal(actual.allowed,offset>0);
  if (offset<=0) assert.match(actual.notice,/Read-only access/);
  else assert.match(actual.notice,/read-only at the payment due date/);
  assert.ok(actual.notice.includes(label + " " + wat(offset)));
  assert.ok(actual.notice.includes("Grace period ends " + wat(offset+7*day)));
}
for (const status of ["GRACE","SETUP_PAID"]) {
  assert.ok(!test(status,-7*day+1).allowed);
  assert.match(test(status,-7*day+1).notice,/Read-only access/);
  assert.equal(test(status,-7*day).allowed,false);
  assert.equal(test(status,-7*day).notice,"");
}
assert.doesNotMatch(test("SANDBOX",day).notice,/Grace period/);
assert.doesNotMatch(test("TRIAL",day).notice,/Grace period/);
assert.equal(test("ACTIVE",1).remainingMs,1);
assert.equal(test("ACTIVE",0).allowed,false);
assert.match(test("ACTIVE",0).notice,/Read-only access/);
assert.equal(test("GRACE",0).remainingMs,0);
const courtesy=(status,end,grant,days=0,age=0)=>decideAccess({status,end:end===null?null:iso(end),created:iso(-age),asOf:iso(0),complimentaryUntil:iso(grant)},days);
for(const status of ["GRACE","PAST_DUE","SETUP_PAID","CANCELLED"]) {
 const result=courtesy(status,-day,day);
 assert.equal(result.allowed,true);
 assert.equal(result.status,"COMPLIMENTARY");
 assert.equal(result.remainingMs,day);
 assert.match(result.notice,/does not settle any invoice/);
 assert.equal(courtesy(status,-day,0).allowed,false);
}
assert.equal(courtesy("UNAVAILABLE",null,day).allowed,false);
assert.equal(courtesy("unknown",null,day).allowed,false);
assert.equal(courtesy("ACTIVE",2*day,day).status,"ACTIVE");
assert.equal(courtesy("NOT_STARTED",null,day,14,0).status,"TRIAL");
assert.equal(courtesy("NOT_STARTED",null,day,14,15*day).status,"COMPLIMENTARY");
assert.equal(courtesy("ACTIVE",day,2*day).remainingMs,day);
console.log("PASS access boundaries and read-only grace reminders");
