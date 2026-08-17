"use client";

import React, { useState, useEffect } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { createLabourRecord } from "@/lib/api/labour";
import { SearchableSelect } from "@/components/SearchableSelect";

interface Props {
  onClose: () => void;
  onSuccess: () => void;
}

export default function AdmitLabourPatientModal({ onClose, onSuccess }: Props) {
  const [patients, setPatients] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [formData, setFormData] = useState({
    patientId: "",
    name: "", // Will be filled from patient
    parity: "",
    labourOnsetTime: "",
    labourOnsetType: "Spontaneous",
    activeLabourDiagnosisTime: "",
    romDate: "",
    romTime: "",
    romType: "Intact",
    riskFactors: "",
  });

  useEffect(() => {
    // Fetch female patients not already in active labour who have had vitals
    // taken by a nurse today (i.e. triaged and ready for clinical action)
    api.get("/patients?gender=FEMALE&excludeActiveLabour=true&vitalsRecorded=true")
      .then(res => setPatients(res.data?.data || res.data || [])) // handle both potential structures based on patientController
      .catch(err => console.error(err));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      // Find patient name
      const selectedPatient = patients.find(p => p.id === formData.patientId);
      if (!selectedPatient) throw new Error("Please select a valid patient");

      await createLabourRecord({
        ...formData,
        name: `${selectedPatient.firstName} ${selectedPatient.lastName}`,
        labourOnsetTime: new Date(formData.labourOnsetTime).toISOString(),
        activeLabourDiagnosisTime: formData.activeLabourDiagnosisTime ? new Date(formData.activeLabourDiagnosisTime).toISOString() : new Date().toISOString(),
        romDate: formData.romDate ? new Date(formData.romDate).toISOString() : null,
        romTime: formData.romTime ? new Date(`1970-01-01T${formData.romTime}:00Z`).toISOString() : null, // Store time if needed or just use romDate as full datetime
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || "Failed to admit patient");
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: "800px", display: "flex", flexDirection: "column", maxHeight: "90vh", padding: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
          <h2 className="section-title" style={{ margin: 0 }}>Admit to Labour Ward</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>
            <X size={24} />
          </button>
        </div>

        <div style={{ overflowY: "auto", padding: "24px", flex: 1 }}>
          {error && <div style={{ marginBottom: "16px", padding: "12px", background: "rgba(255, 71, 87, 0.1)", color: "var(--red-400)", borderRadius: "8px", fontSize: "0.875rem" }}>{error}</div>}
          
          <form id="admit-form" onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div>
              <label className="form-label">Select Patient</label>
              <SearchableSelect
                required
                value={formData.patientId}
                onChange={(e) => setFormData({...formData, patientId: e.target.value})}
                className="form-control"
              >
                <option value="">-- Select Patient --</option>
                {patients.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.hospitalNumber} - {p.firstName} {p.lastName}
                  </option>
                ))}
              </SearchableSelect>
            </div>

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
              <div>
                <label className="form-label">Parity</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2+0"
                  value={formData.parity}
                  onChange={(e) => setFormData({...formData, parity: e.target.value})}
                  className="form-control"
                />
              </div>
              <div>
                <label className="form-label">Type of Labour Onset</label>
                <SearchableSelect
                  required
                  value={formData.labourOnsetType}
                  onChange={(e) => setFormData({...formData, labourOnsetType: e.target.value})}
                  className="form-control"
                >
                  <option value="Spontaneous">Spontaneous</option>
                  <option value="Induced">Induced</option>
                  <option value="Augmented">Augmented</option>
                </SearchableSelect>
              </div>
            </div>

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
              <div>
                <label className="form-label">Labour Onset Time</label>
                <input
                  type="datetime-local"
                  required
                  value={formData.labourOnsetTime}
                  onChange={(e) => setFormData({...formData, labourOnsetTime: e.target.value})}
                  className="form-control"
                />
              </div>
              <div>
                <label className="form-label">Active Labour Diagnosis</label>
                <input
                  type="datetime-local"
                  required
                  value={formData.activeLabourDiagnosisTime}
                  onChange={(e) => setFormData({...formData, activeLabourDiagnosisTime: e.target.value})}
                  className="form-control"
                />
              </div>
            </div>

            <div style={{ borderTop: "1px solid var(--border-color)", paddingTop: "16px", marginTop: "16px" }}>
              <h3 className="section-title" style={{ fontSize: "1rem", marginBottom: "12px" }}>Membranes Status</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
                <div>
                  <label className="form-label">ROM Type</label>
                  <SearchableSelect
                    value={formData.romType}
                    onChange={(e) => setFormData({...formData, romType: e.target.value})}
                    className="form-control"
                  >
                    <option value="Intact">Intact</option>
                    <option value="Spontaneous">Spontaneous</option>
                    <option value="Artificial">Artificial</option>
                  </SearchableSelect>
                </div>
                {formData.romType !== "Intact" && (
                  <>
                    <div>
                      <label className="form-label">ROM Date</label>
                      <input
                        type="date"
                        value={formData.romDate}
                        onChange={(e) => setFormData({...formData, romDate: e.target.value})}
                        className="form-control"
                      />
                    </div>
                    <div>
                      <label className="form-label">ROM Time</label>
                      <input
                        type="time"
                        value={formData.romTime}
                        onChange={(e) => setFormData({...formData, romTime: e.target.value})}
                        className="form-control"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            <div style={{ borderTop: "1px solid var(--border-color)", paddingTop: "16px", marginTop: "16px" }}>
              <label className="form-label">Risk Factors (Comma separated)</label>
              <textarea
                rows={2}
                placeholder="e.g. Previous CS, Gestational Diabetes"
                value={formData.riskFactors}
                onChange={(e) => setFormData({...formData, riskFactors: e.target.value})}
                className="form-control"
              />
            </div>
          </form>
        </div>

        <div style={{ padding: "20px 24px", borderTop: "1px solid var(--border-color)", background: "rgba(0,0,0,0.1)", display: "flex", justifyContent: "flex-end", gap: "12px" }}>
          <button
            onClick={onClose}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="admit-form"
            disabled={loading}
            className="btn btn-primary"
          >
            {loading ? "Admitting..." : "Admit to Labour Ward"}
          </button>
        </div>
      </div>
    </div>
  );
}
