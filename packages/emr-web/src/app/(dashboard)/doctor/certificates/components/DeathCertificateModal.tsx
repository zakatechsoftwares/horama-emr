"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

interface DeathCertificateModalProps {
  initialPatient?: any;
  // Pre-fills from the applicant's request (e.g. reception, from the mortality
  // register) so the doctor isn't forced to re-type what was already captured —
  // see certificatesController.ts's apply-death-cert and doctor/queue/page.tsx's
  // parseDeathInfo, which extract these from the queue Visit's notes.
  initialDateOfDeath?: string;
  initialTimeOfDeath?: string;
  initialImmediateCause?: string;
  onClose: () => void;
  onSuccess: (newCert: any) => void;
}

export function DeathCertificateModal({ initialPatient, initialDateOfDeath, initialTimeOfDeath, initialImmediateCause, onClose, onSuccess }: DeathCertificateModalProps) {
  const [patientSearch, setPatientSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(initialPatient || null);

  const [formData, setFormData] = useState({
    // initialDateOfDeath can arrive as a full ISO datetime (MortalityRecord.dateOfDeath
    // round-tripping through apply-death-cert) — <input type="date"> needs just the
    // YYYY-MM-DD portion, or it silently renders blank.
    dateOfDeath: initialDateOfDeath ? initialDateOfDeath.split("T")[0] : new Date().toISOString().split("T")[0],
    timeOfDeath: initialTimeOfDeath || "",
    immediateCause: initialImmediateCause || "",
    antecedentCauses: "",
    underlyingCauses: "",
    mannerOfDeath: "NATURAL",
  });

  const [submitting, setSubmitting] = useState(false);

  // Search patients
  const { data: patientResults, isLoading: searchingPatients } = useQuery({
    queryKey: ["deceased-patient-search-modal", patientSearch],
    queryFn: () => api.get(`/patients?q=${patientSearch}&limit=10`).then((r) => r.data),
    enabled: patientSearch.length >= 2,
  });

  const patients = Array.isArray(patientResults) ? patientResults : patientResults?.data || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) {
      toast.error("Please select a patient");
      return;
    }
    if (!formData.immediateCause.trim()) {
      toast.error("Immediate cause of death is required");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post("/certificates/death-certificates", {
        patientId: selectedPatient.id,
        ...formData,
      });
      toast.success("Death Certificate issued successfully");
      onSuccess(res.data);
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.error || "Failed to issue death certificate");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "700px", padding: "24px", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 className="section-title" style={{ margin: 0 }}>🕊️ Issue Medical Certificate of Death</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        {(initialDateOfDeath || initialTimeOfDeath || initialImmediateCause) && (
          <div style={{ padding: "10px 14px", background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", borderRadius: 6, marginBottom: 16, fontSize: "0.82rem", color: "var(--amber-400)" }}>
            ⚠️ Date, time and cause of death below were pre-filled from the applicant's request — please verify against your own clinical assessment before issuing.
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Deceased Patient Selection */}
          <div>
            <label className="form-label">Search Deceased Patient</label>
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
                        <div>
                          <strong>{p.firstName} {p.lastName}</strong>
                          <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>{p.gender || "—"}</span>
                        </div>
                        <div style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ padding: "10px 14px", background: "rgba(225, 29, 72, 0.1)", border: "1px solid var(--red-500)", borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <strong style={{ fontSize: "0.95rem" }}>Deceased: {selectedPatient.firstName} {selectedPatient.lastName}</strong>
                  <span style={{ color: "var(--red-400)", fontFamily: "monospace", marginLeft: 12 }}>{selectedPatient.hospitalNumber}</span>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedPatient(null)}>Change</button>
              </div>
            )}
          </div>

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {/* Date & Time of Death */}
            <div>
              <label className="form-label">Date of Death</label>
              <input
                type="date"
                className="form-control"
                value={formData.dateOfDeath}
                onChange={(e) => setFormData({ ...formData, dateOfDeath: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="form-label">Time of Death</label>
              <input
                type="time"
                className="form-control"
                value={formData.timeOfDeath}
                onChange={(e) => setFormData({ ...formData, timeOfDeath: e.target.value })}
              />
            </div>
          </div>

          {/* Manner of Death */}
          <div>
            <label className="form-label">Manner of Death</label>
            <SearchableSelect
              className="form-control"
              value={formData.mannerOfDeath}
              onChange={(e) => setFormData({ ...formData, mannerOfDeath: e.target.value })}
            >
              <option value="NATURAL">Natural Disease / Illness</option>
              <option value="ACCIDENTAL">Accidental Injury</option>
              <option value="PENDING">Pending Autopsy / Investigation</option>
              <option value="OTHER">Other Causes</option>
            </SearchableSelect>
          </div>

          {/* Immediate Cause */}
          <div>
            <label className="form-label">1. Immediate Cause of Death</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Cardiopulmonary arrest due to septic shock"
              value={formData.immediateCause}
              onChange={(e) => setFormData({ ...formData, immediateCause: e.target.value })}
              required
            />
          </div>

          {/* Antecedent Causes */}
          <div>
            <label className="form-label">2. Antecedent Causes (Consequence of)</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Severe lobar pneumonia with bacteremia"
              value={formData.antecedentCauses}
              onChange={(e) => setFormData({ ...formData, antecedentCauses: e.target.value })}
            />
          </div>

          {/* Underlying Causes */}
          <div>
            <label className="form-label">3. Underlying Conditions / Comorbidities</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Type 2 Diabetes Mellitus & Chronic Kidney Disease"
              value={formData.underlyingCauses}
              onChange={(e) => setFormData({ ...formData, underlyingCauses: e.target.value })}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Issuing..." : "🕊️ Issue Death Certificate"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
