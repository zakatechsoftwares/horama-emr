import React, { useState } from "react";
import toast from "react-hot-toast";
import { TheaterCase, recordTheaterOperationNote } from "@/lib/api/theater";

export function RecordOperationNoteModal({ theaterCase, onClose, onSuccess }: { theaterCase: TheaterCase; onClose: () => void; onSuccess: () => void }) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    surgeon: `${theaterCase.surgeon.firstName} ${theaterCase.surgeon.lastName}`,
    anaesthetist: theaterCase.anaesthetist ? `${theaterCase.anaesthetist.firstName} ${theaterCase.anaesthetist.lastName}` : "",
    assistant: "",
    preOpDiagnosis: "",
    postOpDiagnosis: "",
    procedure: theaterCase.procedureName,
    anaesthesiaType: "",
    findings: "",
    procedureDetails: "",
    specimenSample: "",
    estimatedBloodLossMl: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await recordTheaterOperationNote(theaterCase.id, {
        ...form,
        periOperativeNurseId: theaterCase.circulatingNurse?.id || theaterCase.scrubNurse?.id || undefined,
        estimatedBloodLossMl: form.estimatedBloodLossMl || undefined,
      });
      toast.success("Operative note recorded");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record operative note");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Operative Note — {theaterCase.patient.firstName} {theaterCase.patient.lastName}</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit} style={{ padding: "20px 24px", maxHeight: "70vh", overflowY: "auto" }}>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <div>
              <label className="form-label">Surgeon *</label>
              <input className="form-control" required value={form.surgeon} onChange={(e) => setForm((p) => ({ ...p, surgeon: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Anaesthetist</label>
              <input className="form-control" value={form.anaesthetist} onChange={(e) => setForm((p) => ({ ...p, anaesthetist: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Assistant</label>
              <input className="form-control" value={form.assistant} onChange={(e) => setForm((p) => ({ ...p, assistant: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Anaesthesia Type</label>
              <input className="form-control" value={form.anaesthesiaType} onChange={(e) => setForm((p) => ({ ...p, anaesthesiaType: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Pre-Op Diagnosis *</label>
              <input className="form-control" required value={form.preOpDiagnosis} onChange={(e) => setForm((p) => ({ ...p, preOpDiagnosis: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Post-Op Diagnosis *</label>
              <input className="form-control" required value={form.postOpDiagnosis} onChange={(e) => setForm((p) => ({ ...p, postOpDiagnosis: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="form-label">Procedure *</label>
              <input className="form-control" required value={form.procedure} onChange={(e) => setForm((p) => ({ ...p, procedure: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="form-label">Findings *</label>
              <textarea className="form-control" rows={3} required value={form.findings} onChange={(e) => setForm((p) => ({ ...p, findings: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="form-label">Procedure Details *</label>
              <textarea className="form-control" rows={3} required value={form.procedureDetails} onChange={(e) => setForm((p) => ({ ...p, procedureDetails: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Specimen / Sample</label>
              <input className="form-control" value={form.specimenSample} onChange={(e) => setForm((p) => ({ ...p, specimenSample: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Estimated Blood Loss (ml)</label>
              <input type="number" min="0" className="form-control" value={form.estimatedBloodLossMl} onChange={(e) => setForm((p) => ({ ...p, estimatedBloodLossMl: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Save Operative Note"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
