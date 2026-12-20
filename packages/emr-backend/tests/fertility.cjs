// Fertility clinic: WHO 2021 semen classification, follicle tracking, couples and cycles.
const assert = require('node:assert/strict');
const { classifySemen, follicleSummary, parseFollicles } = require('@emr/shared');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}

// Semen (WHO 2021 lower reference limits)
const normal = classifySemen({ volumeMl: 2.5, concentrationMPerMl: 40, totalMotilityPct: 55, progressivePct: 45, morphologyNormalPct: 6, vitalityPct: 70, ph: 7.6 });
assert.equal(normal.diagnosis, 'Normozoospermia');
assert.equal(normal.totalCount, 100);
assert.equal(normal.normal, true);
assert.equal(classifySemen({ volumeMl: 2, concentrationMPerMl: 15, progressivePct: 40, morphologyNormalPct: 5 }).diagnosis, 'Oligozoospermia');
assert.equal(classifySemen({ volumeMl: 1, concentrationMPerMl: 30, progressivePct: 40, morphologyNormalPct: 5 }).diagnosis, 'Oligozoospermia', 'total count 30 < 39');
assert.equal(classifySemen({ volumeMl: 2, concentrationMPerMl: 30, progressivePct: 25, morphologyNormalPct: 5 }).diagnosis, 'Asthenozoospermia');
assert.equal(classifySemen({ volumeMl: 2, concentrationMPerMl: 30, progressivePct: 40, morphologyNormalPct: 3 }).diagnosis, 'Teratozoospermia');
assert.equal(classifySemen({ volumeMl: 2, concentrationMPerMl: 10, progressivePct: 20, morphologyNormalPct: 2 }).diagnosis, 'Oligoasthenoteratozoospermia (OAT)');
assert.equal(classifySemen({ volumeMl: 2, concentrationMPerMl: 3, progressivePct: 40, morphologyNormalPct: 5 }).diagnosis, 'Severe oligozoospermia');
assert.equal(classifySemen({ volumeMl: 2, concentrationMPerMl: 0 }).diagnosis, 'Azoospermia');
assert.equal(classifySemen({ concentrationMPerMl: 30 }).diagnosis, 'Incomplete analysis');
assert.ok(classifySemen({ volumeMl: 2.5, concentrationMPerMl: 40, progressivePct: 45, morphologyNormalPct: 6, wbcMPerMl: 2 }).leukocytospermia);
// Boundaries are inclusive of the limit
assert.equal(classifySemen({ volumeMl: 1.4, concentrationMPerMl: 16, totalMotilityPct: 42, progressivePct: 30, morphologyNormalPct: 4 }).terms.length, 1, '1.4 × 16 = 22.4 M total is low');

// Follicles
assert.deepEqual(parseFollicles('18, 16 14;9/ x 70'), [18, 16, 14, 9]);
let f = follicleSummary([19, 12], [10], 'IUI', 9);
assert.equal(f.lead, 19);
assert.equal(f.triggerReady, true);
f = follicleSummary([17], [12], 'Ovulation induction', 8);
assert.equal(f.triggerReady, false);
f = follicleSummary([18, 16, 15], [14, 14], 'IUI', 9);
assert.ok(f.notes.some(n => n.level === 'URGENT' && /multiple pregnancy/.test(n.text)), '5 ≥ 14 mm on IUI');
f = follicleSummary([18, 15], [10], 'IUI', 9);
assert.ok(f.notes.some(n => n.level === 'WATCH' && /twins/.test(n.text)));
f = follicleSummary([18, 17, 17, 15], [16, 12], 'IVF', 10);
assert.equal(f.triggerReady, true, '3 ≥ 17 mm on IVF');
f = follicleSummary(Array(12).fill(12), Array(10).fill(11), 'ICSI', 10);
assert.ok(f.notes.some(n => n.level === 'URGENT' && /OHSS/.test(n.text)));
f = follicleSummary([19], [], 'IUI', 5);
assert.ok(f.notes.some(n => /Thin endometrium/.test(n.text)));

(async () => {
  const db = { patients: { w1: { gender: 'FEMALE' }, m1: { gender: 'MALE' }, w2: { gender: 'FEMALE' } }, couples: [], semen: [], cycles: [], scans: [] };
  let id = 0;
  mock('lib/prisma', { default: {
    patient: { findUnique: async ({ where }) => db.patients[where.id] || null },
    fertilityCouple: {
      findFirst: async ({ where }) => db.couples.find(c => c.femalePatientId === where.femalePatientId && c.status === where.status) || null,
      findUniqueOrThrow: async ({ where }) => { const c = db.couples.find(x => x.id === where.id); if (!c) throw Object.assign(new Error('nf'), { code: 'P2025' }); return c; },
      create: async ({ data }) => { const c = { id: 'c' + ++id, status: 'ACTIVE', ...data }; db.couples.push(c); return c; },
      update: async ({ where, data }) => Object.assign(db.couples.find(c => c.id === where.id), data),
    },
    semenAnalysis: { create: async ({ data }) => { const s = { id: 's' + ++id, ...data }; db.semen.push(s); return s; } },
    fertilityCycle: {
      findFirst: async ({ where }) => db.cycles.find(c => c.coupleId === where.coupleId && where.status.in.includes(c.status)) || null,
      findUniqueOrThrow: async ({ where }) => db.cycles.find(c => c.id === where.id),
      create: async ({ data }) => { const c = { id: 'y' + ++id, status: 'ACTIVE', ...data }; db.cycles.push(c); return c; },
      update: async ({ where, data }) => Object.assign(db.cycles.find(c => c.id === where.id), data),
    },
    follicleScan: { create: async ({ data }) => { const s = { id: 'f' + ++id, ...data }; db.scans.push(s); return s; } },
  } });
  const router = require('../dist/controllers/fertilityController').default;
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

  // Couples
  assert.equal((await call('post', '/couples', 'NURSE', { femalePatientId: 'w1' })).status, 403);
  assert.equal((await call('post', '/couples', 'DOCTOR', { femalePatientId: 'm1' })).status, 400, 'woman must be female');
  assert.equal((await call('post', '/couples', 'DOCTOR', { femalePatientId: 'w1', malePatientId: 'w2' })).status, 400, 'partner must be male');
  let r = await call('post', '/couples', 'DOCTOR', { femalePatientId: 'w1', malePatientId: 'm1', infertilityType: 'Primary', durationYears: 3 });
  assert.equal(r.status, 201);
  const C = { id: r.body.id };
  r = await call('post', '/couples', 'DOCTOR', { femalePatientId: 'w1', partnerName: 'X' });
  assert.equal(r.status, 409);
  assert.equal(r.body.coupleId, C.id, 'points to the open record');
  assert.equal((await call('patch', '/couples/:id', 'DOCTOR', { diagnoses: ['Witchcraft'] }, C)).status, 400);
  r = await call('patch', '/couples/:id', 'DOCTOR', { diagnoses: ['Male factor', 'Tubal factor'], workup: { amh: '12.5', hsg: 'Bilateral spill', blank: '' } }, C);
  assert.deepEqual(r.body.workup, { amh: '12.5', hsg: 'Bilateral spill' }, 'blank work-up fields dropped');

  // Semen: lab and nurses can enter; scored on the server and linked to his record
  r = await call('post', '/couples/:id/semen', 'LAB_SCIENTIST', { volumeMl: 2, concentrationMPerMl: 10, totalMotilityPct: 30, progressivePct: 20, morphologyNormalPct: 2 }, C);
  assert.equal(r.status, 201);
  assert.equal(r.body.analysis.diagnosis, 'Oligoasthenoteratozoospermia (OAT)');
  assert.equal(r.body.analysis.patientId, 'm1');
  assert.equal((await call('post', '/couples/:id/semen', 'NURSE', { volumeMl: 2 }, C)).status, 400, 'concentration required');
  assert.equal((await call('post', '/couples/:id/semen', 'NURSE', { concentrationMPerMl: 20, totalMotilityPct: 30, progressivePct: 40 }, C)).status, 400, 'progressive ≤ total');
  assert.equal((await call('post', '/couples/:id/semen', 'RECEPTIONIST', { concentrationMPerMl: 20 }, C)).status, 403);

  // Cycles
  const d1 = new Date(Date.now() - 11 * 864e5).toISOString();
  assert.equal((await call('post', '/couples/:id/cycles', 'NURSE', { type: 'IUI', cycleStartDate: d1 }, C)).status, 403);
  assert.equal((await call('post', '/couples/:id/cycles', 'DOCTOR', { type: 'Magic', cycleStartDate: d1 }, C)).status, 400);
  r = await call('post', '/couples/:id/cycles', 'DOCTOR', { type: 'IUI', cycleStartDate: d1, protocol: 'Letrozole D3–7' }, C);
  assert.equal(r.status, 201);
  const Y = { id: r.body.id };
  assert.equal((await call('post', '/couples/:id/cycles', 'DOCTOR', { type: 'IVF', cycleStartDate: d1 }, C)).status, 409, 'one open cycle');

  // Scans
  r = await call('post', '/cycles/:id/scans', 'NURSE', { rightFollicles: '19, 12', leftFollicles: '10', endometriumMm: 9 }, Y);
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.scan.rightFollicles, [19, 12]);
  assert.equal(r.body.summary.triggerReady, true);
  assert.equal((await call('post', '/cycles/:id/scans', 'NURSE', { scannedAt: new Date(Date.now() - 20 * 864e5).toISOString(), rightFollicles: '10' }, Y)).status, 400, 'before day 1');
  assert.equal((await call('post', '/cycles/:id/scans', 'NURSE', {}, Y)).status, 400, 'empty scan');

  // Trigger → IUI → βhCG → outcome
  assert.equal((await call('patch', '/cycles/:id', 'DOCTOR', { action: 'trigger' }, Y)).status, 400, 'drug required');
  r = await call('patch', '/cycles/:id', 'DOCTOR', { action: 'trigger', triggerDrug: 'hCG 5000 IU' }, Y);
  assert.equal(r.body.status, 'TRIGGERED');
  assert.equal((await call('patch', '/cycles/:id', 'DOCTOR', { action: 'transfer', embryosTransferred: 1 }, Y)).status, 400, 'no transfer on IUI');
  r = await call('patch', '/cycles/:id', 'DOCTOR', { action: 'procedure' }, Y);
  assert.equal(r.body.status, 'PROCEDURE_DONE');
  assert.equal(r.body.oocytesRetrieved, null);
  r = await call('post', '/cycles/:id/hcg', 'NURSE', { betaHcg: 250 }, Y);
  assert.equal(r.body.betaHcg, 250);
  r = await call('patch', '/cycles/:id', 'DOCTOR', { action: 'outcome', outcome: 'Clinical pregnancy' }, Y);
  assert.equal(r.body.status, 'COMPLETED');
  assert.equal(db.couples[0].status, 'PREGNANT', 'couple marked pregnant');
  assert.equal((await call('post', '/cycles/:id/scans', 'NURSE', { rightFollicles: '10' }, Y)).status, 400, 'closed cycle');

  // IVF numbers must add up
  db.couples[0].status = 'ACTIVE';
  r = await call('post', '/couples/:id/cycles', 'DOCTOR', { type: 'ICSI', cycleStartDate: d1 }, C);
  const Z = { id: r.body.id };
  assert.equal((await call('patch', '/cycles/:id', 'DOCTOR', { action: 'procedure', oocytesRetrieved: 8, matureOocytes: 10 }, Z)).status, 400);
  r = await call('patch', '/cycles/:id', 'DOCTOR', { action: 'procedure', oocytesRetrieved: 10, matureOocytes: 8, fertilised: 6 }, Z);
  assert.equal(r.body.fertilised, 6);
  assert.equal((await call('patch', '/cycles/:id', 'DOCTOR', { action: 'transfer', embryosTransferred: 2, embryosFrozen: 5 }, Z)).status, 400, 'more than fertilised');
  r = await call('patch', '/cycles/:id', 'DOCTOR', { action: 'transfer', embryosTransferred: 1, embryosFrozen: 3 }, Z);
  assert.equal(r.body.embryosFrozen, 3);
  assert.equal((await call('patch', '/cycles/:id', 'DOCTOR', { action: 'cancel' }, Z)).status, 400, 'reason needed');
  console.log('PASS fertility semen classification, follicle tracking, couples and cycles');
})().catch(e => { console.error(e); process.exit(1); });
