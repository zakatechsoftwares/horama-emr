// Fertility records close on antenatal booking, delivery, or 12 months without activity.
const assert = require('node:assert/strict');
function mock(name, exports) {
  require.cache[require.resolve('../dist/' + name)] = { loaded: true, exports: { __esModule: true, ...exports } };
}
(async () => {
  const calls = [];
  let couples = [{ id: 'c1', femalePatientId: 'w1', status: 'PREGNANT' }];
  let stale = [];
  mock('lib/prisma', { default: {
    fertilityCouple: {
      updateMany: async (a) => { calls.push(['couple', a]); const hit = couples.filter(c => (a.where.femalePatientId ? c.femalePatientId === a.where.femalePatientId && a.where.status.in.includes(c.status) : a.where.id.in.includes(c.id))); hit.forEach(c => Object.assign(c, a.data)); return { count: hit.length }; },
      findMany: async (a) => { calls.push(['find', a]); return stale; },
    },
    fertilityCycle: { updateMany: async (a) => { calls.push(['cycle', a]); return { count: 1 }; } },
  } });
  const lib = require('../dist/lib/fertilityAutoClose');

  // Booking / delivery close open (ACTIVE or PREGNANT) records and their open cycles
  assert.equal(await lib.closeFertilityRecordsFor('w1', 'Booked for antenatal care'), 1);
  assert.equal(couples[0].status, 'CLOSED');
  assert.equal(couples[0].closeReason, 'Booked for antenatal care');
  assert.ok(couples[0].closedAt instanceof Date);
  assert.deepEqual(calls[0][1].where.status.in, ['ACTIVE', 'PREGNANT']);
  assert.equal(calls[1][0], 'cycle', 'open cycles closed too');
  calls.length = 0;
  assert.equal(await lib.closeFertilityRecordsFor('w1', 'Delivered'), 0, 'already closed: nothing');
  assert.equal(calls.length, 1, 'no cycle update when nothing closed');
  assert.equal(await lib.closeFertilityRecordsFor('nobody', 'Delivered'), 0);

  // Never throws into the booking / delivery workflow
  require.cache[require.resolve('../dist/lib/prisma')].exports.default.fertilityCouple.updateMany = async () => { throw new Error('db down'); };
  const orig = console.error; console.error = () => {};
  assert.equal(await lib.closeFertilityRecordsFor('w1', 'Delivered'), 0);
  console.error = orig;

  // Inactivity: only ACTIVE records older than 12 months with no recent cycle, scan or semen analysis
  calls.length = 0;
  couples = [{ id: 'old', status: 'ACTIVE' }];
  stale = [{ id: 'old' }];
  require.cache[require.resolve('../dist/lib/prisma')].exports.default.fertilityCouple.updateMany = async (a) => { calls.push(['couple', a]); return { count: a.where.id.in.length }; };
  const now = new Date('2026-12-20T12:00:00Z');
  assert.equal(await lib.closeInactiveFertilityRecords(now), 1);
  const find = calls.find(c => c[0] === 'find')[1].where;
  assert.equal(find.status, 'ACTIVE', 'pregnant records are not closed for inactivity');
  assert.equal(find.updatedAt.lt.toISOString(), '2025-12-20T12:00:00.000Z');
  assert.ok(find.semenAnalyses.none && find.cycles.none);
  assert.equal(calls.find(c => c[0] === 'couple')[1].data.closeReason, 'No activity for 12 months');
  stale = [];
  assert.equal(await lib.closeInactiveFertilityRecords(now), 0);
  console.log('PASS fertility records close on antenatal booking, delivery and 12 months of inactivity');
})().catch(e => { console.error(e); process.exit(1); });
