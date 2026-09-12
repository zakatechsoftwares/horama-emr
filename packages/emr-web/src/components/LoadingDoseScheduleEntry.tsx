"use client";
import { SearchableSelect } from "@/components/SearchableSelect";
import { FREQUENCY_OPTIONS, calculatePrescriptionQuantity, type LoadingDoseRegimen } from "@/lib/prescriptionUtils";

const DOSE_UNITS = ["mg", "g", "ml", "IU", "tablet", "capsule", "sachets", "ampoules", "vials", "puffs", "drops", "bags"];
const ROUTES = ["oral", "IV", "IM", "SC", "topical", "inhalation", "sublingual", "rectal", "vaginal"];

// A real ₦44M billing incident traced back to a mistyped maintenance dose
// ("80480 mg" instead of ~80mg) on this exact field: calculatePrescriptionQuantity
// faithfully computed a quantity of 8048 vials and nothing ever showed that number
// to the prescriber before it was billed. QUANTITY_WARNING_THRESHOLD is well above
// any real course (e.g. QDS for 30 days is 120) — crossing it almost always means a
// typo, not a legitimate order, so the preview below flags it in red rather than
// silently accepting it.
export const QUANTITY_WARNING_THRESHOLD = 200;

export function QuantityPreview({ qty, label }: { qty: number; label?: string }) {
  const suspicious = qty >= QUANTITY_WARNING_THRESHOLD;
  const prefix = label ? `${label}: ` : "";
  return (
    <div style={{ fontSize: "0.75rem", fontWeight: suspicious ? 700 : 500, color: suspicious ? "var(--red-400)" : "var(--text-muted)", marginTop: 4 }}>
      {suspicious ? `⚠️ ${prefix}${qty.toLocaleString()} — unusually high, please verify` : `${prefix}${qty.toLocaleString()}`}
    </div>
  );
}

interface Props {
  regimen: LoadingDoseRegimen;
  onChange: (updated: LoadingDoseRegimen) => void;
  onRemove: () => void;
  // Resolved from regimen.drugItemId by the caller — used only to preview the
  // billed quantity live as the dose is typed; calculatePrescriptionQuantity
  // itself still runs unchanged at submission time.
  drug?: { strength?: string | null; form?: string | null } | null;
}

/**
 * Captures an irregular loading-dose regimen (e.g. artesunate: 0h/12h/24h, then
 * continuing at a doctor-chosen frequency) for one drug — a free add/remove list
 * of administration times (not fixed to exactly 3), each with its own dose AND
 * route (a regimen can switch route partway, e.g. IV loading then an oral
 * continuation), plus one continuation row with the same frequency options as a
 * regular prescription. Reused identically across encounter/new, the ward round
 * note, and ANC's ConsultationOrders — the only place this input shape needs to
 * exist.
 */
export function LoadingDoseScheduleEntry({ regimen, onChange, onRemove, drug }: Props) {
  const updateStep = (index: number, fields: Partial<LoadingDoseRegimen["steps"][0]>) => {
    onChange({ ...regimen, steps: regimen.steps.map((s, i) => (i === index ? { ...s, ...fields } : s)) });
  };
  const addStep = () => {
    const lastRoute = regimen.steps[regimen.steps.length - 1]?.route || "IV";
    onChange({ ...regimen, steps: [...regimen.steps, { hour: "", doseQty: "", doseUnit: "mg", route: lastRoute }] });
  };
  const removeStep = (index: number) => {
    onChange({ ...regimen, steps: regimen.steps.filter((_, i) => i !== index) });
  };
  const updateMaintenance = (fields: Partial<LoadingDoseRegimen["maintenance"]>) => {
    onChange({ ...regimen, maintenance: { ...regimen.maintenance, ...fields } });
  };

  return (
    <div className="glass" style={{ padding: 16, marginTop: 12, border: "1px solid var(--amber-400)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="badge badge-amber">🕐 Loading Dose Regimen</span>
          <span style={{ fontWeight: 700 }}>{regimen.drugName}</span>
        </div>
        <button type="button" className="btn btn-danger btn-sm" onClick={onRemove}>✕ Remove</button>
      </div>

      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>
        Loading phase — administration times (hours from first dose)
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {regimen.steps.map((step, i) => {
          const stepQty = step.doseQty
            ? calculatePrescriptionQuantity(`${step.doseQty} ${step.doseUnit}`.trim(), `Loading dose — ${step.hour}h`, "1 dose", drug?.strength || undefined, drug?.form || undefined)
            : 0;
          return (
          <div key={i}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="number"
              className="form-control"
              placeholder="Hour"
              min={0}
              max={24}
              value={step.hour}
              onChange={(e) => updateStep(i, { hour: e.target.value })}
              style={{ width: 70 }}
            />
            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>hr —</span>
            <input
              type="number"
              className="form-control"
              placeholder="Dose"
              value={step.doseQty}
              onChange={(e) => updateStep(i, { doseQty: e.target.value })}
              style={{ flex: 1, minWidth: 60 }}
            />
            <SearchableSelect className="form-control" value={step.doseUnit} onChange={(e) => updateStep(i, { doseUnit: e.target.value })} style={{ width: 100, flexShrink: 0 }}>
              {DOSE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </SearchableSelect>
            <SearchableSelect className="form-control" value={step.route} onChange={(e) => updateStep(i, { route: e.target.value })} style={{ width: 110, flexShrink: 0 }}>
              {ROUTES.map((r) => <option key={r} value={r}>{r}</option>)}
            </SearchableSelect>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => removeStep(i)}>✕</button>
          </div>
          {step.doseQty && <QuantityPreview qty={stepQty} label="Billed qty" />}
          </div>
          );
        })}
      </div>
      <button type="button" className="btn btn-secondary btn-sm" onClick={addStep} style={{ marginTop: 8 }}>+ Add time-point</button>

      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", margin: "14px 0 6px" }}>
        Then, continuing at
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <input
          type="number"
          className="form-control"
          placeholder="Dose"
          value={regimen.maintenance.doseQty}
          onChange={(e) => updateMaintenance({ doseQty: e.target.value })}
          style={{ flex: 1, minWidth: 60 }}
        />
        <SearchableSelect className="form-control" value={regimen.maintenance.doseUnit} onChange={(e) => updateMaintenance({ doseUnit: e.target.value })} style={{ width: 100, flexShrink: 0 }}>
          {DOSE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </SearchableSelect>
        <SearchableSelect className="form-control" value={regimen.maintenance.frequency} onChange={(e) => updateMaintenance({ frequency: e.target.value })} style={{ width: 150, flexShrink: 0 }}>
          {FREQUENCY_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </SearchableSelect>
        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>for</span>
        <input
          type="number"
          className="form-control"
          placeholder="Duration"
          value={regimen.maintenance.durationQty}
          onChange={(e) => updateMaintenance({ durationQty: e.target.value })}
          style={{ width: 80 }}
        />
        <SearchableSelect className="form-control" value={regimen.maintenance.durationUnit} onChange={(e) => updateMaintenance({ durationUnit: e.target.value })} style={{ width: 90, flexShrink: 0 }}>
          <option value="days">days</option>
          <option value="weeks">weeks</option>
          <option value="doses">doses</option>
        </SearchableSelect>
        <SearchableSelect className="form-control" value={regimen.maintenance.route} onChange={(e) => updateMaintenance({ route: e.target.value })} style={{ width: 110, flexShrink: 0 }}>
          {ROUTES.map((r) => <option key={r} value={r}>{r}</option>)}
        </SearchableSelect>
      </div>
      {regimen.maintenance.doseQty && regimen.maintenance.frequency && (
        <QuantityPreview
          qty={calculatePrescriptionQuantity(
            `${regimen.maintenance.doseQty} ${regimen.maintenance.doseUnit}`.trim(),
            regimen.maintenance.frequency,
            `${regimen.maintenance.durationQty} ${regimen.maintenance.durationUnit}`.trim(),
            drug?.strength || undefined,
            drug?.form || undefined
          )}
          label="Billed qty"
        />
      )}
      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 8 }}>
        Leave a row's dose blank to skip it. Each time-point is dispensed/administered as its own line.
      </div>
    </div>
  );
}
