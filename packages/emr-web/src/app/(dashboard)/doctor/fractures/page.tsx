"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { FractureChartModal } from "@/components/fractures/FractureChartModal";
import { getPatientFractures, updateFractureHealing, FractureRecord } from "@/lib/api/fractures";
import toast from "react-hot-toast";

export default function FractureChartingPage() {
  const [search, setSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [showChartModal, setShowChartModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [healingDraft, setHealingDraft] = useState({ healingStatus: "", healingNotes: "" });

  const { data: patientResults } = useQuery({
    queryKey: ["fracture-page-patient-search", search],
    queryFn: () => api.get(`/patients?q=${search}&limit=10`).then((r) => r.data),
    enabled: search.length >= 2 && !selectedPatient,
  });
  const patients = Array.isArray(patientResults) ? patientResults : patientResults?.data || [];

  const { data: records = [], refetch } = useQuery<FractureRecord[]>({
    queryKey: ["patient-fractures", selectedPatient?.id],
    queryFn: () => getPatientFractures(selectedPatient.id),
    enabled: !!selectedPatient,
  });

  const startEditing = (r: FractureRecord) => {
    setEditingId(r.id);
    setHealingDraft({ healingStatus: r.healingStatus || "", healingNotes: r.healingNotes || "" });
  };

  const saveHealing = async (id: string) => {
    try {
      await updateFractureHealing(id, healingDraft);
      toast.success("Healing status updated");
      setEditingId(null);
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to update");
    }
  };

  return (
    <>
      <TopBar title="Fracture Charting" subtitle="Chart and follow up orthopaedic fracture/injury records" />
      <div className="page-content">
        <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
            <div style={{ flex: 1, minWidth: 260 }}>
              <label className="form-label">Patient</label>
              {!selectedPatient ? (
                <div>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="🔍 Search patient by name, hospital number, or phone..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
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
            {selectedPatient && (
              <button className="btn btn-primary" onClick={() => setShowChartModal(true)}>🦴 Chart New Fracture</button>
            )}
          </div>
        </div>

        {selectedPatient && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 16 }}>Fracture Records ({records.length})</div>
            {records.length === 0 ? (
              <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "32px 0" }}>No fracture records for this patient yet</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {records.map((r) => (
                  <div key={r.id} style={{ padding: 16, background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <strong>{r.anatomicalSite}</strong> — {r.fractureType}
                        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                          {r.isOpen ? "Open" : "Closed"} · {r.isDisplaced ? "Displaced" : "Non-displaced"} · {r.managementType}
                        </div>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textAlign: "right" }}>
                        Injury: {new Date(r.injuryDateTime).toLocaleDateString("en-GB")}<br />
                        Dr. {r.recordedBy.firstName} {r.recordedBy.lastName}
                      </div>
                    </div>

                    {r.mechanismOfInjury && <div style={{ fontSize: "0.85rem", marginTop: 8, color: "var(--text-secondary)" }}>Mechanism: {r.mechanismOfInjury}</div>}
                    {r.treatmentPlan && <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Plan: {r.treatmentPlan}</div>}

                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px dashed var(--border-color)" }}>
                      {editingId === r.id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          <input className="form-control" placeholder="Healing status (e.g. UNITED, DELAYED_UNION, IN_PROGRESS)"
                            value={healingDraft.healingStatus} onChange={(e) => setHealingDraft({ ...healingDraft, healingStatus: e.target.value })} />
                          <textarea className="form-control" rows={2} placeholder="Healing notes"
                            value={healingDraft.healingNotes} onChange={(e) => setHealingDraft({ ...healingDraft, healingNotes: e.target.value })} />
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                            <button className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                            <button className="btn btn-primary btn-sm" onClick={() => saveHealing(r.id)}>Save</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <div style={{ fontSize: "0.85rem" }}>
                            <strong>Healing:</strong> {r.healingStatus || "Not yet assessed"}
                            {r.healingNotes && <span style={{ color: "var(--text-muted)" }}> — {r.healingNotes}</span>}
                          </div>
                          <button className="btn btn-secondary btn-sm" onClick={() => startEditing(r)}>Update Follow-up</button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showChartModal && (
        <FractureChartModal
          initialPatient={selectedPatient}
          onClose={() => setShowChartModal(false)}
          onSuccess={() => { setShowChartModal(false); refetch(); }}
        />
      )}
    </>
  );
}
