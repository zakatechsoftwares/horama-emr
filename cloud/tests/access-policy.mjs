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
assert.ok(test("GRACE",0).allowed);
assert.ok(test("GRACE",1-7*day).allowed);
assert.ok(!test("GRACE",-7*day).allowed);
assert.ok(!test("NOT_STARTED",null).allowed);
assert.ok(test("NOT_STARTED",null,14,14*day-1).allowed);
assert.ok(!test("NOT_STARTED",null,14,14*day).allowed);
assert.match(test("ACTIVE",7*day).notice,/WAT/);
assert.equal(test("ACTIVE",7*day+1).notice,"");
assert.match(test("GRACE",-day).notice,/Grace/);
// Self-service: setup fee due at the end of the trial; after paying it, full access until the first
// monthly invoice is due plus 7 days' grace.
const fee = (age, due=true) => decideAccess({status:"NOT_STARTED",end:null,created:iso(-age),asOf:iso(0),setupFeeDue:due},14);
assert.equal(fee(6*day).notice, "");
assert.match(fee(8*day).notice, /setup fee/);
assert.doesNotMatch(fee(8*day,false).notice, /setup fee/);
assert.ok(!fee(14*day).allowed);
assert.ok(test("SETUP_PAID",5*day).allowed);
assert.ok(test("SETUP_PAID",-7*day+1).allowed);
assert.ok(!test("SETUP_PAID",-7*day).allowed);
// Billing and read-only dates stay distinct on both sides of the first due date.
const wat = offset => new Date(time + offset).toLocaleString("en-GB",{timeZone:"Africa/Lagos"}) + " WAT";
for (const due of [day, 0, -day]) {
  const {notice} = test("SETUP_PAID",due);
  assert.ok(notice.includes("First monthly payment" + (due>0 ? " due " : " was due ") + wat(due)));
  assert.ok(notice.includes("Grace period ends " + wat(due+7*day)));
}
assert.ok(test("ACTIVE",day).notice.includes("Renewal due " + wat(day)));
assert.ok(test("ACTIVE",day).notice.includes("Grace period ends " + wat(8*day)));
assert.doesNotMatch(fee(13*day).notice,/Grace/);
assert.equal(test("SETUP_PAID",-7*day).notice,"");
assert.equal(test("SETUP_PAID",8*day).notice, "");
assert.match(policy.lapsedNotice({setupFeeDue:true}), /setup fee/);
console.log("PASS access boundaries and renewal reminders");
