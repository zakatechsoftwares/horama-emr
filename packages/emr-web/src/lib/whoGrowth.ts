/**
 * WHO growth z-scores and reference curves for children (see whoGrowthData.ts):
 * WHO Child Growth Standards 0–5 years, WHO Growth Reference 5–19 years.
 *
 * z = ((x / M)^L − 1) / (L·S)   (L ≠ 0)   or   ln(x / M) / S   (L = 0),
 * with WHO's restricted adjustment beyond ±3 SD for weight and BMI (the LMS curve is
 * stretched there, so WHO measures the distance in units of the 2→3 SD gap).
 */
import { WHO_LMS, type Lms } from "./whoGrowthData";

export type GrowthMeasure = "weight" | "height" | "bmi" | "ofc";
export type GrowthSex = "male" | "female";

export const GROWTH_MEASURE_LABELS: Record<GrowthMeasure, { title: string; unit: string }> = {
  weight: { title: "Weight-for-age", unit: "kg" },
  height: { title: "Length/height-for-age", unit: "cm" },
  bmi: { title: "BMI-for-age", unit: "kg/m²" },
  ofc: { title: "Head circumference-for-age", unit: "cm" },
};

const DAYS_PER_MONTH = 30.4375;

/** Oldest age (months) WHO publishes each measure for. */
export const MAX_MONTHS: Record<GrowthMeasure, number> = {
  weight: WHO_LMS.weight.male.length - 1,
  height: WHO_LMS.height.male.length - 1,
  bmi: WHO_LMS.bmi.male.length - 1,
  ofc: WHO_LMS.ofc.male.length - 1,
};

/** LMS at an age in (fractional) months, interpolated between monthly rows; null outside the table. */
export function lmsAt(measure: GrowthMeasure, sex: GrowthSex, ageMonths: number): Lms | null {
  const t = WHO_LMS[measure][sex];
  if (ageMonths < 0 || ageMonths > t.length - 1) return null;
  const i = Math.floor(ageMonths);
  if (i >= t.length - 1) return t[t.length - 1];
  const f = ageMonths - i;
  const a = t[i];
  const b = t[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Measurement at a given z (the reference curve). */
export function valueAtZ([L, M, S]: Lms, z: number): number {
  return L === 0 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L);
}

export function zScore(measure: GrowthMeasure, sex: GrowthSex, ageMonths: number, value: number): number | null {
  const lms = lmsAt(measure, sex, ageMonths);
  if (!lms || !(value > 0)) return null;
  const [L, M, S] = lms;
  let z = L === 0 ? Math.log(value / M) / S : (Math.pow(value / M, L) - 1) / (L * S);
  if (measure === "weight" || measure === "bmi") {
    if (z > 3) {
      const sd3 = valueAtZ(lms, 3);
      z = 3 + (value - sd3) / (sd3 - valueAtZ(lms, 2));
    } else if (z < -3) {
      const sd3n = valueAtZ(lms, -3);
      z = -3 + (value - sd3n) / (valueAtZ(lms, -2) - sd3n);
    }
  }
  return Math.round(z * 100) / 100 || 0;
}

export function ageInMonths(dob: string | Date, on: string | Date): number {
  return (new Date(on).getTime() - new Date(dob).getTime()) / (24 * 60 * 60 * 1000) / DAYS_PER_MONTH;
}

export interface GrowthFlag { severity: "severe" | "moderate"; label: string }

/** WHO interpretation of a z-score (BMI cut-offs differ under / over 5 years). */
export function interpretZ(measure: GrowthMeasure, z: number | null, ageMonths: number): GrowthFlag | null {
  if (z == null) return null;
  switch (measure) {
    case "weight":
      if (z < -3) return { severity: "severe", label: "Severely underweight" };
      if (z < -2) return { severity: "moderate", label: "Underweight" };
      return null;
    case "height":
      if (z < -3) return { severity: "severe", label: "Severely stunted" };
      if (z < -2) return { severity: "moderate", label: "Stunted" };
      return null;
    case "ofc":
      if (z < -3) return { severity: "severe", label: "Severe microcephaly" };
      if (z < -2) return { severity: "moderate", label: "Microcephaly" };
      if (z > 3) return { severity: "severe", label: "Severe macrocephaly" };
      if (z > 2) return { severity: "moderate", label: "Macrocephaly" };
      return null;
    case "bmi":
      if (z < -3) return { severity: "severe", label: ageMonths < 60 ? "Severely wasted" : "Severe thinness" };
      if (z < -2) return { severity: "moderate", label: ageMonths < 60 ? "Wasted" : "Thinness" };
      if (ageMonths < 60) {
        if (z > 3) return { severity: "severe", label: "Obese" };
        if (z > 2) return { severity: "moderate", label: "Overweight" };
      } else {
        if (z > 2) return { severity: "severe", label: "Obese" };
        if (z > 1) return { severity: "moderate", label: "Overweight" };
      }
      return null;
  }
}
