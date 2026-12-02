/**
 * Result flags for lab parameters: is a value low, high, or critical?
 *
 * The flag is worked out on the result form when lab staff enter a value — from the
 * parameter's reference interval (picking the patient's sex-specific range when the
 * ranges are labelled "Male"/"Female") and its critical limits — and lab staff can
 * override it. It's saved with the result (resultData.parameters[].flag) so the
 * printed report shows exactly what was authorised.
 */
export type LabFlag = "" | "LOW" | "HIGH" | "CRITICAL_LOW" | "CRITICAL_HIGH";

export const FLAG_LABEL: Record<LabFlag, string> = {
  "": "",
  LOW: "L",
  HIGH: "H",
  CRITICAL_LOW: "CRITICAL LOW",
  CRITICAL_HIGH: "CRITICAL HIGH",
};

export const isCritical = (f?: string | null) => f === "CRITICAL_LOW" || f === "CRITICAL_HIGH";

/** Leading number of a result value ("6.4", "6.4 x10^9", "<5"), or null if not numeric. */
export function numericValue(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = String(value).trim().match(/^[<>≤≥]?\s*(-?\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

/** Parses "12-16", "12 – 16", "<5", "> 40", "≤ 200" into bounds. */
export function parseRange(text: string | null | undefined): { low?: number; high?: number } | null {
  if (!text) return null;
  const t = String(text).replace(/,/g, "").trim();
  let m = t.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (m) return { low: Number(m[1]), high: Number(m[2]) };
  m = t.match(/^(?:<|≤|<=|up to)\s*(-?\d+(?:\.\d+)?)/i);
  if (m) return { high: Number(m[1]) };
  m = t.match(/^(?:>|≥|>=)\s*(-?\d+(?:\.\d+)?)/i);
  if (m) return { low: Number(m[1]) };
  return null;
}

/** The reference interval text that applies to this patient. */
export function applicableRange(
  p: { refRange?: string | null; referenceRanges?: { label: string; rangeText: string }[] },
  gender?: string | null
): string | null {
  const ranges = p.referenceRanges || [];
  if (ranges.length > 0) {
    const g = (gender || "").toUpperCase();
    const sexWord = g.startsWith("F") ? "female" : g.startsWith("M") ? "male" : "";
    const match = sexWord
      ? ranges.find((r) => new RegExp(`\\b${sexWord}\\b`, "i").test(r.label))
      : undefined;
    return (match || ranges[0]).rangeText;
  }
  return p.refRange || null;
}

export function computeFlag(
  p: { value?: string; refRange?: string | null; referenceRanges?: { label: string; rangeText: string }[]; criticalLow?: number | null; criticalHigh?: number | null },
  gender?: string | null
): LabFlag {
  const v = numericValue(p.value);
  if (v === null) return "";
  if (p.criticalLow != null && v < p.criticalLow) return "CRITICAL_LOW";
  if (p.criticalHigh != null && v > p.criticalHigh) return "CRITICAL_HIGH";
  const r = parseRange(applicableRange(p, gender));
  if (!r) return "";
  if (r.low !== undefined && v < r.low) return "LOW";
  if (r.high !== undefined && v > r.high) return "HIGH";
  return "";
}

/** A reference range that may say who it applies to (age band in days, sex). */
export interface ScopedRange {
  label: string;
  rangeText: string;
  minAgeDays?: number | null;
  maxAgeDays?: number | null;
  sex?: string | null;
}

const isScoped = (r: ScopedRange) => r.minAgeDays != null || r.maxAgeDays != null || !!r.sex;

/**
 * The ranges to show for this patient. When a parameter has ranges marked with an
 * age band and/or sex (e.g. children's ranges), the one matching the patient is
 * picked — age-and-sex over age-only over sex-only — and the others are dropped;
 * if none matches, the unmarked ranges (the usual adult ones) are kept. Parameters
 * with no marked ranges are unchanged. Lab staff can still edit the result's ranges.
 */
export function rangesForPatient<T extends ScopedRange>(ranges: T[] | undefined, gender: string | null | undefined, ageDays: number | null): T[] {
  const list = ranges || [];
  if (!list.some(isScoped)) return list;
  const g = (gender || "").toUpperCase();
  const fits = (r: T) =>
    isScoped(r) &&
    (r.sex ? r.sex === g : true) &&
    (r.minAgeDays != null ? ageDays != null && ageDays >= r.minAgeDays : true) &&
    (r.maxAgeDays != null ? ageDays != null && ageDays < r.maxAgeDays : true);
  const score = (r: T) => (r.sex ? 1 : 0) + (r.minAgeDays != null || r.maxAgeDays != null ? 2 : 0);
  const matches = list.filter(fits).sort((a, b) => score(b) - score(a));
  if (matches.length > 0) return [matches[0]];
  return list.filter((r) => !isScoped(r));
}

/** Age in completed days on a date (null when the date of birth is unknown). */
export function ageInDays(dob: string | Date | null | undefined, on: string | Date = new Date()): number | null {
  if (!dob) return null;
  const d = Math.floor((new Date(on).getTime() - new Date(dob).getTime()) / 86400000);
  return isNaN(d) || d < 0 ? null : d;
}
