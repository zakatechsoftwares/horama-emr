/**
 * Paediatric consultation content: developmental milestones by age (common
 * screening milestones, around the age most children achieve them) and the shape
 * of the paediatric history saved on the encounter (Encounter.paediatricHistory).
 */

export interface Milestone { id: string; months: number; domain: "Gross motor" | "Fine motor" | "Language" | "Social"; label: string }

export const MILESTONES: Milestone[] = [
  { id: "smile", months: 2, domain: "Social", label: "Social smile" },
  { id: "headControl", months: 4, domain: "Gross motor", label: "Holds head steady" },
  { id: "reaches", months: 5, domain: "Fine motor", label: "Reaches for objects" },
  { id: "babbles", months: 6, domain: "Language", label: "Babbles" },
  { id: "sitsSupport", months: 6, domain: "Gross motor", label: "Sits with support" },
  { id: "sitsAlone", months: 9, domain: "Gross motor", label: "Sits without support" },
  { id: "transfers", months: 9, domain: "Fine motor", label: "Passes objects hand to hand" },
  { id: "name", months: 9, domain: "Social", label: "Responds to name" },
  { id: "pullsStand", months: 12, domain: "Gross motor", label: "Pulls to stand / cruises" },
  { id: "pincer", months: 12, domain: "Fine motor", label: "Pincer grasp" },
  { id: "words", months: 12, domain: "Language", label: "Says 1–2 words (mama, dada)" },
  { id: "waves", months: 12, domain: "Social", label: "Waves bye-bye" },
  { id: "walks", months: 18, domain: "Gross motor", label: "Walks alone" },
  { id: "scribbles", months: 18, domain: "Fine motor", label: "Scribbles" },
  { id: "words6", months: 18, domain: "Language", label: "Says 6 or more words" },
  { id: "runs", months: 24, domain: "Gross motor", label: "Runs" },
  { id: "phrases", months: 24, domain: "Language", label: "Two-word phrases" },
  { id: "spoon", months: 24, domain: "Social", label: "Feeds self with a spoon" },
  { id: "stairs", months: 36, domain: "Gross motor", label: "Climbs stairs, alternating feet" },
  { id: "sentences", months: 36, domain: "Language", label: "Three-word sentences" },
  { id: "toilet", months: 36, domain: "Social", label: "Dry by day (toilet trained)" },
  { id: "hops", months: 48, domain: "Gross motor", label: "Hops on one foot" },
  { id: "drawsPerson", months: 48, domain: "Fine motor", label: "Draws a person (3 parts)" },
  { id: "story", months: 48, domain: "Language", label: "Tells a simple story" },
  { id: "skips", months: 60, domain: "Gross motor", label: "Skips" },
  { id: "triangle", months: 60, domain: "Fine motor", label: "Copies a triangle" },
  { id: "dresses", months: 60, domain: "Social", label: "Dresses without help" },
];

export type MilestoneAnswer = "YES" | "NO" | "";

export interface PaediatricHistory {
  broughtBy: string;
  birth: { gestationWeeks: string; mode: string; birthWeightKg: string; cried: string; neonatalProblems: string; scbu: string };
  feeding: { pattern: string; complementaryFromMonths: string; currentDiet: string };
  immunisation: { status: string; notes: string };
  development: { milestones: Record<string, MilestoneAnswer>; concerns: string };
  school: { attends: string; classLevel: string; performance: string };
}

export const emptyPaediatricHistory = (): PaediatricHistory => ({
  broughtBy: "",
  birth: { gestationWeeks: "", mode: "", birthWeightKg: "", cried: "", neonatalProblems: "", scbu: "" },
  feeding: { pattern: "", complementaryFromMonths: "", currentDiet: "" },
  immunisation: { status: "", notes: "" },
  development: { milestones: {}, concerns: "" },
  school: { attends: "", classLevel: "", performance: "" },
});

/** Milestones a child of this age should have reached (shown under 6 years). */
export const milestonesDueBy = (ageMonths: number) => MILESTONES.filter((m) => m.months <= ageMonths);

/** Readable summary of a saved paediatric history (empty items left out), for history views. */
export function paediatricHistorySummary(h: Partial<PaediatricHistory> | null | undefined): Record<string, string> | null {
  if (!h) return null;
  const join = (parts: (string | false | undefined | null)[]) => parts.filter(Boolean).join(", ");
  const b = h.birth, f = h.feeding, im = h.immunisation, d = h.development, sc = h.school;
  const byLabel = (ans: MilestoneAnswer) =>
    MILESTONES.filter((m) => d?.milestones?.[m.id] === ans).map((m) => m.label).join(", ");
  const out: Record<string, string> = {
    "Brought by": h.broughtBy || "",
    Birth: b ? join([b.gestationWeeks && `${b.gestationWeeks} weeks`, b.mode, b.birthWeightKg && `${b.birthWeightKg} kg`, b.cried && `cried: ${b.cried.toLowerCase()}`, b.scbu && `SCBU: ${b.scbu}`, b.neonatalProblems]) : "",
    Feeding: f ? join([f.pattern, f.complementaryFromMonths && `complementary from ${f.complementaryFromMonths} months`, f.currentDiet]) : "",
    Immunisation: im ? join([im.status, im.notes]) : "",
    "Milestones reached": byLabel("YES"),
    "Milestones not yet reached": byLabel("NO"),
    "Development concerns": d?.concerns || "",
    School: sc ? join([sc.attends && `attends: ${sc.attends}`, sc.classLevel, sc.performance && `performance: ${sc.performance}`]) : "",
  };
  const filled = Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  return Object.keys(filled).length ? filled : null;
}
