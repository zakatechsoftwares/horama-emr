"use client";
import { useState } from "react";

interface NoteMeta {
  source: "Consultation" | "Ward Round";
  doctorName: string | null;
  recordedAt: string;
}

export interface LatestDiagnosisData extends NoteMeta {
  diagnoses: string[];
}

export interface LatestPlanData extends NoteMeta {
  lines: string[];
}

// Both come from the backend's lib/latestDiagnoses.ts: the most recent ward
// round that records them, else the admitting consultation.

function NoteCaption({ meta }: { meta: NoteMeta }) {
  return (
    <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 4 }}>
      {meta.source}
      {meta.doctorName ? ` · ${meta.doctorName}` : ""}
      {" · "}
      {new Date(meta.recordedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
    </div>
  );
}

// The doctor's latest differential diagnosis list for an admission. Falls back
// to the admission's stored diagnosis when no differentials have been recorded.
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
      <NoteCaption meta={latest} />
    </div>
  );
}

const PLAN_PREVIEW_LINES = 4;

// The doctor's latest management plan for an admission, collapsed to the first
// few lines with a toggle so long plans don't swamp a bed card or table row.
export function LatestPlan({ latest }: { latest?: LatestPlanData | null }) {
  const [expanded, setExpanded] = useState(false);

  if (!latest || latest.lines.length === 0) {
    return <span style={{ color: "var(--text-muted)" }}>No plan recorded yet</span>;
  }

  const hidden = latest.lines.length - PLAN_PREVIEW_LINES;
  const shown = expanded || hidden <= 0 ? latest.lines : latest.lines.slice(0, PLAN_PREVIEW_LINES);

  return (
    <div>
      <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.45 }}>
        {shown.map((l, i) => (
          <li key={i} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{l}</li>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{ border: "none", background: "none", padding: 0, marginTop: 2, cursor: "pointer", color: "var(--teal-400)", fontSize: "0.75rem", fontWeight: 600 }}
        >
          {expanded ? "Show less" : `Show ${hidden} more`}
        </button>
      )}
      <NoteCaption meta={latest} />
    </div>
  );
}
