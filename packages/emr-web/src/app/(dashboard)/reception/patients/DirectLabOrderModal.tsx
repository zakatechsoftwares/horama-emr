"use client";
import { useState, useEffect } from "react";
import { api } from "@/lib/api";

export function DirectLabOrderModal({
  patient,
  onClose,
  onSuccess
}: {
  patient: { id: string; firstName: string; lastName: string };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [services, setServices] = useState<any[]>([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [referringClinic, setReferringClinic] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/services?category=Laboratory").then((res) => {
      setServices(res.data.services || []);
    }).catch(console.error);
  }, []);

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedServiceIds.length === 0) {
      setError("Please select at least one lab test.");
      return;
    }
    
    setLoading(true);
    setError("");

    try {
      await api.post("/visits/direct-lab", {
        patientId: patient.id,
        referringClinic,
        serviceIds: selectedServiceIds
      });
      onSuccess();
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to create direct lab order.");
      setLoading(false);
    }
  };

  return (
    <div style={{
      position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)",
      display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000,
    }}>
      <div className="glass" style={{ width: 600, maxWidth: "90vw", padding: 24, maxHeight: "90vh", overflowY: "auto" }}>
        <h2 style={{ margin: "0 0 16px" }}>Direct Lab Order for {patient.firstName} {patient.lastName}</h2>
        {error && <div style={{ color: "var(--red-400)", marginBottom: 16 }}>{error}</div>}
        
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label className="form-label">Referring Clinic / Doctor (Optional)</label>
            <input 
              type="text" 
              className="form-control" 
              placeholder="e.g. Dr. Smith / City Hospital"
              value={referringClinic}
              onChange={(e) => setReferringClinic(e.target.value)}
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label className="form-label">Select Laboratory Tests</label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", maxHeight: "300px", overflowY: "auto", padding: "10px", border: "1px solid var(--border-color)", borderRadius: "8px" }}>
              {services.map(s => (
                <label key={s.id} style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "0.9rem" }}>
                  <input 
                    type="checkbox" 
                    checked={selectedServiceIds.includes(s.id)}
                    onChange={() => toggleService(s.id)}
                  />
                  <span>{s.name} <span style={{ color: "var(--teal-400)" }}>(₦{Number(s.price).toLocaleString()})</span></span>
                </label>
              ))}
              {services.length === 0 && <div style={{ color: "var(--text-muted)" }}>Loading services...</div>}
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 24 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading || selectedServiceIds.length === 0}>
              {loading ? "Processing..." : "Create Order & Invoice"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
