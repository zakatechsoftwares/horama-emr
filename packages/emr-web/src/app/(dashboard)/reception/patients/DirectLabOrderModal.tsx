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
  const [currentSelection, setCurrentSelection] = useState("");
  const [referringClinic, setReferringClinic] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/services").then((res) => {
      // res.data is an array. Filter for LABORATORY, RADIOLOGY, OTHER tests
      const labServices = (res.data || []).filter((s: any) => ["LABORATORY", "RADIOLOGY", "OTHER"].includes(s.category));
      setServices(labServices);
    }).catch(console.error);
  }, []);

  const handleAddService = () => {
    if (currentSelection && !selectedServiceIds.includes(currentSelection)) {
      setSelectedServiceIds((prev) => [...prev, currentSelection]);
      setCurrentSelection(""); // reset
    }
  };

  const removeService = (id: string) => {
    setSelectedServiceIds((prev) => prev.filter((s) => s !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedServiceIds.length === 0) {
      setError("Please select at least one investigation.");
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
      setError(err.response?.data?.error || "Failed to create direct investigation order.");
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
        <h2 style={{ margin: "0 0 16px" }}>Direct Investigation Order for {patient.firstName} {patient.lastName}</h2>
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
            <label className="form-label">Select Investigations</label>
            <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
              <select 
                className="form-control" 
                value={currentSelection} 
                onChange={(e) => setCurrentSelection(e.target.value)}
                style={{ flex: 1 }}
              >
                <option value="">-- Choose a lab test --</option>
                {services.map(s => (
                  <option key={s.id} value={s.id} disabled={selectedServiceIds.includes(s.id)}>
                    {s.name} (₦{Number(s.price).toLocaleString()})
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-secondary" onClick={handleAddService} disabled={!currentSelection}>
                Add
              </button>
            </div>

            {selectedServiceIds.length > 0 && (
              <div style={{ border: "1px solid var(--border-color)", borderRadius: "8px", overflow: "hidden" }}>
                {selectedServiceIds.map((id) => {
                  const s = services.find(x => x.id === id);
                  if (!s) return null;
                  return (
                    <div key={id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--border-color)" }}>
                      <span>{s.name}</span>
                      <button type="button" onClick={() => removeService(id)} style={{ background: "none", border: "none", color: "var(--red-400)", cursor: "pointer", fontWeight: 700 }}>
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {services.length === 0 && <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: 8 }}>Loading services...</div>}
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
