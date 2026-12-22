// Specialty-module dropdowns list patients on admission or on today's triage queue.
const assert = require('node:assert/strict');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}
(async () => {
  const seen = {};
  const P = (id, firstName, lastName, gender = 'FEMALE') => ({ id, firstName, lastName, hospitalNumber: 'H-' + id, gender, dob: null });
  mock('lib/prisma', { default: {
    admission: { findMany: async (a) => { seen.admission = a; return [
      { id: 'adm1', patient: P('p1', 'Ada', 'Eze'), ward: { name: 'Female Ward' }, bed: { bedNo: '4' } },
      { id: 'adm2', patient: P('p2', 'Bola', 'Ade'), ward: null, bed: null },
    ]; } },
    visit: { findMany: async (a) => { seen.visit = a; return [
      { status: 'WAITING_TRIAGE', queueNumber: 3, patient: P('p3', 'Chidi', 'Obi', 'MALE') },
      { status: 'WAITING_DOCTOR', queueNumber: 1, patient: P('p4', 'Dayo', 'Bello') },
      { status: 'WAITING_DOCTOR', queueNumber: 2, patient: P('p1', 'Ada', 'Eze') }, // also admitted
    ]; } },
  } });
  const { listCurrentPatients, startOfTodayWAT } = require('../dist/lib/currentPatients');

  const all = await listCurrentPatients();
  assert.deepEqual(all.map((p) => p.id), ['p2', 'p4', 'p1', 'p3'], 'one entry per patient, sorted by surname');
  const ada = all.find((p) => p.id === 'p1');
  assert.equal(ada.source, 'ADMITTED'); assert.equal(ada.admissionId, 'adm1'); assert.equal(ada.where, 'Admitted · Female Ward · bed 4');
  assert.equal(all.find((p) => p.id === 'p2').where, 'Admitted · Ward not assigned');
  assert.equal(all.find((p) => p.id === 'p3').source, 'AWAITING_TRIAGE');
  assert.match(all.find((p) => p.id === 'p4').where, /triaged/);
  assert.deepEqual(seen.admission.where.status.in, ['ACTIVE', 'PENDING_BED_ASSIGNMENT']);
  assert.deepEqual(seen.visit.where.status.notIn, ['COMPLETED', 'CANCELLED']);
  assert.equal(seen.visit.where.checkedOutAt, null);

  await listCurrentPatients({ gender: 'MALE' });
  assert.equal(seen.admission.where.patient.gender, 'MALE'); assert.equal(seen.visit.where.patient.gender, 'MALE');

  seen.visit = null;
  const icu = await listCurrentPatients({ admittedOnly: true });
  assert.equal(seen.visit, null, 'ICU does not look at the clinic queue');
  assert.ok(icu.every((p) => p.source === 'ADMITTED'));

  // Midnight in Nigeria: 23:30 UTC on the 21st is 00:30 WAT on the 22nd.
  assert.equal(startOfTodayWAT(new Date('2026-12-21T23:30:00Z')).toISOString(), '2026-12-21T23:00:00.000Z');
  assert.equal(startOfTodayWAT(new Date('2026-12-22T17:00:00Z')).toISOString(), '2026-12-21T23:00:00.000Z');
  console.log('current-patients: ok');
})().catch((e) => { console.error(e); process.exit(1); });
