"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { FractureRecord } from "@/lib/api/fractures";
import { FractureChartForm } from "./FractureChartForm";

interface FractureChartModalProps {
  initialPatient?: any;
  onClose: () => void;
  onSuccess: (record: FractureRecord) => void;
}

// Standalone entry point (Doctor > Fractures). Picks the patient, then shows the shared form.
export function FractureChartModal({ initialPatient, onClose, onSuccess }: FractureChartModalProps) {
  const [patientSearch, setPatientSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(initialPatient || null);

  const { data: patientResults, isLoading: searchingPatients } = useQuery({
    queryKey: ["fracture-patient-search", patientSearch],
    queryFn: () => api.get(`/patients?q=${patientSearch}&limit=10`).then((r) => r.data),
    enabled: patientSearch.length >= 2,
  });
  const patients = Array.isArray(patientResults) ? patientResults : patientResults?.data || [];

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: 640, padding: 24, maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 className="section-title" style={{ margin: 0 }}>🦴 Chart Fracture / Injury</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <label className="form-label">Patient</label>
            {!selectedPatient ? (
              <div>
                <input
                  type="text"
                  className="form-control"
                  placeholder="🔍 Type patient name, hospital number, or phone..."
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                />
                {searchingPatients && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>Searching...</div>}
                {patients.length > 0 && (
                  <div style={{ marginTop: 8, background: "var(--bg-card)", border: "1px solid var(--border-color)", borderRadius: 6, maxHeight: 180, overflowY: "auto" }}>
                    {patients.map((p: any) => (
                      <div
                        key={p.id}
                        onClick={() => setSelectedPatient(p)}
                        style={{ padding: "8px 12px", borderBottom: "1px solid rgba(255,255,255,0.05)", cursor: "pointer", display: "flex", justifyContent: "space-between", fontSize: "0.85rem" }}
                        className="hover-bg"
                      >
                        <strong>{p.firstName} {p.lastName}</strong>
                        <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ padding: "10px 14px", background: "rgba(20,184,166,0.1)", border: "1px solid var(--teal-500)", borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: "0.95rem" }}>{selectedPatient.firstName} {selectedPatient.lastName} <span style={{ fontFamily: "monospace", color: "var(--teal-400)", marginLeft: 8 }}>{selectedPatient.hospitalNumber}</span></strong>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedPatient(null)}>Change</button>
              </div>
            )}
          </div>

          {selectedPatient && (
            <FractureChartForm patientId={selectedPatient.id} onSaved={onSuccess} onCancel={onClose} />
          )}
        </div>
      </div>
    </div>
  );
}
