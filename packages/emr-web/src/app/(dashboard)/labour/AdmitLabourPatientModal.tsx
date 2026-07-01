"use client";

import React, { useState, useEffect } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { createLabourRecord } from "@/lib/api/labour";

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
    // Fetch recent female patients
    api.get("/patients?gender=FEMALE")
      .then(res => setPatients(res.data || res))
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
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex justify-between items-center p-6 border-b">
          <h2 className="text-xl font-bold text-gray-800">Admit to Labour Ward</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700">
            <X size={24} />
          </button>
        </div>

        <div className="overflow-y-auto p-6 flex-1">
          {error && <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
          
          <form id="admit-form" onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Select Patient</label>
              <select
                required
                value={formData.patientId}
                onChange={(e) => setFormData({...formData, patientId: e.target.value})}
                className="w-full border rounded-md p-2 bg-gray-50"
              >
                <option value="">-- Select Patient --</option>
                {patients.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.hospitalNumber} - {p.firstName} {p.lastName}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Parity</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2+0"
                  value={formData.parity}
                  onChange={(e) => setFormData({...formData, parity: e.target.value})}
                  className="w-full border rounded-md p-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Type of Labour Onset</label>
                <select
                  required
                  value={formData.labourOnsetType}
                  onChange={(e) => setFormData({...formData, labourOnsetType: e.target.value})}
                  className="w-full border rounded-md p-2"
                >
                  <option value="Spontaneous">Spontaneous</option>
                  <option value="Induced">Induced</option>
                  <option value="Augmented">Augmented</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Labour Onset Time</label>
                <input
                  type="datetime-local"
                  required
                  value={formData.labourOnsetTime}
                  onChange={(e) => setFormData({...formData, labourOnsetTime: e.target.value})}
                  className="w-full border rounded-md p-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Active Labour Diagnosis</label>
                <input
                  type="datetime-local"
                  required
                  value={formData.activeLabourDiagnosisTime}
                  onChange={(e) => setFormData({...formData, activeLabourDiagnosisTime: e.target.value})}
                  className="w-full border rounded-md p-2"
                />
              </div>
            </div>

            <div className="border-t pt-4 mt-4">
              <h3 className="font-medium mb-3">Membranes Status</h3>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">ROM Type</label>
                  <select
                    value={formData.romType}
                    onChange={(e) => setFormData({...formData, romType: e.target.value})}
                    className="w-full border rounded-md p-2"
                  >
                    <option value="Intact">Intact</option>
                    <option value="Spontaneous">Spontaneous</option>
                    <option value="Artificial">Artificial</option>
                  </select>
                </div>
                {formData.romType !== "Intact" && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">ROM Date</label>
                      <input
                        type="date"
                        value={formData.romDate}
                        onChange={(e) => setFormData({...formData, romDate: e.target.value})}
                        className="w-full border rounded-md p-2"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">ROM Time</label>
                      <input
                        type="time"
                        value={formData.romTime}
                        onChange={(e) => setFormData({...formData, romTime: e.target.value})}
                        className="w-full border rounded-md p-2"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="border-t pt-4 mt-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Risk Factors (Comma separated)</label>
              <textarea
                rows={2}
                placeholder="e.g. Previous CS, Gestational Diabetes"
                value={formData.riskFactors}
                onChange={(e) => setFormData({...formData, riskFactors: e.target.value})}
                className="w-full border rounded-md p-2"
              />
            </div>
          </form>
        </div>

        <div className="p-6 border-t bg-gray-50 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 border rounded-md hover:bg-gray-100 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="admit-form"
            disabled={loading}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition disabled:opacity-50"
          >
            {loading ? "Admitting..." : "Admit to Labour Ward"}
          </button>
        </div>
      </div>
    </div>
  );
}
