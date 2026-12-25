// Cloud: thumbprint consent is part of the Premium plan; the hospital's switch alone isn't enough.
process.env.CLOUD_TENANT_MODE = 'on';
const assert = require('node:assert/strict');
let tier = 3, switchOn = true;
const prismaMock = {
  $queryRaw: async (strings) => {
    const q = strings.join('');
    if (q.includes('horama_plan_tier')) return [{ p: { code: 'x', name: ['', 'Basic', 'Standard', 'Premium'][tier], tier } }];
    if (q.includes('consent_capture_settings')) return [{ e: switchOn }];
    throw new Error('unexpected query ' + q);
  },
};
require.cache[require.resolve('../dist/lib/prisma')] = { loaded: true, exports: { __esModule: true, default: prismaMock, prisma: prismaMock } };
const { runInHospital } = require('../dist/lib/tenant');
const { resetPlanCache } = require('../dist/lib/planGate');
const t = require('../dist/lib/thumbprintSetting');
const A = '10000000-0000-4000-8000-000000000001';
(async () => {
  for (const [plan, on, expected] of [[3, true, true], [3, false, false], [2, true, false], [1, true, false]]) {
    tier = plan; switchOn = on; resetPlanCache();
    assert.equal(await runInHospital(A, () => t.thumbprintEnabled()), expected, `tier ${plan}, switch ${on}`);
    assert.equal(await runInHospital(A, () => t.thumbprintPlanOk()), plan >= 3);
  }
  assert.equal(t.THUMBPRINT_PLAN, 'Premium');
  console.log('thumbprint-plan: ok');
})().catch((e) => { console.error(e); process.exit(1); });
