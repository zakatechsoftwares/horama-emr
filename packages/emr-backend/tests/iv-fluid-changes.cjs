// Ward IV fluids: every start, drip-rate change and stop is logged with old/new rate, time and staff.
const assert = require('node:assert/strict');
const path = require('node:path');
const db = { admins: [], changes: [] };
let id = 0;
const prismaMock = {
  $transaction: async (ops) => Promise.all(ops),
  prescriptionLine: { findUnique: async () => ({ status: 'DISPENSED' }) },
  ivFluidAdministration: {
    create: async ({ data }) => { const { changes, ...rest } = data; const a = { id: 'a' + ++id, stoppedAt: null, startedAt: new Date(), ...rest }; db.admins.push(a); if (changes) db.changes.push({ administrationId: a.id, ...changes.create }); return a; },
    findUnique: async ({ where }) => { const a = db.admins.find((x) => x.id === where.id); return a ? { ...a } : null; },
    update: async ({ where, data }) => Object.assign(db.admins.find((x) => x.id === where.id), data),
  },
  ivFluidChange: { create: async ({ data }) => { db.changes.push(data); return data; } },
};
require.cache[require.resolve('../dist/lib/prisma')] = { loaded: true, exports: { __esModule: true, default: prismaMock, prisma: prismaMock } };
const router = require('../dist/controllers/inpatientController').default;
const call = async (method, p, role, body, params) => {
  const layer = router.stack.find((l) => l.route?.path === p && l.route.methods[method]);
  assert.ok(layer, `${method} ${p}`);
  let status = 200, out;
  const res = { status(c) { status = c; return this; }, json(b) { out = b; return this; }, headersSent: false };
  const req = { method: method.toUpperCase(), params, body, user: { id: 'u-' + role, role } };
  const stack = layer.route.stack;
  for (const s of stack) { let next = false; await s.handle(req, res, () => { next = true; }); if (!next) break; }
  return { status, body: out };
};
(async () => {
  let r = await call('post', '/admissions/:id/iv-fluids/:prescriptionLineId', 'NURSE', { dropsPerMinute: 20, volumeMl: 500 }, { id: 'adm1', prescriptionLineId: 'l1' });
  assert.equal(r.status, 201);
  const aid = r.body.id;
  r = await call('patch', '/iv-fluids/:id', 'DOCTOR', { dropsPerMinute: 30, reason: 'Hypotension' }, { id: aid });
  assert.equal(r.status, 200);
  assert.equal(db.admins[0].dropsPerMinute, 30);
  assert.equal((await call('patch', '/iv-fluids/:id', 'NURSE', { dropsPerMinute: 30 }, { id: aid })).status, 400, 'same rate is not a change');
  assert.equal((await call('patch', '/iv-fluids/:id', 'NURSE', { dropsPerMinute: 900 }, { id: aid })).status, 400, 'implausible rate refused');
  r = await call('patch', '/iv-fluids/:id', 'NURSE', { stop: true, notes: 'Completed' }, { id: aid });
  assert.equal(db.admins[0].stoppedById, 'u-NURSE');
  assert.deepEqual(db.changes.map((c) => [c.action, c.fromDropsPerMinute ?? null, c.toDropsPerMinute, c.changedById, c.reason ?? null]), [
    ['START', null, 20, 'u-NURSE', null],
    ['CHANGE', 20, 30, 'u-DOCTOR', 'Hypotension'],
    ['STOP', 30, 0, 'u-NURSE', 'Completed'],
  ]);
  assert.ok(db.changes.slice(1).every((c) => c.changedAt instanceof Date));
  console.log('iv-fluid-changes: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
