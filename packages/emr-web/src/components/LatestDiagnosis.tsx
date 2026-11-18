"use client";

export interface LatestDiagnosisData {
  diagnoses: string[];
  source: "Consultation" | "Ward Round";
  doctorName: string | null;
  recordedAt: string;
}

// The doctor's latest differential diagnosis list for an admission (from the
// most recent ward round, else the admitting consultation — computed by the
// backend's lib/latestDiagnoses.ts). Falls back to the admission's stored
// diagnosis when no differentials have been recorded yet.
export function LatestDiagnosis({
  latest,
  fallback,
}: {
  latest?: LatestDiagnosisData | null;
  fallback?: string | null;
}) {
  if (!latest || latest.diagnoses.length === 0) {
    return <span style={{ color: fallback ? undefined : "var(--text-muted)" }}>{fallback || "Pending Assessment"}</span>;
  }

  return (
    <div>
      {latest.diagnoses.length === 1 ? (
        <div>{latest.diagnoses[0]}</div>
      ) : (
        <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.45 }}>
          {latest.diagnoses.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ol>
      )}
      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 4 }}>
        {latest.source}
        {latest.doctorName ? ` · ${latest.doctorName}` : ""}
        {" · "}
        {new Date(latest.recordedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
      </div>
    </div>
  );
}
