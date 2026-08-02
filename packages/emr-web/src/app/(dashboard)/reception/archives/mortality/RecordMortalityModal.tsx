import React, { useState } from "react";
import { api } from "@/lib/api";
import toast from "react-hot-toast";

interface Patient {
  id: string;
  hospitalNumber: string;
  firstName: string;
  lastName: string;
}

export function RecordMortalityModal({ onClose, onSuccess }: { onClose: () => void, onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  const [formData, setFormData] = useState({
    dateOfDeath: new Date().toISOString().split('T')[0],
    timeOfDeath: "",
    primaryCause: "",
    secondaryCause: "",
    notes: ""
  });

  const handleSearch = async () => {
    if (!search.trim()) return;
    try {
      const res = await api.get(`/patients?q=${search}`);
      setSearchResults(res.data?.data || []);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Search failed");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) {
      toast.error("Please select a patient");
      return;
    }

    setLoading(true);
    try {
      await api.post("/archives/mortality", {
        patientId: selectedPatient.id,
        ...formData
      });
      toast.success("Mortality record added successfully");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record mortality");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Record Patient Mortality</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </div>

        <div style={{ padding: "20px 24px" }}>
          {!selectedPatient ? (
            <div>
              <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
                <input 
                  type="text" 
                  className="form-control" 
                  placeholder="Search patient by name or hospital number..." 
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSearch()}
                />
                <button className="btn btn-primary" type="button" onClick={handleSearch}>Search</button>
              </div>

              {searchResults.length > 0 && (
                <div style={{ maxHeight: 300, overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                  {searchResults.map(p => (
                    <div 
                      key={p.id} 
                      style={{ padding: 12, borderBottom: "1px solid var(--border-color)", cursor: "pointer" }}
                      onClick={() => setSelectedPatient(p)}
                      className="hover-bg"
                    >
                      <div style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{p.hospitalNumber}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: 20, padding: 12, background: "rgba(255,255,255,0.05)", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{selectedPatient.firstName} {selectedPatient.lastName}</div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{selectedPatient.hospitalNumber}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedPatient(null)}>Change</button>
              </div>

              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 16 }}>
                <div>
                  <label className="form-label">Date of Death *</label>
                  <input type="date" className="form-control" value={formData.dateOfDeath} onChange={e => setFormData({...formData, dateOfDeath: e.target.value})} required max={new Date().toISOString().split('T')[0]} />
                </div>
                <div>
                  <label className="form-label">Time of Death</label>
                  <input type="time" className="form-control" value={formData.timeOfDeath} onChange={e => setFormData({...formData, timeOfDeath: e.target.value})} />
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Primary Cause of Death *</label>
                <input type="text" className="form-control" value={formData.primaryCause} onChange={e => setFormData({...formData, primaryCause: e.target.value})} required />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Secondary / Underlying Cause</label>
                <input type="text" className="form-control" value={formData.secondaryCause} onChange={e => setFormData({...formData, secondaryCause: e.target.value})} />
              </div>

              <div style={{ marginBottom: 24 }}>
                <label className="form-label">Additional Notes</label>
                <textarea className="form-control" rows={3} value={formData.notes} onChange={e => setFormData({...formData, notes: e.target.value})} />
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={loading} style={{ background: "var(--red-500)", border: "none" }}>
                  {loading ? "Saving..." : "Confirm & Save Record"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
