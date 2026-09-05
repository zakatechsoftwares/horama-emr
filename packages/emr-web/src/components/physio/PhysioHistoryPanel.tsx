"use client";
import { useQuery } from "@tanstack/react-query";
import { getPatientPhysioSessions } from "@/lib/api/physio";

export function PhysioHistoryPanel({ patientId }: { patientId: string }) {
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ["patient-physio-sessions", patientId],
    queryFn: () => getPatientPhysioSessions(patientId),
  });

  if (isLoading) return <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading physiotherapy history...</div>;
  if (sessions.length === 0) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {sessions.map((s) => (
        <div key={s.id} style={{ padding: 12, background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: 6, fontSize: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <strong>{new Date(s.sessionDate).toLocaleDateString("en-GB")}</strong>
            <span style={{ color: "var(--text-muted)" }}>{s.therapist.firstName} {s.therapist.lastName}</span>
          </div>
          <div style={{ marginTop: 4 }}>{s.exercisesPrescribed}</div>
          {(s.painScore != null || s.mobilityScore != null) && (
            <div style={{ marginTop: 4, color: "var(--text-muted)" }}>
              {s.painScore != null && <>Pain: {s.painScore}/10 </>}
              {s.mobilityScore != null && <>· Mobility: {s.mobilityScore}/10</>}
            </div>
          )}
          {s.progressNotes && <div style={{ marginTop: 4, color: "var(--text-secondary)" }}>{s.progressNotes}</div>}
          {s.nextFollowUpDate && <div style={{ marginTop: 4, color: "var(--teal-400)" }}>Next follow-up: {new Date(s.nextFollowUpDate).toLocaleDateString("en-GB")}</div>}
        </div>
      ))}
    </div>
  );
}
