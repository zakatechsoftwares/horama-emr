// Zakatech EMR Cloud: which plan tier each module needs (owner decision, 19 Dec 2026).
//   1 Basic    — outpatient clinic: registration, consultation, prescriptions, lab, radiology reports,
//                pharmacy and stock, billing and payments, wallets and family accounts, antenatal care,
//                medical reports, requisitions, staff and settings.
//   2 Standard — + admissions, wards and inpatient care, labour ward and newborns, theatre, blood
//                transfusion, HMO and corporate accounts, duty roster and handovers, expense approvals.
//   3 Premium  — + payroll.
// Paths are relative to /api. Pure: shared by the API gate and its tests.
const RULES: Array<[RegExp, 2 | 3]> = [
  [/^\/finance\/(?:payroll|set-pin|wallet-balance)(?:\/|$)/i, 3],
  [/^\/finance\/expenses(?:\/|$)/i, 2],
  [/^\/(?:admissions|wards|inpatient|labour|neonatal|operation-notes|theater|blood-transfusion|hmo|claims|corporate|roster|handovers)(?:\/|$)/i, 2],
  [/^\/reports\/insurance(?:\/|$)/i, 2],
];
export const PLAN_NAMES: Record<1 | 2 | 3, string> = { 1: "Basic", 2: "Standard", 3: "Premium" };

/** The lowest tier that may use this API path (1 = every plan). */
export function requiredTier(path: string): 1 | 2 | 3 {
  for (const [re, tier] of RULES) if (re.test(path)) return tier;
  return 1;
}
