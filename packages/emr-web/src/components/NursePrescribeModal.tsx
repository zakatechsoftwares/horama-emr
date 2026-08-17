"use client";
import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import { NURSE_PRESCRIBABLE_DRUG_CATEGORIES } from "@emr/shared";
import { SearchableSelect } from "@/components/SearchableSelect";

interface NursePrescribeModalProps {
  visitId: string;
  patientId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function NursePrescribeModal({ visitId, patientId, onClose, onSuccess }: NursePrescribeModalProps) {
  const [drugs, setDrugs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lines, setLines] = useState<any[]>([{ drugItemId: "", drugName: "", quantity: 1, notes: "" }]);

  useEffect(() => {
    api
      .get("/pharmacy/drugs", { params: { category: NURSE_PRESCRIBABLE_DRUG_CATEGORIES.join(",") } })
      .then((r) => setDrugs(r.data))
      .catch(console.error);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      // 1. Ensure an encounter exists for this visit
      const encRes = await api.post("/encounters", {
        patientId,
        visitId,
        type: "OUTPATIENT",
        consultationPlace: "CLINIC",
      });
      const encounterId = encRes.data.id;

      // 2. Submit prescriptions
      const validLines = lines.filter((l) => l.drugItemId);
      if (validLines.length === 0) {
        throw new Error("Please add at least one item.");
      }

      const mappedRx = validLines.map((l) => {
        const drug = drugs.find((d) => d.id === l.drugItemId);
        return {
          drugItemId: l.drugItemId,
          drugName: `${drug.genericName} ${drug.brandName ? `(${drug.brandName})` : ""}`,
          dose: "1",
          frequency: "stat",
          duration: "1 day",
          quantity: l.quantity,
          route: "N/A",
          notes: l.notes || "Consumable / Nurse Administered",
        };
      });

      await api.post("/prescriptions", {
        encounterId,
        patientId,
        lines: mappedRx,
      });

      onSuccess();
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || "Failed to prescribe");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-content animate-fade-up" style={{ maxWidth: 700 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700 }}>Prescribe Consumables / Items</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", fontSize: "1.5rem", cursor: "pointer", color: "var(--text-muted)" }}>&times;</button>
        </div>

        {error && (
          <div style={{ padding: 12, background: "rgba(239,68,68,0.1)", color: "var(--red-400)", borderRadius: 6, marginBottom: 16, fontSize: "0.875rem" }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {lines.map((line, i) => (
            <div key={i} style={{ display: "flex", gap: 12, marginBottom: 12, alignItems: "flex-start" }}>
              <div style={{ flex: 2 }}>
                <label className="form-label">Item / Consumable</label>
                {(() => {
                  const selectedDrug = drugs.find((d) => d.id === line.drugItemId);
                  return (
                    <>
                      <SearchableSelect
                        className="form-control"
                        value={line.drugItemId}
                        style={selectedDrug?.isNearExpiry ? { color: "#dc2626", fontWeight: "bold", borderColor: "#ef4444" } : undefined}
                        onChange={(e) => {
                          const newLines = [...lines];
                          newLines[i].drugItemId = e.target.value;
                          setLines(newLines);
                        }}
                        required
                      >
                        <option value="">-- Select IV Fluid / Consumable --</option>
                        {drugs.map((d) => (
                          <option
                            key={d.id}
                            value={d.id}
                            style={(d as any).isNearExpiry ? { color: "#dc2626", fontWeight: "bold" } : undefined}
                          >
                            {(d as any).isNearExpiry ? "⚠️ [NEAR EXPIRY] " : ""}
                            {d.genericName} {d.brandName ? `(${d.brandName})` : ""} - {d.form}
                          </option>
                        ))}
                      </SearchableSelect>
                      {selectedDrug?.isNearExpiry && (
                        <div style={{ color: "#dc2626", fontSize: "0.72rem", fontWeight: "bold", marginTop: 2 }}>
                          ⚠️ Near Expiry Item Selected
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              <div style={{ flex: 1 }}>
                <label className="form-label">Quantity</label>
                <input
                  type="number"
                  className="form-control"
                  min="1"
                  value={line.quantity}
                  onChange={(e) => {
                    const newLines = [...lines];
                    newLines[i].quantity = parseInt(e.target.value) || 1;
                    setLines(newLines);
                  }}
                  required
                />
              </div>
              <div style={{ flex: 1.5 }}>
                <label className="form-label">Notes (Optional)</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="e.g. For wound dressing"
                  value={line.notes}
                  onChange={(e) => {
                    const newLines = [...lines];
                    newLines[i].notes = e.target.value;
                    setLines(newLines);
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginTop: 28, color: "var(--red-400)", border: "1px solid var(--red-400)" }}
                onClick={() => setLines(lines.filter((_, idx) => idx !== i))}
                disabled={lines.length === 1}
              >
                &times;
              </button>
            </div>
          ))}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setLines([...lines, { drugItemId: "", drugName: "", quantity: 1, notes: "" }])}
          >
            + Add Another Item
          </button>

          <div style={{ marginTop: 24, display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Prescribing..." : "Prescribe Items"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
