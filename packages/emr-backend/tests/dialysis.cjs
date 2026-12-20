// Dialysis: URR, Kt/V, weight gain, alerts, machine allocation, sessions and billing.
const assert = require('node:assert/strict');
const { ureaReductionRatio, ktvDaugirdas, dialysisAdequacy, interdialyticWeightGain, dialysisAlerts } = require('@emr/shared');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}

assert.equal(ureaReductionRatio(25, 8), 68);
assert.equal(ureaReductionRatio(25, 30), null, 'post must be lower');
// Daugirdas II: pre 25, post 8, 4 h, 2 L off, 70 kg → 1.33
assert.equal(ktvDaugirdas(25, 8, 4, 2, 70), 1.33);
assert.equal(ktvDaugirdas(25, 8, 4, 0, 70), 1.24);
assert.equal(ktvDaugirdas(25, null, 4, 2, 70), null);
assert.equal(dialysisAdequacy(68, 1.33), 'ADEQUATE');
assert.equal(dialysisAdequacy(60, 1.3), 'INADEQUATE');
assert.equal(dialysisAdequacy(70, 1.1), 'INADEQUATE');
assert.equal(dialysisAdequacy(null, null), null);
assert.deepEqual(interdialyticWeightGain(73.5, 70.5, 70), { kg: 3, percentOfDryWeight: 4.3, high: true });
assert.deepEqual(interdialyticWeightGain(72, 70.5, 70), { kg: 1.5, percentOfDryWeight: 2.1, high: false });
assert.equal(interdialyticWeightGain(72, null, 70), null);
const lv = (r) => dialysisAlerts(r).map(a => a.level[0]).join('');
assert.equal(lv({ systolic: 85 }), 'U');
assert.equal(lv({ systolic: 110, preSystolic: 150 }), 'W');
assert.equal(lv({ systolic: 130, preSystolic: 150 }), '');
assert.equal(lv({ pulse: 140 }), 'U');
assert.equal(lv({ symptoms: ['Cramps'] }), '');
assert.equal(lv({ symptoms: ['Chest pain'] }), 'U');
assert.equal(lv({ temperature: 38.4 }), 'W');

(async () => {
  const db = {
    patient: { id: 'p1' }, profiles: {}, machines: [
      { id: 'm1', name: 'HD-1', isolation: 'None', active: true },
      { id: 'mB', name: 'HD-B', isolation: 'Hepatitis B', active: true },
    ],
    sessions: [], obs: [], notes: [], lines: [], invoiceUpdates: [],
    admission: null,
    invoice: { id: 'inv1', invoiceNo: 'INV-1', paymentType: 'CASH', totalAmount: 5000, discount: 0, paidAmount: 5000, status: 'PAID', isClearedToQueue: true, isClearedForInpatient: false },
  };
  let id = 0;
  mock('lib/notify', { notifyRoles: async (roles, type, title, body) => { db.notes.push({ roles, title, body }); } });
  mock('lib/prisma', { default: {
    patient: { findUniqueOrThrow: async () => db.patient },
    dialysisProfile: {
      findUnique: async ({ where }) => db.profiles[where.patientId] || null,
      upsert: async ({ where, create, update }) => (db.profiles[where.patientId] = { ...(db.profiles[where.patientId] || create), ...update }),
    },
    dialysisMachine: { findUnique: async ({ where }) => db.machines.find(m => m.id === where.id) || null },
    dialysisSession: {
      findFirst: async ({ where }) => {
        let r = db.sessions.filter(s => (!where.patientId || s.patientId === where.patientId) && (!where.machineId || s.machineId === where.machineId) && (!where.status || s.status === where.status));
        if (where.postWeightKg) r = r.filter(s => s.postWeightKg != null);
        return r.sort((a, b) => b.startedAt - a.startedAt)[0] || null;
      },
      findUniqueOrThrow: async ({ where }) => ({ ...db.sessions.find(s => s.id === where.id), patient: { firstName: 'Tunde', lastName: 'Fictional', hospitalNumber: 'EMR-9' } }),
      create: async ({ data }) => { const s = { id: 'ds' + ++id, status: 'IN_PROGRESS', startedAt: new Date(Date.now() - 4 * 3600e3), ...data }; db.sessions.push(s); return s; },
      update: async ({ where, data }) => Object.assign(db.sessions.find(s => s.id === where.id), data),
    },
    dialysisObservation: { create: async ({ data }) => { const o = { id: 'o' + ++id, ...data }; db.obs.push(o); return o; } },
    admission: { findFirst: async () => db.admission, findUnique: async () => ({ encounterId: 'enc1' }) },
    service: { findFirst: async ({ where }) => (where.id === 'svc1' ? { id: 'svc1', name: 'Haemodialysis session', price: 45000 } : null) },
    invoice: { findFirst: async () => db.invoice, findUnique: async () => db.invoice, update: async ({ data }) => { db.invoiceUpdates.push(data); return data; } },
    invoiceLine: { create: async ({ data }) => { const l = { id: 'l' + ++id, ...data }; db.lines.push(l); return l; } },
  } });
  const mod = require('../dist/controllers/dialysisController');
  const router = mod.default;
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

  // Machine allocation
  assert.ok(mod.machineCheck({ hbsAg: 'Positive', hcv: 'Negative' }, { isolation: 'None', name: 'HD-1' }).block);
  assert.ok(mod.machineCheck({ hbsAg: 'Negative', hcv: 'Negative' }, { isolation: 'Hepatitis B', name: 'HD-B' }).block);
  assert.ok(!mod.machineCheck({ hbsAg: 'Positive', hcv: 'Negative' }, { isolation: 'Hepatitis B', name: 'HD-B' }).block);
  assert.ok(mod.machineCheck({ hbsAg: 'Negative', hcv: 'Positive' }, { isolation: 'None', name: 'HD-1' }).warn);
  assert.deepEqual(mod.machineCheck({ hbsAg: 'Negative', hcv: 'Negative' }, { isolation: 'None', name: 'HD-1' }), {});

  // A session needs a profile; only doctors set it up
  assert.equal((await call('post', '/patients/:patientId/sessions', 'NURSE', { preWeightKg: 72, preSystolic: 150 }, P)).status, 400);
  assert.equal((await call('put', '/patients/:patientId/profile', 'NURSE', { dryWeightKg: 70 }, P)).status, 403);
  assert.equal((await call('put', '/patients/:patientId/profile', 'DOCTOR', { dryWeightKg: 700 }, P)).status, 400, 'dry weight in kg');
  assert.equal((await call('put', '/patients/:patientId/profile', 'DOCTOR', { hbsAg: 'Maybe' }, P)).status, 400);
  let r = await call('put', '/patients/:patientId/profile', 'DOCTOR', { indication: 'CKD stage 5 (ESKD)', dryWeightKg: 70, hbsAg: 'Negative', hcv: 'Negative', durationHours: 4, bloodFlow: 300, dialyser: 'F6' }, P);
  assert.equal(r.status, 200);

  // Last completed session for weight gain
  db.sessions.push({ id: 'old', patientId: 'p1', status: 'COMPLETED', postWeightKg: 70.5, startedAt: new Date(Date.now() - 2 * 864e5) });

  // Starting: machine rules, pre values required, billing to today's invoice
  assert.equal((await call('post', '/patients/:patientId/sessions', 'NURSE', { machineId: 'mB', preWeightKg: 73.5, preSystolic: 150 }, P)).status, 400, 'HBsAg-negative on a B machine');
  assert.equal((await call('post', '/patients/:patientId/sessions', 'NURSE', { machineId: 'm1' }, P)).status, 400, 'pre weight and BP needed');
  r = await call('post', '/patients/:patientId/sessions', 'NURSE', { machineId: 'm1', preWeightKg: 73.5, preSystolic: 150, preDiastolic: 90, ufGoalMl: 3000, serviceId: 'svc1' }, P);
  assert.equal(r.status, 201);
  assert.equal(r.body.session.durationHours, 4, 'prescription from the profile');
  assert.equal(r.body.session.dialyser, 'F6');
  assert.equal(r.body.weightGain.high, true);
  assert.match(r.body.billing, /Billed Haemodialysis session to INV-1/);
  assert.equal(db.lines.length, 1);
  assert.equal(db.invoiceUpdates[0].balanceDue, 45000);
  assert.equal(db.invoiceUpdates[0].hasUnclearedAddition, true, 'cashier sees the new charge');
  const sid = r.body.session.id;
  assert.equal((await call('post', '/patients/:patientId/sessions', 'NURSE', { preWeightKg: 73, preSystolic: 140 }, P)).status, 409, 'one session at a time');

  // Checks: hypotension pages doctors
  r = await call('post', '/sessions/:id/observations', 'NURSE', { systolic: 120, pulse: 88, ufRemovedMl: 1000 }, { id: sid });
  assert.equal(r.status, 201);
  assert.equal(db.notes.length, 0);
  r = await call('post', '/sessions/:id/observations', 'NURSE', { systolic: 84, diastolic: 50, symptoms: ['Cramps', 'Made-up'] }, { id: sid });
  assert.deepEqual(r.body.observation.symptoms, ['Cramps'], 'unknown symptoms dropped');
  assert.equal(db.notes.length, 1);
  assert.match(db.notes[0].body, /Systolic BP 84/);

  // Completion with adequacy
  assert.equal((await call('post', '/sessions/:id/complete', 'NURSE', { postWeightKg: 70.5, postSystolic: 130, preUrea: 25, postUrea: 30 }, { id: sid })).status, 400, 'post urea lower');
  r = await call('post', '/sessions/:id/complete', 'NURSE', { postWeightKg: 70.5, postSystolic: 130, postDiastolic: 80, ufAchievedMl: 3000, preUrea: 25, postUrea: 8, complications: ['Cramps'] }, { id: sid });
  assert.equal(r.status, 200);
  assert.equal(r.body.urr, 68);
  assert.equal(r.body.ktv, ktvDaugirdas(25, 8, 4, 3, 70.5));
  assert.equal(r.body.adequacy, 'ADEQUATE');
  assert.equal((await call('post', '/sessions/:id/observations', 'NURSE', { systolic: 120 }, { id: sid })).status, 400, 'ended');

  // Stopping early needs a reason
  db.invoice = null;
  r = await call('post', '/patients/:patientId/sessions', 'NURSE', { preWeightKg: 72, preSystolic: 140, serviceId: 'svc1' }, P);
  assert.match(r.body.billing, /Not billed: no admission or visit today/);
  assert.equal((await call('post', '/sessions/:id/complete', 'NURSE', { abandon: true }, { id: r.body.session.id })).status, 400);
  r = await call('post', '/sessions/:id/complete', 'NURSE', { abandon: true, reason: 'Clotted circuit' }, { id: r.body.session.id });
  assert.equal(r.body.session.status, 'ABANDONED');
  console.log('PASS dialysis adequacy, alerts, machine allocation, sessions and billing');
})().catch(e => { console.error(e); process.exit(1); });
