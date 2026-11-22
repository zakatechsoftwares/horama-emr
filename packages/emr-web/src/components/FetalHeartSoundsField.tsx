"use client";
import { SearchableSelect } from "@/components/SearchableSelect";

// Stored in a single string (e.g. "Heard and regular (140 bpm)") so no schema change is
// needed — existing rows holding just the status keep parsing as-is, and the history
// tables that print the raw value show the rate without any changes.
const VALUE_RE = /^(Not heard|Heard and regular|Heard and irregular)(?: \((\d+) bpm\))?$/;

function parse(value: string): { status: string; bpm: string } {
  const m = value.match(VALUE_RE);
  return { status: m?.[1] ?? "", bpm: m?.[2] ?? "" };
}

function compose(status: string, bpm: string): string {
  if (!status) return "";
  return status.startsWith("Heard") && bpm ? `${status} (${bpm} bpm)` : status;
}

export function FetalHeartSoundsField({ value, onChange }: { value: string | null | undefined; onChange: (v: string) => void }) {
  const { status, bpm } = parse(value || "");
  const heard = status.startsWith("Heard");
  const bpmNum = parseInt(bpm, 10);

  return (
    <div>
      <label className="form-label">Fetal Heart Sounds</label>
      <SearchableSelect className="form-control" value={status} onChange={(e) => onChange(compose(e.target.value, bpm))}>
        <option value="">Select...</option>
        <option value="Not heard">Not heard</option>
        <option value="Heard and regular">Heard and regular</option>
        <option value="Heard and irregular">Heard and irregular</option>
      </SearchableSelect>
      {heard && (
        <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <input
            type="number"
            min={0}
            max={300}
            className="form-control"
            style={{ width: 120 }}
            value={bpm}
            onChange={(e) => onChange(compose(status, e.target.value))}
            placeholder="FHR e.g. 140"
          />
          <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>bpm</span>
          {!isNaN(bpmNum) && (bpmNum < 110 || bpmNum > 160) && (
            <span style={{ fontSize: "0.78rem", color: "var(--amber-400)" }}>⚠️ Outside the normal range (110–160 bpm)</span>
          )}
        </div>
      )}
    </div>
  );
}
