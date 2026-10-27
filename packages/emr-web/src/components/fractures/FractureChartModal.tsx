"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { createFracture, FractureRecord } from "@/lib/api/fractures";

interface FractureChartModalProps {
  initialPatient?: any;
  onClose: () => void;
  onSuccess: (record: FractureRecord) => void;
}

export function FractureChartModal({ initialPatient, onClose, onSuccess }: FractureChartModalProps) {
  const [patientSearch, setPatientSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(initialPatient || null);
  const [submitting, setSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    anatomicalSite: "",
    fractureType: "",
    isOpen: false,
    isDisplaced: false,
    mechanismOfInjury: "",
    injuryDateTime: new Date().toISOString().slice(0, 16),
    managementType: "CONSERVATIVE" as "CONSERVATIVE" | "SURGICAL",
    treatmentPlan: "",
  });

  const { data: patientResults, isLoading: searchingPatients } = useQuery({
    queryKey: ["fracture-patient-search", patientSearch],
    queryFn: () => api.get(`/patients?q=${patientSearch}&limit=10`).then((r) => r.data),
    enabled: patientSearch.length >= 2,
  });
  const patients = Array.isArray(patientResults) ? patientResults : patientResults?.data || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) return toast.error("Please select a patient");
    if (!formData.anatomicalSite.trim() || !formData.fractureType.trim()) {
      return toast.error("Anatomical site and fracture type are required");
    }

    setSubmitting(true);
    try {
      const record = await createFracture({
        patientId: selectedPatient.id,
        anatomicalSite: formData.anatomicalSite,
        fractureType: formData.fractureType,
        isOpen: formData.isOpen,
        isDisplaced: formData.isDisplaced,
        mechanismOfInjury: formData.mechanismOfInjury || undefined,
        injuryDateTime: new Date(formData.injuryDateTime).toISOString(),
        managementType: formData.managementType,
        treatmentPlan: formData.treatmentPlan || undefined,
      });
      toast.success("Fracture record charted");
      onSuccess(record);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to chart fracture record");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: 640, padding: 24, maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 className="section-title" style={{ margin: 0 }}>🦴 Chart Fracture / Injury</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <label className="form-label">Anatomical Site</label>
              <input type="text" className="form-control" placeholder="e.g. Left femur, mid-shaft" value={formData.anatomicalSite}
                onChange={(e) => setFormData({ ...formData, anatomicalSite: e.target.value })} required />
            </div>
            <div>
              <label className="form-label">Fracture Type / Classification</label>
              <input type="text" className="form-control" placeholder="e.g. Closed, transverse (32-A3)" value={formData.fractureType}
                onChange={(e) => setFormData({ ...formData, fractureType: e.target.value })} required />
            </div>
          </div>

          <div style={{ display: "flex", gap: 24 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.9rem" }}>
              <input type="checkbox" checked={formData.isOpen} onChange={(e) => setFormData({ ...formData, isOpen: e.target.checked })} />
              Open fracture
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.9rem" }}>
              <input type="checkbox" checked={formData.isDisplaced} onChange={(e) => setFormData({ ...formData, isDisplaced: e.target.checked })} />
              Displaced
            </label>
          </div>

          <div>
            <label className="form-label">Mechanism of Injury</label>
            <textarea className="form-control" rows={2} value={formData.mechanismOfInjury}
              onChange={(e) => setFormData({ ...formData, mechanismOfInjury: e.target.value })} />
          </div>

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <label className="form-label">Date/Time of Injury</label>
              <input type="datetime-local" className="form-control" value={formData.injuryDateTime}
                onChange={(e) => setFormData({ ...formData, injuryDateTime: e.target.value })} required />
            </div>
            <div>
              <label className="form-label">Management</label>
              <select className="form-control" value={formData.managementType}
                onChange={(e) => setFormData({ ...formData, managementType: e.target.value as "CONSERVATIVE" | "SURGICAL" })}>
                <option value="CONSERVATIVE">Conservative</option>
                <option value="SURGICAL">Surgical</option>
              </select>
            </div>
          </div>

          <div>
            <label className="form-label">Treatment Plan</label>
            <textarea className="form-control" rows={2} value={formData.treatmentPlan}
              onChange={(e) => setFormData({ ...formData, treatmentPlan: e.target.value })} />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Saving..." : "Chart Fracture"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
