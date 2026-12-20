// Zakatech EMR Cloud: which plan tier each module needs (owner decision, 19 Dec 2026).
//   1 Basic    — outpatient clinic: registration, consultation, prescriptions, lab, radiology reports,
//                pharmacy and stock, billing and payments, wallets and family accounts, antenatal care,
//                medical reports, requisitions, staff and settings.
//   2 Standard — + admissions, wards and inpatient care, labour ward and newborns, blood transfusion,
//                HMO and corporate accounts, shift handovers, expense approvals.
//                ENT clinic (owner decision, 20 Dec 2026).
//   3 Premium  — + theatre and operation notes, duty roster, payroll (owner decision, 19 Dec 2026),
//                fertility clinic (owner decision, 20 Dec 2026).
// ICU / HDU and dialysis are Enterprise only and are not part of Cloud at any tier.
// Paths are relative to /api. Pure: shared by the API gate and its tests.
const RULES: Array<[RegExp, 2 | 3]> = [
  [/^\/finance\/(?:payroll|set-pin|wallet-balance)(?:\/|$)/i, 3],
  [/^\/(?:theater|operation-notes|roster)(?:\/|$)/i, 3],
  [/^\/fertility(?:\/|$)/i, 3],
  [/^\/ent(?:\/|$)/i, 2],
  [/^\/finance\/expenses(?:\/|$)/i, 2],
  [/^\/(?:admissions|wards|inpatient|labour|neonatal|blood-transfusion|hmo|claims|corporate|handovers)(?:\/|$)/i, 2],
  [/^\/reports\/insurance(?:\/|$)/i, 2],
];
export const PLAN_NAMES: Record<1 | 2 | 3, string> = { 1: "Basic", 2: "Standard", 3: "Premium" };

/** The lowest tier that may use this API path (1 = every plan). */
export function requiredTier(path: string): 1 | 2 | 3 {
  for (const [re, tier] of RULES) if (re.test(path)) return tier;
  return 1;
}
