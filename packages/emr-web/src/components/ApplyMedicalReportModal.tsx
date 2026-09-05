"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

interface Props {
  patient: { id: string; firstName: string; lastName: string; hospitalNumber?: string };
  onClose: () => void;
  onSuccess?: () => void;
}

// Front-desk request for a medical report on an existing patient — creates a
// MEDICAL_REPORT visit plus a DRAFT MedicalReport row (see POST /certificates/apply-report)
// that lands in the doctor's queue for the actual clinical content to be written.
export function ApplyMedicalReportModal({ patient, onClose, onSuccess }: Props) {
  const [reportType, setReportType] = useState("GENERAL");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/certificates/apply-report", { patientId: patient.id, reportType, notes });
      toast.success("Medical Report application submitted successfully!");
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 450, padding: 28 }}>
        <h3 style={{ margin: "0 0 16px", fontSize: "1.15rem" }}>Apply for Medical Report</h3>
        <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 20 }}>
          Patient: <strong>{patient.firstName} {patient.lastName}</strong>{patient.hospitalNumber ? ` (${patient.hospitalNumber})` : ""}
        </p>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label className="form-label">Report Type</label>
            <SearchableSelect className="form-control" value={reportType} onChange={(e) => setReportType(e.target.value)}>
              <option value="GENERAL">General Medical Report</option>
              <option value="FITNESS">Medical Fitness Certificate</option>
              <option value="SICK_LEAVE">Sick Leave Report</option>
              <option value="INSURANCE">Insurance Medical Report</option>
              <option value="MEDICO_LEGAL">Medico-Legal Report</option>
            </SearchableSelect>
          </div>
          <div style={{ marginBottom: 20 }}>
            <label className="form-label">Notes / Purpose of Request</label>
            <textarea
              className="form-control"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Requested by employer for sick leave validation..."
            />
          </div>
          <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit Application"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
