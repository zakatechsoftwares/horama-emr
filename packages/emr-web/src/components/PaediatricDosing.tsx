"use client";
/**
 * Weight-based dosing for children (under 16) on the prescribing screens
 * (consultation, ward round): the weight doses are based on, a mg/kg helper under
 * each line's dose, the resulting mg/kg checked against the drug's paediatric
 * limits (pharmacy catalog: usual mg/kg, max single dose), and a required reason
 * when a dose is outside them. The server applies the same check.
 */
import { checkPaediatricDose, doseToMg, mgToMl, roundDose } from "@emr/shared";

export interface DosingLine {
  drugItemId: string;
  doseQty: string;
  doseUnit: string;
  route: string;
  mgPerKg?: string;
  overrideReason?: string;
}

export interface DosingDrug {
  strength?: string | null;
  paedDoseMgPerKg?: number | null;
  paedMaxDoseMg?: number | null;
}

export function paediatricDoseInfo(line: DosingLine, drug: DosingDrug | undefined, weightKg: number | null) {
  const doseMg = line.doseQty ? doseToMg(`${line.doseQty} ${line.doseUnit}`, drug?.strength) : null;
  return { drug, doseMg, weightKg, ...checkPaediatricDose({ doseMg, weightKg, usualMgPerKg: drug?.paedDoseMgPerKg, maxDoseMg: drug?.paedMaxDoseMg }) };
}

export function PaediatricWeightBar({ value, onChange, vitalsWeight }: { value: string; onChange: (v: string) => void; vitalsWeight: number | null }) {
  return (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12, padding: "10px 14px", borderRadius: "var(--radius-md)", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.25)", fontSize: "0.82rem" }}>
      <span>🧒 <strong>Child — dose by weight.</strong> Weight used for dosing:</span>
      <input
        type="number" step="any" min={0} className="form-control" value={value}
        onChange={(e) => onChange(e.target.value)} placeholder="kg"
        style={{ width: 90, ...(value ? {} : { borderColor: "var(--amber-400)" }) }}
        aria-label="Weight used for dosing (kg)"
      />
      <span>kg</span>
      <span style={{ color: "var(--text-muted)", fontSize: "0.75rem" }}>
        {vitalsWeight != null ? `(latest recorded weight: ${vitalsWeight} kg)` : "(no weight recorded — enter it)"}
      </span>
    </div>
  );
}

export function PaediatricDoseHint({
  line,
  drug,
  weightKg,
  onChange,
}: {
  line: DosingLine;
  drug: DosingDrug | undefined;
  weightKg: number | null;
  onChange: (fields: Partial<DosingLine>) => void;
}) {
  const info = paediatricDoseInfo(line, drug, weightKg);
  const perKg = parseFloat(line.mgPerKg || (drug?.paedDoseMgPerKg != null ? String(drug.paedDoseMgPerKg) : ""));
  const uncapped = weightKg && perKg > 0 ? weightKg * perKg : null;
  const suggestedMg = uncapped != null ? roundDose(Math.min(uncapped, drug?.paedMaxDoseMg || Infinity), "mg") : null;
  const oral = line.route === "oral";
  const suggestedMl = suggestedMg != null ? mgToMl(suggestedMg, drug?.strength) : null;
  const doseMl = info.doseMg != null ? mgToMl(info.doseMg, drug?.strength) : null;
  return (
    <div style={{ marginTop: 6, fontSize: "0.72rem", minWidth: 220 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
        <input
          type="number" step="any" min={0} className="form-control"
          value={line.mgPerKg || ""}
          onChange={(e) => onChange({ mgPerKg: e.target.value })}
          placeholder={drug?.paedDoseMgPerKg != null ? String(drug.paedDoseMgPerKg) : "mg/kg"}
          style={{ width: 70, padding: "2px 6px", fontSize: "0.75rem" }}
          aria-label="Dose in mg per kg"
        />
        <span>mg/kg</span>
        {suggestedMg != null && (
          <button
            type="button"
            onClick={() => onChange({ doseQty: String(suggestedMg), doseUnit: "mg" })}
            style={{ background: "none", border: "none", padding: 0, color: "var(--teal-400)", cursor: "pointer", fontWeight: 600, fontSize: "0.72rem" }}
          >
            → use {suggestedMg} mg{suggestedMl != null ? ` (${roundDose(suggestedMl, "ml", oral)} ml)` : ""}
            {drug?.paedMaxDoseMg && uncapped != null && uncapped > drug.paedMaxDoseMg ? " (max dose)" : ""}
          </button>
        )}
        {!weightKg && <span style={{ color: "var(--amber-400)" }}>enter the weight above</span>}
      </div>
      {info.mgPerKg != null && (
        <div style={{ color: info.warnings.length ? "var(--red-400)" : "var(--text-muted)", marginTop: 2 }}>
          = {info.mgPerKg} mg/kg{doseMl != null && line.doseUnit !== "ml" ? ` · ${roundDose(doseMl, "ml", oral)} ml` : ""}
          {drug?.paedDoseMgPerKg != null ? ` (usual ${drug.paedDoseMgPerKg} mg/kg${drug.paedMaxDoseMg ? `, max ${drug.paedMaxDoseMg} mg` : ""})` : ""}
        </div>
      )}
      {info.warnings.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <div style={{ color: "var(--red-400)", fontWeight: 600 }}>⚠️ {info.warnings.join("; ")}</div>
          <input
            className="form-control"
            value={line.overrideReason || ""}
            onChange={(e) => onChange({ overrideReason: e.target.value })}
            placeholder="Reason for this dose (required)"
            style={{ marginTop: 4, padding: "2px 6px", fontSize: "0.75rem", ...(line.overrideReason?.trim() ? {} : { borderColor: "var(--red-400)" }) }}
          />
        </div>
      )}
    </div>
  );
}
