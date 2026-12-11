"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { createFracture, FractureRecord } from "@/lib/api/fractures";

interface FractureChartFormProps {
  patientId: string;
  encounterId?: string;
  admissionId?: string;
  onSaved: (record: FractureRecord) => void;
  onCancel?: () => void;
}

// The fracture fields, shared by the consultation note's Examination tab, the ward
// round / progress note, and a patient's past-notes timeline. Saves immediately via
// POST /api/fractures — always scoped to an encounter or admission, never standalone.
export function FractureChartForm({ patientId, encounterId, admissionId, onSaved, onCancel }: FractureChartFormProps) {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.anatomicalSite.trim() || !formData.fractureType.trim()) {
      return toast.error("Anatomical site and fracture type are required");
    }

    setSubmitting(true);
    try {
      const record = await createFracture({
        patientId,
        encounterId,
        admissionId,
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
      onSaved(record);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to chart fracture record");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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
        {onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? "Saving..." : "Chart Fracture"}
        </button>
      </div>
    </form>
  );
}
