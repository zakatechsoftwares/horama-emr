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
