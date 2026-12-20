// ENT clinic: WHO 2021 hearing grades, audiogram analysis, examinations, audiograms and procedures.
const assert = require('node:assert/strict');
const { hearingGrade, pureToneAverage, analyseEar, analyseAudiogram } = require('@emr/shared');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}

// WHO 2021 grades (boundaries)
assert.deepEqual([19.9, 20, 34.9, 35, 49.9, 50, 64.9, 65, 79.9, 80, 94.9, 95].map(hearingGrade),
  ['Normal', 'Mild', 'Mild', 'Moderate', 'Moderate', 'Moderately severe', 'Moderately severe', 'Severe', 'Severe', 'Profound', 'Profound', 'Complete']);
assert.equal(hearingGrade(null), null);
assert.equal(pureToneAverage({ 500: 30, 1000: 40, 2000: 50, 4000: 60 }), 45);
assert.equal(pureToneAverage({ 500: 30, 1000: 40, 2000: 50 }), null, 'needs all four');
assert.equal(pureToneAverage({ '500': 10, '1000': 10, '2000': 15, '4000': 25 }), 15, 'string keys');
// Types
assert.equal(analyseEar({ 500: 45, 1000: 50, 2000: 45, 4000: 40 }, { 500: 10, 1000: 15, 2000: 15, 4000: 15 }).type, 'Conductive');
assert.equal(analyseEar({ 500: 60, 1000: 65, 2000: 60, 4000: 70 }, { 500: 35, 1000: 40, 2000: 40, 4000: 50 }).type, 'Mixed');
assert.equal(analyseEar({ 500: 40, 1000: 45, 2000: 55, 4000: 65 }, { 500: 35, 1000: 40, 2000: 50, 4000: 60 }).type, 'Sensorineural');
assert.equal(analyseEar({ 500: 40, 1000: 45, 2000: 55, 4000: 65 }, null).type, 'Hearing loss (bone conduction not tested)');
assert.equal(analyseEar({ 500: 10, 1000: 10, 2000: 15, 4000: 15 }, null).type, 'Normal');
const both = analyseAudiogram({ rightAir: { 500: 45, 1000: 50, 2000: 45, 4000: 40 }, leftAir: { 500: 15, 1000: 15, 2000: 20, 4000: 30 } });
assert.equal(both.betterEarPta, 20);
assert.equal(both.betterEarGrade, 'Mild');
assert.equal(both.asymmetric, true);

(async () => {
  const db = { assessments: [], audiograms: [], procedures: [], lines: [], admission: null };
  let id = 0;
  mock('lib/prisma', { default: {
    patient: { findUniqueOrThrow: async () => ({ id: 'p1' }) },
    entAssessment: { create: async ({ data }) => { const a = { id: 'a' + ++id, ...data }; db.assessments.push(a); return a; } },
    audiogram: { create: async ({ data }) => { const a = { id: 'g' + ++id, ...data }; db.audiograms.push(a); return a; } },
    entProcedure: { create: async ({ data }) => { const p = { id: 'x' + ++id, ...data }; db.procedures.push(p); return p; } },
    admission: { findFirst: async () => db.admission, findUnique: async () => ({ encounterId: 'enc' }) },
    service: { findFirst: async ({ where }) => (where.id === 'svc' && where.category.in.includes('PROCEDURE') ? { id: 'svc', name: 'Microsuction', price: 8000 } : null) },
    invoice: { findFirst: async () => null, findUnique: async () => ({ id: 'inv', invoiceNo: 'INV-7', paymentType: 'CASH', totalAmount: 0, discount: 0, paidAmount: 0, status: 'DRAFT' }), update: async ({ data }) => data },
    invoiceLine: { create: async ({ data }) => { const l = { id: 'l' + ++id, ...data }; db.lines.push(l); return l; } },
  } });
  const router = require('../dist/controllers/entController').default;
  const call = async (method, path, role, body = {}, params = {}) => {
    const layer = router.stack.find(l => l.route?.path === path && l.route.methods[method]);
    assert.ok(layer, `${method} ${path} exists`);
    let status = 200, out;
    const res = { status(c) { status = c; return this; }, json(b) { out = b; return this; }, headersSent: false };
    const req = { method: method.toUpperCase(), params, body, query: {}, user: { id: 'u-' + role, role } };
    const [auth, handler] = layer.route.stack;
    let passed = false;
    await auth.handle(req, res, () => { passed = true; });
    if (passed) await handler.handle(req, res, () => {});
    return { status, body: out };
  };
  const P = { patientId: 'p1' };

  // Examination: doctor only, blanks dropped
  assert.equal((await call('post', '/patients/:patientId/assessments', 'NURSE', { complaint: 'x' }, P)).status, 403);
  assert.equal((await call('post', '/patients/:patientId/assessments', 'DOCTOR', { ears: { right: { tm: '  ' } } }, P)).status, 400, 'nothing entered');
  let r = await call('post', '/patients/:patientId/assessments', 'DOCTOR', { complaint: 'Right ear discharge', ears: { right: { tm: 'Central perforation', canal: '' }, left: {}, weber: 'Lateralises right' }, nose: { septum: '' }, diagnosis: 'Right CSOM' }, P);
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.ears, { right: { tm: 'Central perforation' }, weber: 'Lateralises right' });
  assert.equal(r.body.nose, undefined);

  // Audiograms: nurses can record; values checked; graded on the server
  assert.equal((await call('post', '/patients/:patientId/audiograms', 'NURSE', { rightAir: { 500: 200 } }, P)).status, 400);
  assert.equal((await call('post', '/patients/:patientId/audiograms', 'NURSE', { tympRight: 'Z' }, P)).status, 400);
  assert.equal((await call('post', '/patients/:patientId/audiograms', 'NURSE', {}, P)).status, 400);
  r = await call('post', '/patients/:patientId/audiograms', 'NURSE', { rightAir: { 500: 45, 1000: 50, 2000: 45, 4000: 40, 8000: '' }, rightBone: { 500: 10, 1000: 15, 2000: 15, 4000: 15 }, leftAir: { 500: 15, 1000: 15, 2000: 20, 4000: 30 }, tympRight: 'B', tympLeft: 'A' }, P);
  assert.equal(r.status, 201);
  assert.equal(r.body.audiogram.rightPta, 45);
  assert.equal(r.body.audiogram.betterEarGrade, 'Mild');
  assert.equal(r.body.summary.right.type, 'Conductive');
  assert.deepEqual(r.body.audiogram.rightAir, { 500: 45, 1000: 50, 2000: 45, 4000: 40 }, 'blank 8 kHz dropped');

  // Procedures: doctor only; billed to today's visit when none admitted
  assert.equal((await call('post', '/patients/:patientId/procedures', 'NURSE', { procedure: 'Ear syringing' }, P)).status, 403);
  assert.equal((await call('post', '/patients/:patientId/procedures', 'DOCTOR', { procedure: 'Magic' }, P)).status, 400);
  assert.equal((await call('post', '/patients/:patientId/procedures', 'DOCTOR', { procedure: 'Other' }, P)).status, 400, 'Other needs a description');
  assert.equal((await call('post', '/patients/:patientId/procedures', 'DOCTOR', { procedure: 'Ear syringing', side: 'Up' }, P)).status, 400);
  r = await call('post', '/patients/:patientId/procedures', 'DOCTOR', { procedure: 'Microsuction / aural toilet', side: 'Right', anaesthesia: 'None', findings: 'Mucopus cleared', serviceId: 'svc' }, P);
  assert.equal(r.status, 201);
  assert.match(r.body.billing, /Not billed: no admission or visit today/);
  db.admission = { id: 'adm' };
  r = await call('post', '/patients/:patientId/procedures', 'DOCTOR', { procedure: 'Nasal packing (epistaxis)', side: 'Left', serviceId: 'svc' }, P);
  assert.match(r.body.billing, /Billed Microsuction to INV-7/);
  assert.equal(db.lines.length, 1);
  console.log('PASS ENT hearing grades, audiograms, examinations and procedures');
})().catch(e => { console.error(e); process.exit(1); });
