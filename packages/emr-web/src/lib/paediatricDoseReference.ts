/**
 * STARTER SUGGESTIONS for children's doses (per dose), matched by generic name to the
 * pharmacy catalogue on the "Children's dosing" page. They are NOT applied to any drug
 * until a pharmacist reviews and approves them there — check each against your
 * current formulary/guidelines (strengths, local protocols, neonates) before approving.
 *
 * Sources: BNF for Children (BNFc) and the WHO Pocket Book of Hospital Care for
 * Children (2nd ed.). Values are the usual single dose in mg/kg and the maximum single
 * dose in mg for children beyond the newborn period.
 */
export interface DoseSuggestion {
  /** Lower-case words that must appear in the generic name. */
  match: string[];
  /** Lower-case words that must NOT appear (combinations, other salts…). */
  exclude?: string[];
  label: string;
  mgPerKg: number;
  maxDoseMg?: number;
  note: string;
  source: "BNFc" | "WHO" | "BNFc / WHO";
}

export const DOSE_SUGGESTIONS: DoseSuggestion[] = [
  { match: ["paracetamol"], exclude: ["+", "codeine", "ibuprofen", "caffeine"], label: "Paracetamol", mgPerKg: 15, maxDoseMg: 1000, note: "Oral/rectal 6-hourly (max 4 doses a day). IV under 10 kg: 7.5 mg/kg.", source: "BNFc" },
  { match: ["acetaminophen"], exclude: ["+"], label: "Paracetamol (acetaminophen)", mgPerKg: 15, maxDoseMg: 1000, note: "Oral/rectal 6-hourly (max 4 doses a day). IV under 10 kg: 7.5 mg/kg.", source: "BNFc" },
  { match: ["ibuprofen"], exclude: ["+", "paracetamol"], label: "Ibuprofen", mgPerKg: 10, maxDoseMg: 400, note: "From 3 months; 6–8-hourly with food.", source: "BNFc" },
  { match: ["amoxicillin"], exclude: ["clav", "+", "/"], label: "Amoxicillin", mgPerKg: 30, maxDoseMg: 1000, note: "8-hourly. WHO pneumonia: 40 mg/kg 12-hourly (give reason).", source: "BNFc / WHO" },
  { match: ["ampicillin"], exclude: ["+", "cloxacillin", "sulbactam"], label: "Ampicillin", mgPerKg: 50, maxDoseMg: 2000, note: "IV/IM 6-hourly.", source: "WHO" },
  { match: ["gentamicin"], label: "Gentamicin", mgPerKg: 7.5, note: "IV/IM once daily. Neonates first week: 5 mg/kg (3 mg/kg low birth weight).", source: "WHO" },
  { match: ["ceftriaxone"], label: "Ceftriaxone", mgPerKg: 80, maxDoseMg: 4000, note: "Once daily (max 2 g except meningitis); meningitis 100 mg/kg.", source: "WHO" },
  { match: ["cefotaxime"], label: "Cefotaxime", mgPerKg: 50, maxDoseMg: 2000, note: "IV 6–8-hourly.", source: "WHO" },
  { match: ["ceftazidime"], label: "Ceftazidime", mgPerKg: 50, maxDoseMg: 2000, note: "IV 8-hourly.", source: "BNFc" },
  { match: ["cefixime"], label: "Cefixime", mgPerKg: 8, maxDoseMg: 400, note: "Once daily (or 4 mg/kg 12-hourly).", source: "BNFc" },
  { match: ["cloxacillin"], exclude: ["ampicillin", "+"], label: "Cloxacillin", mgPerKg: 25, maxDoseMg: 1000, note: "6-hourly; severe infection IV 50 mg/kg (max 2 g).", source: "WHO" },
  { match: ["flucloxacillin"], label: "Flucloxacillin", mgPerKg: 25, maxDoseMg: 1000, note: "6-hourly; severe infection IV 50 mg/kg (max 2 g).", source: "BNFc" },
  { match: ["metronidazole"], label: "Metronidazole", mgPerKg: 7.5, maxDoseMg: 500, note: "8-hourly.", source: "WHO" },
  { match: ["azithromycin"], label: "Azithromycin", mgPerKg: 10, maxDoseMg: 500, note: "Once daily.", source: "BNFc" },
  { match: ["clarithromycin"], label: "Clarithromycin", mgPerKg: 7.5, maxDoseMg: 500, note: "12-hourly.", source: "BNFc" },
  { match: ["erythromycin"], label: "Erythromycin", mgPerKg: 12.5, maxDoseMg: 500, note: "6-hourly.", source: "BNFc" },
  { match: ["ciprofloxacin"], label: "Ciprofloxacin", mgPerKg: 15, maxDoseMg: 750, note: "Oral 12-hourly (dysentery 3 days).", source: "WHO" },
  { match: ["artesunate"], exclude: ["+", "amodiaquine", "mefloquine", "pyronaridine"], label: "Artesunate (injection)", mgPerKg: 3, note: "Under 20 kg: 3 mg/kg; 20 kg and over: 2.4 mg/kg — at 0, 12, 24 h then daily.", source: "WHO" },
  { match: ["quinine"], label: "Quinine", mgPerKg: 10, note: "8-hourly; loading dose 20 mg/kg (give reason).", source: "WHO" },
  { match: ["ondansetron"], label: "Ondansetron", mgPerKg: 0.15, maxDoseMg: 4, note: "Single dose; may repeat.", source: "BNFc" },
  { match: ["prednisolone"], label: "Prednisolone", mgPerKg: 2, maxDoseMg: 40, note: "Acute asthma 1–2 mg/kg once daily for 3 days.", source: "BNFc" },
  { match: ["hydrocortisone"], label: "Hydrocortisone (injection)", mgPerKg: 4, maxDoseMg: 100, note: "Acute asthma / shock: 6-hourly.", source: "BNFc" },
  { match: ["furosemide"], label: "Furosemide", mgPerKg: 1, maxDoseMg: 40, note: "Oral/IV; may repeat.", source: "BNFc" },
  { match: ["frusemide"], label: "Furosemide (frusemide)", mgPerKg: 1, maxDoseMg: 40, note: "Oral/IV; may repeat.", source: "BNFc" },
  { match: ["diazepam"], label: "Diazepam", mgPerKg: 0.5, maxDoseMg: 10, note: "Rectal for convulsions; IV 0.3 mg/kg (max 10 mg).", source: "WHO" },
  { match: ["aciclovir"], label: "Aciclovir", mgPerKg: 10, note: "IV 8-hourly (from 3 months).", source: "BNFc" },
  { match: ["acyclovir"], label: "Aciclovir", mgPerKg: 10, note: "IV 8-hourly (from 3 months).", source: "BNFc" },
  { match: ["fluconazole"], label: "Fluconazole", mgPerKg: 6, maxDoseMg: 400, note: "Once daily.", source: "BNFc" },
  { match: ["vancomycin"], label: "Vancomycin", mgPerKg: 15, note: "IV 6–8-hourly; monitor levels.", source: "BNFc" },
];

/** Drug forms the suggestions apply to (not creams, eye drops, inhalers…). */
const DOSED_FORMS = new Set(["TABLET", "CAPSULE", "SYRUP", "SUSPENSION", "INJECTION", "SACHET", "SUPPOSITORY", "OTHER"]);

export function suggestionFor(drug: { genericName: string; form?: string | null }): DoseSuggestion | null {
  if (drug.form && !DOSED_FORMS.has(drug.form)) return null;
  const name = drug.genericName.toLowerCase();
  return (
    DOSE_SUGGESTIONS.find((s) => s.match.every((w) => name.includes(w)) && !(s.exclude || []).some((w) => name.includes(w))) || null
  );
}
