"use client";
/** PEWS observation selects with the live score and advice (children under 16). */
import { PEWS_OPTIONS, type PewsResult } from "@emr/shared";

export type PewsValue = { behaviour: string; skinColour: string; capillaryRefill: string; respiratoryEffort: string; oxygen: string };
export const emptyPews = (): PewsValue => ({ behaviour: "", skinColour: "", capillaryRefill: "", respiratoryEffort: "", oxygen: "" });

export const PEWS_LEVEL_COLOR = { ROUTINE: "var(--green-400)", WATCH: "var(--amber-400)", INFORM_DOCTOR: "#fb923c", URGENT: "var(--red-400)" } as const;

export const pewsColor = (score: number | null | undefined) =>
  score == null ? "var(--text-muted)" : score >= 5 ? PEWS_LEVEL_COLOR.URGENT : score === 4 ? PEWS_LEVEL_COLOR.INFORM_DOCTOR : score === 3 ? PEWS_LEVEL_COLOR.WATCH : PEWS_LEVEL_COLOR.ROUTINE;

export function PewsFields({ value, onChange, result, required = true, columns = 2 }: {
  value: PewsValue;
  onChange: (v: PewsValue) => void;
  result: PewsResult;
  required?: boolean;
  columns?: number;
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 10 }}>
      {([
        ["behaviour", "Behaviour"],
        ["skinColour", "Skin colour"],
        ["capillaryRefill", "Capillary refill"],
        ["respiratoryEffort", "Breathing effort"],
        ["oxygen", "Oxygen"],
      ] as const).map(([key, label]) => (
        <div key={key}>
          <label className="form-label">{label}{required && <span style={{ color: "var(--red-400)" }}> *</span>}</label>
          <select className="form-control" value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} required={required}>
            <option value="">Select…</option>
            {PEWS_OPTIONS[key].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      ))}
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", padding: "6px 12px", borderRadius: "var(--radius-md)", border: `1px solid ${PEWS_LEVEL_COLOR[result.level]}` }}>
        <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>PEWS</div>
        <div style={{ fontSize: "1.3rem", fontWeight: 800, color: PEWS_LEVEL_COLOR[result.level] }}>
          {result.complete ? result.total : "—"}<span style={{ fontSize: "0.75rem", fontWeight: 600 }}> / 9</span>
        </div>
        <div style={{ fontSize: "0.7rem", color: PEWS_LEVEL_COLOR[result.level], fontWeight: 600 }}>
          {result.complete ? result.advice : "Complete all observations"}
        </div>
      </div>
    </div>
  );
}
