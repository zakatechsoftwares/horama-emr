// MEOWS scoring, who it applies to, and the public discharge-summary check.
const assert = require('node:assert/strict');
const { calculateMeows } = require('@emr/shared');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}
const z = o => { const r = calculateMeows(o); return `${r.reds}R${r.yellows}Y${r.triggered ? '!' : ''}`; };

// Chart thresholds (UK CEMACH MEOWS): one red or two yellows trigger.
assert.equal(z({ respiratoryRate: 16, spo2: 98, temperature: 37, bloodPressureSystolic: 120, bloodPressureDiastolic: 80, pulseRate: 80, painScore: 1, avpu: 'A' }), '0R0Y');
assert.equal(z({ bloodPressureSystolic: 161 }), '1R0Y!');
assert.equal(z({ bloodPressureSystolic: 160 }), '0R1Y');
assert.equal(z({ bloodPressureSystolic: 89 }), '1R0Y!');
assert.equal(z({ bloodPressureSystolic: 100 }), '0R1Y');
assert.equal(z({ bloodPressureDiastolic: 101 }), '1R0Y!');
assert.equal(z({ bloodPressureDiastolic: 90 }), '0R1Y');
assert.equal(z({ pulseRate: 121 }), '1R0Y!');
assert.equal(z({ pulseRate: 39 }), '1R0Y!');
assert.equal(z({ pulseRate: 100 }), '0R1Y');
assert.equal(z({ pulseRate: 50 }), '0R1Y');
assert.equal(z({ respiratoryRate: 31 }), '1R0Y!');
assert.equal(z({ respiratoryRate: 9 }), '1R0Y!');
assert.equal(z({ respiratoryRate: 21 }), '0R1Y');
assert.equal(z({ spo2: 94 }), '1R0Y!');
assert.equal(z({ temperature: 38.1 }), '1R0Y!');
assert.equal(z({ temperature: 38 }), '0R0Y');
assert.equal(z({ temperature: 34.9 }), '1R0Y!');
assert.equal(z({ temperature: 36 }), '0R1Y');
assert.equal(z({ avpu: 'V' }), '0R1Y');
assert.equal(z({ avpu: 'P' }), '1R0Y!');
assert.equal(z({ avpu: 'U' }), '1R0Y!');
assert.equal(z({ painScore: 4 }), '0R1Y');
assert.equal(z({ painScore: 3 }), '0R0Y');
assert.equal(z({ pulseRate: 110, bloodPressureSystolic: 155 }), '0R2Y!');
assert.equal(calculateMeows({}).recorded, 0);
assert.equal(calculateMeows({ avpu: 'X' }).recorded, 0, 'unknown AVPU ignored');

(async () => {
  // Who MEOWS applies to.
  const now = Date.now(), day = 864e5;
  const state = { gender: 'FEMALE', labour: null, delivery: null, booking: null, admission: null };
  mock('lib/prisma', { default: {
    patient: { findUnique: async () => ({ gender: state.gender }) },
    labourRecord: { findFirst: async () => state.labour },
    labourDeliveryOutcome: { findFirst: async ({ where }) => state.delivery && state.delivery >= where.deliveryDatetime.gte ? { id: 'd' } : null },
    ancBooking: { findFirst: async () => state.booking },
    appSetting: { findUnique: async () => ({ value: 'Fictional Hospital' }) },
    admission: { findUnique: async () => state.admission },
  } });
  const { maternalStatus } = require('../dist/lib/maternalStatus');
  assert.deepEqual(await maternalStatus('p'), { eligible: false, reason: null });
  state.booking = { status: 'ACTIVE' };
  assert.deepEqual(await maternalStatus('p'), { eligible: true, reason: 'ANTENATAL' });
  state.labour = { id: 'l' };
  assert.deepEqual(await maternalStatus('p'), { eligible: true, reason: 'IN_LABOUR' });
  state.labour = null; state.booking = null; state.delivery = new Date(now - 41 * day);
  assert.deepEqual(await maternalStatus('p'), { eligible: true, reason: 'POSTNATAL' });
  state.delivery = new Date(now - 43 * day);
  assert.deepEqual(await maternalStatus('p'), { eligible: false, reason: null }, 'ends 42 days after birth');
  state.gender = 'MALE'; state.booking = { status: 'ACTIVE' };
  assert.deepEqual(await maternalStatus('p'), { eligible: false, reason: null });

  // Public discharge-summary check: genuine record, no clinical details.
  const router = require('../dist/controllers/verifyController').default;
  const layer = router.stack.find(l => l.route?.path === '/:type/:id');
  const call = async (type, id) => {
    let status = 200, body;
    const res = { status(c) { status = c; return this; }, json(b) { body = b; return this; } };
    await layer.route.stack[0].handle({ params: { type, id }, query: {} }, res, () => {});
    return { status, body };
  };
  state.admission = {
    status: 'DISCHARGED', admissionDate: new Date('2026-12-01T10:00:00Z'), dischargeDate: new Date('2026-12-05T12:00:00Z'),
    dischargeSummary: JSON.stringify({ diagnosis: 'SECRET-DIAGNOSIS', medications: 'SECRET-DRUG', dischargedBy: { name: 'Ada Obi', role: 'DOCTOR' } }),
    patient: { firstName: 'Ngozi', lastName: 'Test', hospitalNumber: 'HN-1' }, ward: { name: 'Postnatal' },
  };
  const ok = await call('discharge_summary', 'abcdef12-0000');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.valid, true);
  assert.equal(ok.body.documentType, 'Discharge Summary');
  assert.equal(ok.body.issuedBy, 'Dr. Ada Obi');
  assert.equal(ok.body.referenceNo, 'ADM-ABCDEF12');
  assert.match(ok.body.detail, /Admitted 2026-12-01 \(Postnatal\) · Discharged 2026-12-05/);
  assert.ok(!JSON.stringify(ok.body).includes('SECRET'), 'no diagnosis or medicines on the public page');
  state.admission = { ...state.admission, status: 'ACTIVE' };
  assert.equal((await call('DISCHARGE_SUMMARY', 'x')).status, 404, 'not discharged: not verifiable');
  state.admission = null;
  assert.equal((await call('DISCHARGE_SUMMARY', 'x')).status, 404);
  console.log('PASS MEOWS scoring, eligibility and discharge-summary verification');
})().catch(e => { console.error(e); process.exit(1); });
