"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { createPhysioSession, PhysioSession } from "@/lib/api/physio";

interface PhysioSessionModalProps {
  patient: { id: string; firstName: string; lastName: string; hospitalNumber: string };
  onClose: () => void;
  onSuccess: (session: PhysioSession) => void;
}

export function PhysioSessionModal({ patient, onClose, onSuccess }: PhysioSessionModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    exercisesPrescribed: "",
    painScore: "",
    mobilityScore: "",
    progressNotes: "",
    nextFollowUpDate: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.exercisesPrescribed.trim()) return toast.error("Exercises prescribed is required");

    setSubmitting(true);
    try {
      const session = await createPhysioSession({
        patientId: patient.id,
        exercisesPrescribed: form.exercisesPrescribed,
        painScore: form.painScore ? Number(form.painScore) : undefined,
        mobilityScore: form.mobilityScore ? Number(form.mobilityScore) : undefined,
        progressNotes: form.progressNotes || undefined,
        nextFollowUpDate: form.nextFollowUpDate ? new Date(form.nextFollowUpDate).toISOString() : undefined,
      });
      toast.success("Session logged");
      onSuccess(session);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to log session");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: 560, padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 className="section-title" style={{ margin: 0 }}>🏃 Log Physiotherapy Session</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>
        <div style={{ marginBottom: 16, fontSize: "0.9rem", color: "var(--text-muted)" }}>
          {patient.firstName} {patient.lastName} <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{patient.hospitalNumber}</span>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <label className="form-label">Exercises Prescribed</label>
            <textarea className="form-control" rows={3} value={form.exercisesPrescribed}
              onChange={(e) => setForm({ ...form, exercisesPrescribed: e.target.value })} required />
          </div>

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <label className="form-label">Pain Score (0-10)</label>
              <input type="number" min={0} max={10} className="form-control" value={form.painScore}
                onChange={(e) => setForm({ ...form, painScore: e.target.value })} />
            </div>
            <div>
              <label className="form-label">Mobility Score (0-10)</label>
              <input type="number" min={0} max={10} className="form-control" value={form.mobilityScore}
                onChange={(e) => setForm({ ...form, mobilityScore: e.target.value })} />
            </div>
          </div>

          <div>
            <label className="form-label">Progress Notes</label>
            <textarea className="form-control" rows={2} value={form.progressNotes}
              onChange={(e) => setForm({ ...form, progressNotes: e.target.value })} />
          </div>

          <div>
            <label className="form-label">Next Follow-up Date</label>
            <input type="date" className="form-control" value={form.nextFollowUpDate}
              onChange={(e) => setForm({ ...form, nextFollowUpDate: e.target.value })} />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? "Saving..." : "Log Session"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
