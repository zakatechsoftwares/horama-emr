"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { getImplantItems, getCaseImplantUsage, logImplantUsage } from "@/lib/api/implants";
import type { TheaterCase } from "@/lib/api/theater";

export function ImplantUsagePanel({ theaterCase, onUpdate }: { theaterCase: TheaterCase; onUpdate: () => void }) {
  const [showForm, setShowForm] = useState(false);
  const [implantItemId, setImplantItemId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [lotNumber, setLotNumber] = useState("");
  const [size, setSize] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: items = [] } = useQuery({
    queryKey: ["implant-items-active"],
    queryFn: () => getImplantItems(true),
    enabled: showForm,
  });

  const { data: usage = [], refetch } = useQuery({
    queryKey: ["case-implant-usage", theaterCase.id],
    queryFn: () => getCaseImplantUsage(theaterCase.id),
  });

  const handleLog = async () => {
    if (!implantItemId) return toast.error("Select an implant");
    setSaving(true);
    try {
      await logImplantUsage({
        implantItemId, theaterCaseId: theaterCase.id, patientId: theaterCase.patient.id,
        quantity, lotNumber: lotNumber || undefined, size: size || undefined,
      });
      toast.success("Implant usage logged");
      setShowForm(false);
      setImplantItemId(""); setQuantity(1); setLotNumber(""); setSize("");
      refetch();
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to log implant usage");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="glass" style={{ padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <div className="section-title" style={{ fontSize: "0.95rem" }}>🔩 Implants Used</div>
        <button className="btn btn-secondary btn-sm" onClick={() => setShowForm(!showForm)}>
          {showForm ? "Cancel" : "+ Log Implant"}
        </button>
      </div>

      {showForm && (
        <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
          <select className="form-control" style={{ flex: 2, minWidth: 180 }} value={implantItemId} onChange={(e) => setImplantItemId(e.target.value)}>
            <option value="">Select implant...</option>
            {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.stock?.quantity ?? 0} in stock)</option>)}
          </select>
          <input type="number" min={1} className="form-control" style={{ width: 80 }} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} placeholder="Qty" />
          <input className="form-control" style={{ width: 120 }} value={lotNumber} onChange={(e) => setLotNumber(e.target.value)} placeholder="Lot #" />
          <input className="form-control" style={{ width: 100 }} value={size} onChange={(e) => setSize(e.target.value)} placeholder="Size" />
          <button className="btn btn-primary btn-sm" onClick={handleLog} disabled={saving}>{saving ? "Saving..." : "Log"}</button>
        </div>
      )}

      {usage.length === 0 ? (
        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No implants logged for this case yet</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {usage.map((u) => (
            <div key={u.id} style={{ fontSize: "0.85rem", display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
              <span><strong>{u.implantItem.name}</strong> × {u.quantity}{u.size ? ` (${u.size})` : ""}</span>
              <span style={{ color: "var(--text-muted)" }}>{u.lotNumber ? `Lot ${u.lotNumber}` : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
