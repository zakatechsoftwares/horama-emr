const assert=require("node:assert/strict"),{evaluate}=require("../scripts/pilot-readiness.cjs"),checklist=require("../pilot-readiness.json");
const actual=evaluate(checklist);assert.equal(actual.status,"BLOCKED");assert.equal(actual.deployAuthorized,false);assert.equal(actual.missing.length,11);
assert.throws(()=>evaluate({...checklist,checks:[]}));
const simulated={...checklist,pilotHospital:"Synthetic hospital",releaseCommit:"a".repeat(40),checks:checklist.checks.map(c=>({...c,state:"VERIFIED",evidence:"Synthetic proof placeholder"}))};
assert.deepEqual(evaluate(simulated),{status:"REVIEW_REQUIRED",missing:[],deployAuthorized:false});
console.log("[pilot-readiness] PASS missing evidence blocks pilot; even complete checklist requires human review");
