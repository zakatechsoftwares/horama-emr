"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

interface MedicalReportModalProps {
  initialPatient?: any;
  onClose: () => void;
  onSuccess: (newReport: any) => void;
}

export function MedicalReportModal({ initialPatient, onClose, onSuccess }: MedicalReportModalProps) {
  const [patientSearch, setPatientSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(initialPatient || null);

  const [formData, setFormData] = useState({
    reportType: "GENERAL",
    clinicalSummary: "",
    diagnosis: "",
    recommendations: "",
    sickLeaveDays: "",
    startDate: new Date().toISOString().split("T")[0],
    endDate: "",
  });

  const [submitting, setSubmitting] = useState(false);

  // Search patients
  const { data: patientResults, isLoading: searchingPatients } = useQuery({
    queryKey: ["patient-search-modal", patientSearch],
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
    if (!formData.clinicalSummary.trim()) {
      toast.error("Please enter the clinical summary");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post("/certificates/medical-reports", {
        patientId: selectedPatient.id,
        ...formData,
      });
      toast.success("Medical Report issued successfully");
      // The API returns { report, invoice }; the print preview needs the report itself.
      onSuccess(res.data?.report ?? res.data);
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.error || "Failed to issue medical report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "700px", padding: "24px", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 className="section-title" style={{ margin: 0 }}>📝 Issue Medical Report / Certificate</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Patient Selection */}
          <div>
            <label className="form-label">Search Patient</label>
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
              <div style={{ padding: "10px 14px", background: "rgba(20, 184, 166, 0.1)", border: "1px solid var(--teal-500)", borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <strong style={{ fontSize: "0.95rem" }}>{selectedPatient.firstName} {selectedPatient.lastName}</strong>
                  <span style={{ color: "var(--teal-400)", fontFamily: "monospace", marginLeft: 12 }}>{selectedPatient.hospitalNumber}</span>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedPatient(null)}>Change</button>
              </div>
            )}
          </div>

          {/* Report Type */}
          <div>
            <label className="form-label">Report Category</label>
            <SearchableSelect
              className="form-control"
              value={formData.reportType}
              onChange={(e) => setFormData({ ...formData, reportType: e.target.value })}
            >
              <option value="GENERAL">General Medical Report / Summary</option>
              <option value="FITNESS">Medical Fitness Certificate (Work/School/Travel)</option>
              <option value="SICK_LEAVE">Sick Leave / Excuse Duty Certificate</option>
              <option value="INSURANCE">Insurance Medical Evaluation</option>
              <option value="MEDICO_LEGAL">Medico-Legal Evaluation Report</option>
            </SearchableSelect>
          </div>

          {/* Clinical Summary */}
          <div>
            <label className="form-label">Clinical Summary & Assessment</label>
            <textarea
              className="form-control"
              rows={4}
              placeholder="Detail patient's clinical history, physical evaluation findings, and status..."
              value={formData.clinicalSummary}
              onChange={(e) => setFormData({ ...formData, clinicalSummary: e.target.value })}
              required
            />
          </div>

          {/* Diagnosis */}
          <div>
            <label className="form-label">Clinical Diagnosis</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Acute Malaria & Febrile Illness (ICD-10 B54)"
              value={formData.diagnosis}
              onChange={(e) => setFormData({ ...formData, diagnosis: e.target.value })}
            />
          </div>

          {/* Sick Leave Section */}
          {formData.reportType === "SICK_LEAVE" && (
            <div className="max-md:!grid-cols-1" style={{ padding: 16, background: "rgba(225, 29, 72, 0.05)", border: "1px solid rgba(225, 29, 72, 0.2)", borderRadius: 8, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
              <div>
                <label className="form-label">Sick Leave Days</label>
                <input
                  type="number"
                  className="form-control"
                  placeholder="3"
                  value={formData.sickLeaveDays}
                  onChange={(e) => setFormData({ ...formData, sickLeaveDays: e.target.value })}
                />
              </div>
              <div>
                <label className="form-label">Start Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={formData.startDate}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                />
              </div>
              <div>
                <label className="form-label">End Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={formData.endDate}
                  onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                />
              </div>
            </div>
          )}

          {/* Recommendations */}
          <div>
            <label className="form-label">Doctor's Remarks & Recommendations</label>
            <textarea
              className="form-control"
              rows={2}
              placeholder="e.g. Fit for duties with light activities / Recommended for 3 days rest..."
              value={formData.recommendations}
              onChange={(e) => setFormData({ ...formData, recommendations: e.target.value })}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Issuing..." : "📜 Issue & Generate Report"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
