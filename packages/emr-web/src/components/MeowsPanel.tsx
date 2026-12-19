"use client";
// MEOWS (Modified Early Obstetric Warning Score) for women who are pregnant or up to 42 days
// after birth: consciousness (AVPU) plus a live score from the readings already entered.
import { useQuery } from "@tanstack/react-query";
import { AVPU_OPTIONS, calculateMeows, type MeowsInput, type MeowsResult } from "@emr/shared";
import { api } from "@/lib/api";

type Status = { eligible: boolean; reason: "ANTENATAL" | "IN_LABOUR" | "POSTNATAL" | null };
const REASON: Record<string, string> = { ANTENATAL: "pregnant", IN_LABOUR: "in labour", POSTNATAL: "within 42 days of birth" };
export const MEOWS_COLOR: Record<MeowsResult["level"], string> = { NORMAL: "var(--green-400)", WATCH: "var(--amber-400)", TRIGGER: "var(--red-400)" };

/** Whether MEOWS applies to this patient (pregnant or up to 42 days postnatal). */
export function useMeowsStatus(patientId: string | null | undefined) {
  const { data } = useQuery<Status>({
    queryKey: ["meows-status", patientId],
    queryFn: async () => (await api.get(`/vitals/meows-status/${patientId}`)).data,
    enabled: !!patientId,
    staleTime: 5 * 60_000,
  });
  return data ?? { eligible: false, reason: null };
}

export function MeowsPanel({ status, values, avpu, onAvpu }: {
  status: Status; values: MeowsInput; avpu: string; onAvpu: (v: string) => void;
}) {
  if (!status.eligible) return null;
  const r = calculateMeows({ ...values, avpu });
  const color = MEOWS_COLOR[r.level];
  return (
    <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--border-color)" }}>
      <h4 style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--teal-400)", marginBottom: 4 }}>🤰 Modified Early Obstetric Warning Score (MEOWS)</h4>
      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 12 }}>
        Applies because this woman is {REASON[status.reason ?? ""] ?? "pregnant or recently delivered"}. One red or two yellows trigger an urgent obstetric review.
      </div>
      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, alignItems: "start" }}>
        <div>
          <label className="form-label">Consciousness (AVPU)</label>
          <select className="form-control" value={avpu} onChange={(e) => onAvpu(e.target.value)}>
            <option value="">Select…</option>
            {AVPU_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.value} — {o.label}</option>)}
          </select>
        </div>
        <div style={{ padding: "8px 14px", borderRadius: "var(--radius-md)", border: `1px solid ${color}` }}>
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase" }}>MEOWS</div>
          <div style={{ fontSize: "1.2rem", fontWeight: 800, color }}>
            {r.reds} red · {r.yellows} yellow
          </div>
          <div style={{ fontSize: "0.72rem", color, fontWeight: 600 }}>{r.recorded ? r.advice : "Enter observations"}</div>
        </div>
        <div style={{ fontSize: "0.78rem", lineHeight: 1.5 }}>
          {r.findings.length === 0 ? <span style={{ color: "var(--text-muted)" }}>No readings outside the normal zone.</span> :
            r.findings.map((f) => (
              <div key={f.parameter} style={{ color: f.zone === "RED" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>
                ● {f.parameter}: {f.value} ({f.zone === "RED" ? "red" : "yellow"})
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

/** Compact badge for a saved set of observations (charts and tables). */
export function MeowsBadge({ values }: { values: MeowsInput }) {
  const r = calculateMeows(values);
  if (!r.recorded) return <span style={{ color: "var(--text-muted)" }}>—</span>;
  return (
    <span title={r.findings.map((f) => `${f.parameter} ${f.value} (${f.zone.toLowerCase()})`).join("\n") || "No trigger"}
      style={{ fontWeight: 700, color: MEOWS_COLOR[r.level], whiteSpace: "nowrap" }}>
      {r.triggered ? "⚠ " : ""}{r.reds}R {r.yellows}Y
    </span>
  );
}
