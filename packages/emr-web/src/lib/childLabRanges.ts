/**
 * STARTER children's reference ranges for a few common FBC parameters, offered on the
 * lab parameter form ("Add children's ranges"). They are only saved when lab staff
 * save the parameter — check them against your analyser/laboratory's own ranges.
 * Source: The Harriet Lane Handbook (haematology reference values, conventional units).
 * Age bands are [min, max) in days.
 */
export interface ChildRange { label: string; rangeText: string; minAgeDays: number; maxAgeDays: number; sex?: "MALE" | "FEMALE" }

const D = 1, M = 30.4375, Y = 365.25;
const r = (label: string, rangeText: string, min: number, max: number, sex?: "MALE" | "FEMALE"): ChildRange =>
  ({ label, rangeText, minAgeDays: Math.round(min), maxAgeDays: Math.round(max), ...(sex ? { sex } : {}) });

export const CHILD_RANGE_TEMPLATES: { match: RegExp; unitHint: RegExp; unitLabel: string; ranges: ChildRange[] }[] = [
  {
    match: /^(h(a)?emoglobin|hb|hgb)\b/i, unitHint: /g\/dl/i, unitLabel: "g/dL",
    ranges: [
      r("Newborn 0–3 days", "14.5 - 22.5", 0, 4 * D),
      r("4 days–1 month", "13.4 - 19.8", 4 * D, 1 * M),
      r("1–2 months", "10.7 - 17.1", 1 * M, 2 * M),
      r("2–3 months", "9.4 - 13.0", 2 * M, 3 * M),
      r("3–6 months", "9.5 - 14.1", 3 * M, 6 * M),
      r("6 months–2 years", "10.5 - 13.5", 6 * M, 2 * Y),
      r("2–6 years", "11.5 - 13.5", 2 * Y, 6 * Y),
      r("6–12 years", "11.5 - 15.5", 6 * Y, 12 * Y),
      r("Girls 12–16 years", "12.0 - 16.0", 12 * Y, 16 * Y, "FEMALE"),
      r("Boys 12–16 years", "13.0 - 16.0", 12 * Y, 16 * Y, "MALE"),
    ],
  },
  {
    match: /^(pcv|packed cell|h(a)?ematocrit|hct)\b/i, unitHint: /%/, unitLabel: "%",
    ranges: [
      r("Newborn 0–3 days", "45 - 67", 0, 4 * D),
      r("4 days–1 month", "41 - 65", 4 * D, 1 * M),
      r("1–2 months", "33 - 55", 1 * M, 2 * M),
      r("2–3 months", "28 - 41", 2 * M, 3 * M),
      r("3–6 months", "29 - 41", 3 * M, 6 * M),
      r("6 months–2 years", "33 - 39", 6 * M, 2 * Y),
      r("2–6 years", "34 - 40", 2 * Y, 6 * Y),
      r("6–12 years", "35 - 45", 6 * Y, 12 * Y),
      r("Girls 12–16 years", "36 - 46", 12 * Y, 16 * Y, "FEMALE"),
      r("Boys 12–16 years", "37 - 49", 12 * Y, 16 * Y, "MALE"),
    ],
  },
  {
    match: /^(wbc|white|total white|tlc|total leu)/i, unitHint: /10\^?9|x10|×10|\/l|10\*9/i, unitLabel: "×10⁹/L",
    ranges: [
      r("Newborn 0–3 days", "9.0 - 30.0", 0, 4 * D),
      r("4 days–1 month", "5.0 - 21.0", 4 * D, 1 * M),
      r("1–6 months", "5.0 - 19.5", 1 * M, 6 * M),
      r("6 months–2 years", "6.0 - 17.5", 6 * M, 2 * Y),
      r("2–6 years", "5.5 - 15.5", 2 * Y, 6 * Y),
      r("6–12 years", "4.5 - 13.5", 6 * Y, 12 * Y),
      r("12–16 years", "4.5 - 11.0", 12 * Y, 16 * Y),
    ],
  },
];

export const childRangeTemplate = (name: string) => CHILD_RANGE_TEMPLATES.find((t) => t.match.test(name.trim())) || null;

/** Days → the clearest unit for display/editing. */
export function daysToAge(days: number | null | undefined): { value: string; unit: "days" | "months" | "years" } {
  if (days == null) return { value: "", unit: "years" };
  if (days % 365 === 0 || days % 366 === 0 || Math.abs(days / 365.25 - Math.round(days / 365.25)) < 0.01) {
    if (days >= 365) return { value: String(Math.round(days / 365.25)), unit: "years" };
  }
  if (days >= 28 && Math.abs(days / 30.4375 - Math.round(days / 30.4375)) < 0.05) return { value: String(Math.round(days / 30.4375)), unit: "months" };
  return { value: String(days), unit: "days" };
}

export const ageToDays = (value: string, unit: "days" | "months" | "years"): number | null => {
  if (value.trim() === "" || isNaN(Number(value))) return null;
  const n = Number(value);
  return Math.round(unit === "years" ? n * 365.25 : unit === "months" ? n * 30.4375 : n);
};
