const assert=require("node:assert/strict");
const {seal,verified,evidenceReady}=require("../dist/lib/consentEvidence");
const row={id:"synthetic",patientId:"example",procedureName:"test",consentDate:new Date(),consentGiven:true};
delete process.env.CONSENT_FINGERPRINT_KEY;
assert.equal(evidenceReady(),false);
assert.throws(()=>seal(row,"synthetic-image"));
const random=()=>require("node:crypto").randomBytes(32).toString("base64");
process.env.CONSENT_FINGERPRINT_KEY=random();
row.thumbprintImage=seal(row,"synthetic-image");
assert(!row.thumbprintImage.includes("synthetic-image"));
assert.notEqual(row.thumbprintImage,seal(row,"synthetic-image"));
assert(verified(row));
for (const field of ["id","patientId","procedureName","witnessName","consentGiven","thumbprintImage"])
  assert(!verified({...row,[field]:"changed"}));
process.env.CONSENT_FINGERPRINT_KEY=random();
assert(!verified(row));
