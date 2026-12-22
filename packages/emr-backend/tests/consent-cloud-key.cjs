// Cloud: each hospital's thumbprints are sealed with its own key, derived from the platform secret.
// One hospital's key can't open another's, and nothing works without the secret or a hospital.
process.env.CLOUD_TENANT_MODE = 'on';
process.env.CLOUD_EVIDENCE_MASTER_KEY = Buffer.alloc(32, 7).toString('base64'); // test-only value
const assert = require('node:assert/strict');
const { runInHospital } = require('../dist/lib/tenant');
const ev = require('../dist/lib/consentEvidence');
const A = '10000000-0000-4000-8000-000000000001', B = '10000000-0000-4000-8000-000000000002';
const row = { id: 'c1', patientId: 'p1', consentGiven: true, captureMethod: 'BIOMETRIC_THUMB', witnessName: 'W' };
const img = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const sealed = runInHospital(A, () => ev.seal(row, img));
assert.match(sealed, /^fp1:/);
const r = { ...row, thumbprintImage: sealed };
assert.equal(runInHospital(A, () => ev.openThumbprint(r)), img, 'hospital A opens its own thumbprint');
assert.equal(runInHospital(B, () => ev.openThumbprint(r)), null, "hospital B can't open hospital A's thumbprint");
assert.equal(runInHospital(B, () => ev.verified(r)), false);
assert.notDeepEqual(runInHospital(A, () => ev.key()), runInHospital(B, () => ev.key()), 'different key per hospital');
assert.equal(ev.evidenceReady(), false, 'no key outside a hospital');
assert.equal(runInHospital(A, () => ev.evidenceReady()), true);
delete process.env.CLOUD_EVIDENCE_MASTER_KEY;
assert.equal(runInHospital(A, () => ev.evidenceReady()), false, 'no key without the platform secret');
console.log('consent-cloud-key: ok');
