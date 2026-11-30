"use client";
import { SearchableSelect } from "@/components/SearchableSelect";

/**
 * Specimen types the requesting doctor picks from for each laboratory test. Lab staff
 * see the doctor's choice on the result page (and can correct it); it's printed on
 * the lab report.
 */
export const SPECIMEN_TYPES = [
  "Whole blood (EDTA)",
  "Whole blood (Fluoride oxalate)",
  "Whole blood (Citrate)",
  "Whole blood (Heparin)",
  "Serum",
  "Plasma",
  "Capillary blood",
  "Urine (midstream)",
  "Urine (24-hour)",
  "Stool",
  "Cerebrospinal fluid (CSF)",
  "Sputum",
  "High vaginal swab (HVS)",
  "Endocervical swab",
  "Urethral swab",
  "Throat swab",
  "Wound swab",
  "Ear swab",
  "Eye swab",
  "Nasal swab",
  "Semen",
  "Aspirate / Pus",
  "Pleural fluid",
  "Ascitic fluid",
  "Synovial fluid",
  "Tissue / Biopsy",
  "Skin scrapings",
  "Other",
];

/** True when any lab-test row (per `isLab`) has no specimen type selected. */
export function missingSpecimenType<T extends { serviceId?: string; specimenType?: string }>(rows: T[], isLab: (serviceId: string) => boolean): boolean {
  return rows.some((r) => r.serviceId && isLab(r.serviceId) && !r.specimenType);
}

export function SpecimenTypeSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <SearchableSelect
      className="form-control"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      style={!value && !disabled ? { borderColor: "var(--amber-400)" } : undefined}
    >
      <option value="">Select specimen...</option>
      {SPECIMEN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
    </SearchableSelect>
  );
}
