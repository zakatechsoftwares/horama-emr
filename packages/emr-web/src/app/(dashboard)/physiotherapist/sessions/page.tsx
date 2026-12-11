"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { PhysioSessionModal } from "@/components/physio/PhysioSessionModal";
import { getPatientPhysioSessions } from "@/lib/api/physio";

export default function PhysioSessionsPage() {
  const [search, setSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [showModal, setShowModal] = useState(false);

  const { data: patientResults } = useQuery({
    queryKey: ["physio-page-patient-search", search],
    queryFn: () => api.get(`/patients?q=${search}&limit=10`).then((r) => r.data),
    enabled: search.length >= 2 && !selectedPatient,
  });
  const patients = Array.isArray(patientResults) ? patientResults : patientResults?.data || [];

  const { data: sessions = [], refetch } = useQuery({
    queryKey: ["patient-physio-sessions", selectedPatient?.id],
    queryFn: () => getPatientPhysioSessions(selectedPatient.id),
    enabled: !!selectedPatient,
  });

  return (
    <>
      <TopBar title="Physiotherapy Sessions" subtitle="Log and review a patient's rehab session history" />
      <div className="page-content">
        <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
            <div style={{ flex: 1, minWidth: 260 }}>
              <label className="form-label">Patient</label>
              {!selectedPatient ? (
                <div>
                  <input type="text" className="form-control" placeholder="🔍 Search patient..."
                    value={search} onChange={(e) => setSearch(e.target.value)} />
                  {patients.length > 0 && (
                    <div style={{ marginTop: 8, background: "var(--bg-card)", border: "1px solid var(--border-color)", borderRadius: 6, maxHeight: 180, overflowY: "auto" }}>
                      {patients.map((p: any) => (
                        <div key={p.id} onClick={() => { setSelectedPatient(p); setSearch(""); }}
                          style={{ padding: "8px 12px", borderBottom: "1px solid rgba(255,255,255,0.05)", cursor: "pointer", display: "flex", justifyContent: "space-between", fontSize: "0.85rem" }}
                          className="hover-bg">
                          <strong>{p.firstName} {p.lastName}</strong>
                          <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ padding: "10px 14px", background: "rgba(20,184,166,0.1)", border: "1px solid var(--teal-500)", borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{selectedPatient.firstName} {selectedPatient.lastName} <span style={{ fontFamily: "monospace", color: "var(--teal-400)", marginLeft: 8 }}>{selectedPatient.hospitalNumber}</span></strong>
                  <button className="btn btn-secondary btn-sm" onClick={() => setSelectedPatient(null)}>Change</button>
                </div>
              )}
            </div>
            {selectedPatient && <button className="btn btn-primary" onClick={() => setShowModal(true)}>🏃 Log Session</button>}
          </div>
        </div>

        {selectedPatient && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 16 }}>Session History ({sessions.length})</div>
            {sessions.length === 0 ? (
              <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "32px 0" }}>No sessions logged yet</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {sessions.map((s) => (
                  <div key={s.id} style={{ padding: 16, background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong>{new Date(s.sessionDate).toLocaleDateString("en-GB")}</strong>
                      <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{s.therapist.firstName} {s.therapist.lastName}</span>
                    </div>
                    <div style={{ marginTop: 6 }}>{s.exercisesPrescribed}</div>
                    {(s.painScore != null || s.mobilityScore != null) && (
                      <div style={{ marginTop: 6, fontSize: "0.85rem", color: "var(--text-muted)" }}>
                        {s.painScore != null && <>Pain: {s.painScore}/10 </>}
                        {s.mobilityScore != null && <>· Mobility: {s.mobilityScore}/10</>}
                      </div>
                    )}
                    {s.progressNotes && <div style={{ marginTop: 6, fontSize: "0.85rem" }}>{s.progressNotes}</div>}
                    {s.nextFollowUpDate && <div style={{ marginTop: 6, fontSize: "0.85rem", color: "var(--teal-400)" }}>Next follow-up: {new Date(s.nextFollowUpDate).toLocaleDateString("en-GB")}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showModal && selectedPatient && (
        <PhysioSessionModal patient={selectedPatient} onClose={() => setShowModal(false)}
          onSuccess={() => { setShowModal(false); refetch(); }} />
      )}
    </>
  );
}
