// WHO weight-for-length / weight-for-height z-scores (Child Growth Standards 2006).
const assert = require('node:assert/strict');
const s = require('@emr/shared');
const on = '2026-12-22';
const at = (t, cm, sd) => { const i = Math.round((cm - t.start) * 10); return t.M[i] * Math.pow(1 + t.L * t.S[i] * sd, 1 / t.L); };

// The median weight is z 0; the −2 SD weight is z −2 (boy, 9 months, 75 cm, lying).
assert.equal(s.weightForLengthZ(at(s.WHO_WFL_MALE, 75, 0), 75, 'MALE', '2026-03-01', on).z, 0);
assert.equal(s.weightForLengthZ(at(s.WHO_WFL_MALE, 75, -2), 75, 'MALE', '2026-03-01', on).z, -2);
// Girl aged 3 uses weight-for-height.
const g = s.weightForLengthZ(at(s.WHO_WFH_FEMALE, 95, -2.5), 95, 'FEMALE', '2023-10-01', on);
assert.equal(g.indicator, 'WFH'); assert.equal(g.z, -2.5); assert.equal(g.level, 'WASTING');
// Beyond −3 SD: WHO restricted method (distance measured in the −2 to −3 SD gap).
const t = s.WHO_WFL_MALE, w3 = at(t, 75, -3), gap = at(t, 75, -2) - w3;
assert.equal(s.weightForLengthZ(w3 - gap, 75, 'MALE', '2026-03-01', on).z, -4);
assert.equal(s.weightForLengthZ(w3 - gap, 75, 'MALE', '2026-03-01', on).level, 'SEVERE_WASTING');
const up = at(t, 75, 3) + (at(t, 75, 3) - at(t, 75, 2));
assert.equal(s.weightForLengthZ(up, 75, 'MALE', '2026-03-01', on).z, 4);
// Levels.
assert.equal(s.weightForLengthZ(at(t, 75, 1.5), 75, 'MALE', '2026-03-01', on).level, 'RISK_OVERWEIGHT');
assert.equal(s.weightForLengthZ(at(t, 75, 2.5), 75, 'MALE', '2026-03-01', on).level, 'OVERWEIGHT');
// Not calculated: 5 years or older, unknown sex, outside the table, missing values.
assert.equal(s.weightForLengthZ(16, 105, 'MALE', '2020-01-01', on), null);
assert.equal(s.weightForLengthZ(9, 75, null, '2026-03-01', on), null);
assert.equal(s.weightForLengthZ(2, 44, 'MALE', '2026-11-01', on), null);
assert.equal(s.weightForLengthZ('', 75, 'MALE', '2026-03-01', on), null);
// Table sizes: 45–110 cm and 65–120 cm in 0.1 cm steps.
assert.equal(s.WHO_WFL_FEMALE.M.length, 651); assert.equal(s.WHO_WFH_MALE.M.length, 551);
console.log('wfl: ok');
