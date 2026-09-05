"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import {
  getImplantItems, createImplantItem, updateImplantItem, receiveImplantStock, getImplantAlerts, ImplantItem,
} from "@/lib/api/implants";

export default function AdminImplantsPage() {
  const qc = useQueryClient();
  const [showItemModal, setShowItemModal] = useState(false);
  const [editItem, setEditItem] = useState<ImplantItem | null>(null);
  const [itemForm, setItemForm] = useState({ sku: "", name: "", category: "", manufacturer: "", unit: "", minimumStock: 5, sellingPrice: "" });
  const [receiveFor, setReceiveFor] = useState<ImplantItem | null>(null);
  const [receiveForm, setReceiveForm] = useState({ quantity: 1, batchNumber: "", supplier: "", unitCost: "" });
  const [actionError, setActionError] = useState("");

  const { data: items = [], isLoading } = useQuery<ImplantItem[]>({
    queryKey: ["admin-implant-items"],
    queryFn: () => getImplantItems(),
    refetchInterval: 30_000,
  });

  const { data: alerts = [] } = useQuery({
    queryKey: ["implant-alerts"],
    queryFn: getImplantAlerts,
    refetchInterval: 60_000,
  });

  const openEdit = (item: ImplantItem) => {
    setEditItem(item);
    setItemForm({
      sku: item.sku || "", name: item.name, category: item.category || "", manufacturer: item.manufacturer || "",
      unit: item.unit, minimumStock: item.minimumStock, sellingPrice: item.sellingPrice || "",
    });
    setShowItemModal(true);
  };

  const handleSubmitItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");
    try {
      const payload = {
        sku: itemForm.sku || undefined, name: itemForm.name, category: itemForm.category || undefined,
        manufacturer: itemForm.manufacturer || undefined, unit: itemForm.unit,
        minimumStock: itemForm.minimumStock, sellingPrice: itemForm.sellingPrice ? Number(itemForm.sellingPrice) : undefined,
      };
      if (editItem) await updateImplantItem(editItem.id, payload);
      else await createImplantItem(payload);
      qc.invalidateQueries({ queryKey: ["admin-implant-items"] });
      setShowItemModal(false);
      setEditItem(null);
      setItemForm({ sku: "", name: "", category: "", manufacturer: "", unit: "", minimumStock: 5, sellingPrice: "" });
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to save implant item");
    }
  };

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveFor) return;
    try {
      await receiveImplantStock({
        implantItemId: receiveFor.id, quantity: receiveForm.quantity,
        batchNumber: receiveForm.batchNumber || undefined, supplier: receiveForm.supplier || undefined,
        unitCost: receiveForm.unitCost ? Number(receiveForm.unitCost) : undefined,
      });
      qc.invalidateQueries({ queryKey: ["admin-implant-items"] });
      setReceiveFor(null);
      setReceiveForm({ quantity: 1, batchNumber: "", supplier: "", unitCost: "" });
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to receive stock");
    }
  };

  return (
    <>
      <TopBar title="Implants" subtitle="Manage implant/prosthetic catalog, stock, and receiving" />
      <div className="page-content">
        {alerts.length > 0 && (
          <div className="glass animate-fade-up" style={{ padding: 16, marginBottom: 16, border: "1px solid rgba(239,68,68,0.3)" }}>
            <strong style={{ color: "var(--red-400)" }}>⚠️ {alerts.length} implant(s) critically low on stock</strong>
            <div style={{ marginTop: 8, fontSize: "0.85rem", color: "var(--text-muted)" }}>
              {alerts.map((a) => a.implantItem.name).join(", ")}
            </div>
          </div>
        )}

        {showItemModal && (
          <div className="modal-overlay">
            <div className="modal-content glass animate-fade-up" style={{ maxWidth: 480 }}>
              <div className="modal-header">
                <h3 style={{ margin: 0 }}>{editItem ? `Edit ${editItem.name}` : "Add Implant"}</h3>
                <button className="btn-icon" onClick={() => { setShowItemModal(false); setEditItem(null); }}>×</button>
              </div>
              <form onSubmit={handleSubmitItem} style={{ padding: "20px 24px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Name *</label>
                    <input className="form-control" value={itemForm.name} onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))} required placeholder="e.g. Dynamic Hip Screw" />
                  </div>
                  <div>
                    <label className="form-label">Category</label>
                    <input className="form-control" value={itemForm.category} onChange={(e) => setItemForm((p) => ({ ...p, category: e.target.value }))} placeholder="e.g. Hip Implant, Plate, IM Nail" />
                  </div>
                  <div>
                    <label className="form-label">Manufacturer</label>
                    <input className="form-control" value={itemForm.manufacturer} onChange={(e) => setItemForm((p) => ({ ...p, manufacturer: e.target.value }))} />
                  </div>
                  <div>
                    <label className="form-label">Unit *</label>
                    <input className="form-control" value={itemForm.unit} onChange={(e) => setItemForm((p) => ({ ...p, unit: e.target.value }))} required placeholder="e.g. piece" />
                  </div>
                  <div>
                    <label className="form-label">Minimum Stock</label>
                    <input type="number" className="form-control" value={itemForm.minimumStock} onChange={(e) => setItemForm((p) => ({ ...p, minimumStock: Number(e.target.value) }))} />
                  </div>
                  <div>
                    <label className="form-label">Selling Price</label>
                    <input type="number" className="form-control" value={itemForm.sellingPrice} onChange={(e) => setItemForm((p) => ({ ...p, sellingPrice: e.target.value }))} />
                  </div>
                </div>
                {actionError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                    ⚠️ {actionError}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10, borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
                  <button type="submit" className="btn btn-primary">✅ {editItem ? "Save Changes" : "Create Implant"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowItemModal(false); setEditItem(null); }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {receiveFor && (
          <div className="modal-overlay">
            <div className="modal-content glass animate-fade-up" style={{ maxWidth: 420 }}>
              <div className="modal-header">
                <h3 style={{ margin: 0 }}>Receive Stock — {receiveFor.name}</h3>
                <button className="btn-icon" onClick={() => setReceiveFor(null)}>×</button>
              </div>
              <form onSubmit={handleReceive} style={{ padding: "20px 24px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Quantity *</label>
                    <input type="number" min={1} className="form-control" value={receiveForm.quantity} onChange={(e) => setReceiveForm((p) => ({ ...p, quantity: Number(e.target.value) }))} required />
                  </div>
                  <div>
                    <label className="form-label">Batch Number</label>
                    <input className="form-control" value={receiveForm.batchNumber} onChange={(e) => setReceiveForm((p) => ({ ...p, batchNumber: e.target.value }))} />
                  </div>
                  <div>
                    <label className="form-label">Supplier</label>
                    <input className="form-control" value={receiveForm.supplier} onChange={(e) => setReceiveForm((p) => ({ ...p, supplier: e.target.value }))} />
                  </div>
                  <div>
                    <label className="form-label">Unit Cost</label>
                    <input type="number" className="form-control" value={receiveForm.unitCost} onChange={(e) => setReceiveForm((p) => ({ ...p, unitCost: e.target.value }))} />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10, borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
                  <button type="submit" className="btn btn-primary">✅ Receive Stock</button>
                  <button type="button" className="btn btn-secondary" onClick={() => setReceiveFor(null)}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 600 }}>Implant Catalog ({items.length})</h2>
          <button className="btn btn-primary" onClick={() => { setEditItem(null); setItemForm({ sku: "", name: "", category: "", manufacturer: "", unit: "", minimumStock: 5, sellingPrice: "" }); setShowItemModal(true); }}>+ Add Implant</button>
        </div>

        {isLoading && <div className="glass" style={{ padding: "48px 24px", textAlign: "center", color: "var(--text-muted)" }}>Loading implants...</div>}
        {!isLoading && items.length === 0 && (
          <div className="glass" style={{ padding: "48px 24px", textAlign: "center", color: "var(--text-muted)" }}>No implants in the catalog yet.</div>
        )}

        <div className="overflow-x-auto"><table className="emr-table">
          <thead>
            <tr><th>Name</th><th>Category</th><th>Manufacturer</th><th>Stock</th><th>Min. Stock</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const qty = item.stock?.quantity ?? 0;
              const low = qty <= item.minimumStock;
              return (
                <tr key={item.id}>
                  <td style={{ fontWeight: 600 }}>{item.name}</td>
                  <td>{item.category || "—"}</td>
                  <td>{item.manufacturer || "—"}</td>
                  <td style={{ color: low ? "var(--red-400)" : "var(--text-primary)", fontWeight: 600 }}>{qty} {item.unit}</td>
                  <td>{item.minimumStock}</td>
                  <td><span className={`badge ${item.isActive ? "badge-green" : "badge-slate"}`}>{item.isActive ? "Active" : "Inactive"}</span></td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEdit(item)}>Edit</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setReceiveFor(item)}>Receive Stock</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
    </>
  );
}
