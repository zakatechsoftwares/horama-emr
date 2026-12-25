// ICU / HDU: GCS, MAP, SOFA, alerts, fluid balance, and the chart routes.
const assert = require('node:assert/strict');
const { gcsTotal, meanArterialPressure, calculateSofa, icuAlerts, fluidBalance } = require('@emr/shared');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}

// GCS and MAP
assert.deepEqual(gcsTotal(4, 5, 6), { total: 15, text: 'E4V5M6 = 15' });
assert.deepEqual(gcsTotal(2, 'T', 4), { total: 7, text: 'E2VTM4 (6T)' });
assert.equal(gcsTotal(4, null, 6).total, null, 'all three parts needed');
assert.equal(gcsTotal(5, 5, 6).total, null, 'eyes 1–4');
assert.equal(meanArterialPressure(120, 60), 80);
assert.equal(meanArterialPressure(80, 50), 60);
assert.equal(meanArterialPressure(null, 50), null);

// SOFA (Vincent 1996), SI units
const t = (i) => calculateSofa(i);
assert.equal(t({ pao2Fio2: 450, respiratorySupport: false }).respiratory, 0);
assert.equal(t({ pao2Fio2: 350 }).respiratory, 1);
assert.equal(t({ pao2Fio2: 250 }).respiratory, 2);
assert.equal(t({ pao2Fio2: 150, respiratorySupport: false }).respiratory, 2, '3–4 need respiratory support');
assert.equal(t({ pao2Fio2: 150, respiratorySupport: true }).respiratory, 3);
assert.equal(t({ pao2Fio2: 90, respiratorySupport: true }).respiratory, 4);
assert.deepEqual([160, 120, 80, 40, 15].map(p => t({ plateletsK: p }).coagulation), [0, 1, 2, 3, 4]);
assert.deepEqual([15, 25, 50, 150, 250].map(b => t({ bilirubinUmolL: b }).liver), [0, 1, 2, 3, 4]);
assert.deepEqual([15, 14, 11, 8, 5].map(g => t({ gcs: g }).cns), [0, 1, 2, 3, 4]);
assert.deepEqual([100, 150, 200, 350, 500].map(c => t({ creatinineUmolL: c }).renal), [0, 1, 2, 3, 4]);
assert.equal(t({ creatinineUmolL: 100, urineMl24h: 400 }).renal, 3, 'low urine output raises renal score');
assert.equal(t({ urineMl24h: 150 }).renal, 4);
assert.equal(t({ cardiovascular: 3 }).cardiovascular, 3);
const full = t({ pao2Fio2: 180, respiratorySupport: true, plateletsK: 90, bilirubinUmolL: 40, cardiovascular: 3, gcs: 9, creatinineUmolL: 200 });
assert.equal(full.total, 3 + 2 + 2 + 3 + 3 + 2);
assert.deepEqual(full.missing, []);
assert.equal(t({ gcs: 15 }).missing.length, 5, 'blank components listed');

// Alerts
const lv = (r) => icuAlerts(r).map(a => a.level[0]).join('');
assert.equal(lv({ heartRate: 80, bloodPressureSystolic: 120, bloodPressureDiastolic: 70, respiratoryRate: 16, spo2: 97, temperature: 37 }), '');
assert.equal(lv({ bloodPressureSystolic: 85, bloodPressureDiastolic: 50 }), 'UU', 'MAP 62 and SBP 85');
assert.equal(lv({ spo2: 88 }), 'U');
assert.equal(lv({ spo2: 92 }), 'W');
assert.equal(lv({ heartRate: 135 }), 'U');
assert.equal(lv({ heartRate: 115 }), 'W');
assert.equal(lv({ gcs: 10, previousGcs: 13 }), 'U');
assert.equal(lv({ gcs: 7, previousGcs: 8 }), 'W');
assert.equal(lv({ urineMlPerHour: 20 }), 'W');
assert.equal(lv({ bloodGlucose: 3.2 }), 'U');
assert.equal(lv({ temperature: 39.6 }), 'U');

// Fluid balance
assert.deepEqual(fluidBalance([{ ivIntakeMl: 100, enteralIntakeMl: 50, urineMl: 60 }, { ivIntakeMl: 100, drainMl: 20, ngMl: 30 }]),
  { intakeMl: 250, outputMl: 110, urineMl: 60, balanceMl: 140 });

(async () => {
  const db = { stays: [], obs: [], inf: [], sofa: [], notes: [], changes: [], admission: { status: 'ACTIVE' } };
  let id = 0;
  mock('lib/notify', { notifyRoles: async (roles, type, title, body) => { db.notes.push({ roles, title, body }); } });
  let rejectNextWrite = false;
  const prismaMock = {
    admission: {
      findUniqueOrThrow: async () => db.admission,
      findUnique: async () => ({ patient: { firstName: 'Kemi', lastName: 'Fictional', hospitalNumber: 'EMR-1' }, ward: { name: 'ICU' }, bed: { bedNo: '1' } }),
    },
    icuStay: {
      findFirst: async ({ where }) => db.stays.filter(s => s.admissionId === where.admissionId && !s.endedAt).pop() || null,
      findUniqueOrThrow: async ({ where }) => db.stays.find(s => s.id === where.id),
      create: async ({ data }) => { const s = { id: 's' + ++id, startedAt: new Date(), endedAt: null, ...data }; db.stays.push(s); return s; },
      update: async ({ where, data }) => Object.assign(db.stays.find(s => s.id === where.id), data),
    },
    icuObservation: {
      findFirst: async ({ where }) => {
        const k = where.gcsTotal ? 'gcsTotal' : 'urineMl';
        return db.obs.filter(o => o[k] != null && o.recordedAt < where.recordedAt.lt).sort((a, b) => b.recordedAt - a.recordedAt)[0] || null;
      },
      create: async ({ data }) => { const o = { id: 'o' + ++id, ...data }; db.obs.push(o); return o; },
    },
    $transaction: async (work, options) => { assert.equal(options.isolationLevel, 'Serializable'); if (rejectNextWrite) { rejectNextWrite = false; throw Object.assign(new Error('write conflict'), { code: 'P2034' }); } return work(prismaMock); },
    icuInfusionChange: {
      create: async ({ data }) => { db.changes.push(data); return data; },
      createMany: async ({ data }) => { db.changes.push(...data); return { count: data.length }; },
    },
    icuInfusion: {
      create: async ({ data }) => { const { changes, ...rest } = data; const i = { id: 'i' + ++id, stoppedAt: null, ...rest }; db.inf.push(i); if (changes) db.changes.push({ infusionId: i.id, ...changes.create }); return i; },
      findMany: async ({ where }) => db.inf.filter(i => !i.stoppedAt && i.admissionId === where.admissionId),
      updateMany: async ({ where, data }) => { db.inf.forEach(i => { if (!i.stoppedAt && (!where.id || where.id.in.includes(i.id))) Object.assign(i, data); }); },
      findUniqueOrThrow: async ({ where }) => db.inf.find(i => i.id === where.id),
      update: async ({ where, data }) => Object.assign(db.inf.find(i => i.id === where.id), data),
    },
    icuSofaScore: { create: async ({ data }) => { const s = { id: 'f' + ++id, ...data }; db.sofa.push(s); return s; } },
  };
  mock('lib/prisma', { default: prismaMock });
  const router = require('../dist/controllers/icuController').default;
  const call = async (method, path, role, body = {}, params = {}) => {
    const layer = router.stack.find(l => l.route?.path === path && l.route.methods[method]);
    assert.ok(layer, `${method} ${path} exists`);
    let status = 200, out;
    const res = { status(c) { status = c; return this; }, json(b) { out = b; return this; }, headersSent: false };
    const req = { method: method.toUpperCase(), params, body, user: { id: 'u-' + role, role } };
    // run authorize then the handler
    const [auth, handler] = layer.route.stack;
    let passed = false;
    await auth.handle(req, res, () => { passed = true; });
    if (passed) await handler.handle(req, res, () => {});
    return { status, body: out };
  };
  const A = { admissionId: 'adm1' };

  // Charting before the stay starts is refused
  assert.equal((await call('post', '/admissions/:admissionId/observations', 'NURSE', { heartRate: 90 }, A)).status, 400);
  // Only a doctor starts the stay
  assert.equal((await call('post', '/admissions/:admissionId/stays', 'NURSE', { level: 'ICU' }, A)).status, 403);
  assert.equal((await call('post', '/admissions/:admissionId/stays', 'DOCTOR', { level: 'XYZ' }, A)).status, 400);
  const st = await call('post', '/admissions/:admissionId/stays', 'DOCTOR', { level: 'ICU', reason: 'Fictional eclampsia' }, A);
  assert.equal(st.status, 201);
  assert.equal((await call('post', '/admissions/:admissionId/stays', 'DOCTOR', { level: 'HDU' }, A)).status, 409, 'one active stay');

  // Observations
  const t0 = new Date(Date.now() - 2 * 3600e3);
  let r = await call('post', '/admissions/:admissionId/observations', 'NURSE', { recordedAt: t0.toISOString(), heartRate: 88, gcsEye: 4, gcsVerbal: 5, gcsMotor: 6, urineMl: 80 }, A);
  assert.equal(r.status, 201);
  assert.equal(r.body.gcs, 'E4V5M6 = 15');
  assert.equal(db.notes.length, 0);
  assert.equal((await call('post', '/admissions/:admissionId/observations', 'NURSE', { gcsEye: 4 }, A)).status, 400, 'partial GCS refused');
  assert.equal((await call('post', '/admissions/:admissionId/observations', 'NURSE', { spo2: 150 }, A)).status, 400, 'impossible SpO2');
  assert.equal((await call('post', '/admissions/:admissionId/observations', 'NURSE', {}, A)).status, 400, 'empty');
  r = await call('post', '/admissions/:admissionId/observations', 'NURSE', { bloodPressureSystolic: 82, bloodPressureDiastolic: 48, gcsEye: 3, gcsVerbal: 3, gcsMotor: 5, urineMl: 30 }, A);
  assert.equal(r.status, 201);
  assert.equal(r.body.urineMlPerHour, 15, '30 ml over 2 h');
  assert.ok(r.body.alerts.some(a => /GCS fell from 15 to 11/.test(a.text)));
  assert.equal(db.notes.length, 1, 'doctors paged once');
  assert.deepEqual(db.notes[0].roles, ['DOCTOR']);
  assert.match(db.notes[0].body, /MAP 59/);

  // Infusions
  r = await call('post', '/admissions/:admissionId/infusions', 'NURSE', { drug: 'Noradrenaline', concentration: '4 mg in 50 ml', rateMlHr: 5 }, A);
  assert.equal(r.status, 201);
  r = await call('patch', '/infusions/:id', 'NURSE', { rateMlHr: 8, dose: '0.1 µg/kg/min' }, { id: r.body.id });
  assert.equal(r.body.rateMlHr, 8);
  // Every change is logged with the old and new rate, the time and who changed it.
  assert.deepEqual(db.changes.map(c => [c.action, c.fromRateMlHr ?? null, c.toRateMlHr, c.changedById]), [['START', null, 5, 'u-NURSE'], ['CHANGE', 5, 8, 'u-NURSE']]);
  assert.equal(db.changes[1].toDose, '0.1 µg/kg/min');
  assert.ok(db.changes[1].changedAt instanceof Date);
  assert.equal((await call('patch', '/infusions/:id', 'NURSE', { rateMlHr: 8 }, { id: r.body.id })).status, 400, 'same rate is not a change');

  rejectNextWrite = true;
  assert.equal((await call('patch', '/infusions/:id', 'DOCTOR', { rateMlHr: 12 }, { id: r.body.id })).status, 409, 'serialization conflict rejected');
  assert.equal(db.inf[0].rateMlHr, 8);
  assert.equal(db.changes.length, 2, 'no audit record from a rejected write');
  assert.equal((await call('patch', '/infusions/:id', 'NURSE', { rateMlHr: 'bad' }, { id: r.body.id })).status, 400);

  // SOFA: doctor only, computed on the server
  assert.equal((await call('post', '/admissions/:admissionId/sofa', 'NURSE', { gcs: 11 }, A)).status, 403);
  r = await call('post', '/admissions/:admissionId/sofa', 'DOCTOR', { gcs: 11, cardiovascular: 3, plateletsK: 90, creatinineUmolL: 200 }, A);
  assert.equal(r.status, 201);
  assert.equal(r.body.score.total, 2 + 3 + 2 + 2);
  assert.equal((await call('post', '/admissions/:admissionId/sofa', 'DOCTOR', { gcs: 20 }, A)).status, 400);

  // Change level, then end: infusions stop
  r = await call('patch', '/stays/:id', 'DOCTOR', { level: 'HDU' }, { id: st.body.id });
  assert.equal(r.body.level, 'HDU');
  assert.equal((await call('patch', '/stays/:id', 'DOCTOR', { end: true, outcome: 'Gone' }, { id: st.body.id })).status, 400);
  r = await call('patch', '/stays/:id', 'DOCTOR', { end: true, outcome: 'Stepped down to ward' }, { id: st.body.id });
  assert.ok(r.body.endedAt);
  assert.ok(db.inf.every(i => i.stoppedAt), 'running infusions stopped when the stay ends');
  assert.deepEqual(db.changes.slice(-1).map(c => [c.action, c.fromRateMlHr, c.changedById]), [['STOP', 8, 'u-DOCTOR']], 'stopping is logged with who');
  assert.ok(db.inf.every(i => i.stoppedById === 'u-DOCTOR'));
  assert.equal((await call('patch', '/infusions/:id', 'NURSE', { stop: true }, { id: db.inf[0].id })).status, 400, 'no duplicate STOP');
  assert.equal(db.changes.length, 3);
  assert.equal((await call('post', '/admissions/:admissionId/infusions', 'NURSE', { drug: 'Test', rateMlHr: 10 }, A)).status, 400, 'no infusion after stay end');
  assert.equal((await call('post', '/admissions/:admissionId/observations', 'NURSE', { heartRate: 80 }, A)).status, 400, 'no charting after the stay ends');

  // Discharged patients can't be moved in
  db.admission = { status: 'DISCHARGED' };
  assert.equal((await call('post', '/admissions/:admissionId/stays', 'DOCTOR', { level: 'ICU' }, A)).status, 400);
  console.log('PASS ICU / HDU scoring, alerts, fluid balance and chart routes');
})().catch(e => { console.error(e); process.exit(1); });
