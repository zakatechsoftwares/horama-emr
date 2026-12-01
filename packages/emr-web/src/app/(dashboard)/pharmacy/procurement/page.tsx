"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { format } from "date-fns";
import Link from "next/link";
import toast from "react-hot-toast";
import { matchesSearch } from "@/lib/search";

interface Drug {
  id: string;
  genericName: string;
  strength: string | null;
  unit: string;
  baseUnit?: string | null;
  conversionFactor?: number | null;
  category: string | null;
  isActive: boolean;
}

interface POLine {
  id: string;
  drugItemId: string;
  quantity: number;
  unitCost: string;
  totalCost: string;
  drugItem: Drug;
}

interface PurchaseOrder {
  id: string;
  supplierName: string;
  poStatus: string;
  expectedDelivery: string | null;
  totalAmount: string;
  notes: string | null;
  createdAt: string;
  createdBy: { firstName: string; lastName: string };
  lines: POLine[];
}

export default function PharmacyProcurementPage() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [viewPo, setViewPo] = useState<PurchaseOrder | null>(null);

  // Form states
  const [supplierName, setSupplierName] = useState("");
  const [expectedDelivery, setExpectedDelivery] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<{ drugItemId: string; quantity: number; unitCost: string }[]>([]);

  // Drug search state
  const [drugSearch, setDrugSearch] = useState("");
  const [selectedDrug, setSelectedDrug] = useState<Drug | null>(null);
  const [lineQty, setLineQty] = useState("");
  const [lineUnitCost, setLineUnitCost] = useState("");

  const { data: pos = [], isLoading: posLoading } = useQuery<PurchaseOrder[]>({
    queryKey: ["pharmacy-pos"],
    queryFn: () => api.get("/pharmacy/procurement").then((r) => r.data),
  });

  const { data: drugs = [] } = useQuery<Drug[]>({
    queryKey: ["pharmacy-drugs-all"],
    queryFn: () => api.get("/pharmacy/drugs/all").then((r) => r.data),
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post("/pharmacy/procurement", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pharmacy-pos"] });
      setShowCreate(false);
      setSupplierName("");
      setExpectedDelivery("");
      setNotes("");
      setLines([]);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to create PO"),
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.patch(`/pharmacy/procurement/${id}`, { poStatus: status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pharmacy-pos"] });
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      toast.success("PO updated successfully");
      setViewPo(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to update PO"),
  });

  const handleAddLine = () => {
    if (!selectedDrug || !lineQty || !lineUnitCost) return;
    setLines([...lines, { drugItemId: selectedDrug.id, quantity: parseInt(lineQty), unitCost: lineUnitCost }]);
    setSelectedDrug(null);
    setDrugSearch("");
    setLineQty("");
    setLineUnitCost("");
  };

  const handleRemoveLine = (idx: number) => {
    setLines(lines.filter((_, i) => i !== idx));
  };

  const handleSubmit = () => {
    if (!supplierName || lines.length === 0) return toast("Supplier name and at least 1 item are required");
    createMutation.mutate({
      supplierName,
      expectedDelivery: expectedDelivery || null,
      notes,
      lines
    });
  };

  const statusBadge = (s: string) => {
    switch (s) {
      case "DRAFT": return "badge-slate";
      case "SENT": return "badge-blue";
      case "DELIVERED": return "badge-green";
      case "CANCELLED": return "badge-red";
      default: return "badge-slate";
    }
  };

  return (
    <>
      <TopBar title="Procurement & Purchase Orders" subtitle="Manage external supplier orders" />
      <div className="page-content">
        
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 24 }}>
          <div style={{ display: "flex", gap: 12 }}>
            <Link href="/pharmacy" className="btn btn-secondary">← Back to Pharmacy</Link>
          </div>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>➕ Create Purchase Order</button>
        </div>

        <div className="glass animate-fade-up">
          {posLoading ? (
            <div className="p-8 flex justify-center">Loading...</div>
          ) : pos.length === 0 ? (
            <div className="p-8 text-center text-muted">No Purchase Orders found</div>
          ) : (
            <div className="overflow-x-auto"><table className="emr-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Supplier</th>
                  <th>Items</th>
                  <th>Total Cost</th>
                  <th>Expected Delivery</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pos.map(po => (
                  <tr key={po.id}>
                    <td>{format(new Date(po.createdAt), "dd MMM yyyy")}</td>
                    <td style={{ fontWeight: 600 }}>{po.supplierName}</td>
                    <td>{po.lines.length} item(s)</td>
                    <td>₦{parseFloat(po.totalAmount).toLocaleString()}</td>
                    <td>{po.expectedDelivery ? format(new Date(po.expectedDelivery), "dd MMM yyyy") : "—"}</td>
                    <td><span className={`badge ${statusBadge(po.poStatus)}`}>{po.poStatus}</span></td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => setViewPo(po)}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>

      </div>

      {/* View PO Modal */}
      {viewPo && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-up" style={{ maxWidth: 700 }}>
            <div className="modal-header">
              <h3>Purchase Order Details</h3>
              <button className="btn btn-secondary" onClick={() => setViewPo(null)}>✕</button>
            </div>
            <div style={{ padding: "20px 0" }}>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Supplier</div>
                  <div style={{ fontWeight: 600, fontSize: "1.1rem" }}>{viewPo.supplierName}</div>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Created By</div>
                  <div>{viewPo.createdBy.firstName} {viewPo.createdBy.lastName} on {format(new Date(viewPo.createdAt), "dd MMM yyyy")}</div>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Status</div>
                  <div><span className={`badge ${statusBadge(viewPo.poStatus)}`}>{viewPo.poStatus}</span></div>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Expected Delivery</div>
                  <div>{viewPo.expectedDelivery ? format(new Date(viewPo.expectedDelivery), "dd MMM yyyy") : "—"}</div>
                </div>
              </div>
              
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Order Items:</div>
              <div className="overflow-x-auto"><table className="emr-table" style={{ fontSize: "0.9rem" }}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Unit Cost</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {viewPo.lines.map(line => (
                    <tr key={line.id}>
                      <td>{line.drugItem.genericName} {line.drugItem.strength ? `(${line.drugItem.strength})` : ""}</td>
                      <td>{line.quantity}</td>
                      <td>₦{parseFloat(line.unitCost).toLocaleString()}</td>
                      <td>₦{parseFloat(line.totalCost).toLocaleString()}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700, background: "rgba(0,0,0,0.2)" }}>
                    <td colSpan={3} style={{ textAlign: "right" }}>Total Amount:</td>
                    <td>₦{parseFloat(viewPo.totalAmount).toLocaleString()}</td>
                  </tr>
                </tbody>
              </table></div>

            </div>
            <div className="modal-actions" style={{ justifyContent: "space-between" }}>
              <div>
                {viewPo.poStatus === "DRAFT" && (
                  <button className="btn btn-primary" onClick={() => updateStatusMutation.mutate({ id: viewPo.id, status: "SENT" })}>Mark as SENT</button>
                )}
                {viewPo.poStatus === "SENT" && (
                  <button className="btn btn-primary" style={{ background: "var(--green-600)", borderColor: "var(--green-600)" }} onClick={() => {
                    if(confirm("Marking as DELIVERED will automatically receive these items into Store Stock. Continue?")) {
                      updateStatusMutation.mutate({ id: viewPo.id, status: "DELIVERED" });
                    }
                  }}>📦 Receive Stock (Delivered)</button>
                )}
              </div>
              <button className="btn btn-secondary" onClick={() => setViewPo(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Create PO Modal */}
      {showCreate && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-up" style={{ maxWidth: 800 }}>
            <div className="modal-header">
              <h3>Create Purchase Order</h3>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>✕</button>
            </div>
            <div style={{ padding: "20px 0", display: "flex", flexDirection: "column", gap: 16 }}>
              
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <label>Supplier Name *</label>
                  <input type="text" className="emr-input" value={supplierName} onChange={e => setSupplierName(e.target.value)} placeholder="e.g. Emzor Pharmaceuticals" />
                </div>
                <div>
                  <label>Expected Delivery Date</label>
                  <input type="date" className="emr-input" value={expectedDelivery} onChange={e => setExpectedDelivery(e.target.value)} />
                </div>
              </div>
              
              <div>
                <label>Notes</label>
                <input type="text" className="emr-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Any special instructions..." />
              </div>

              <div style={{ borderTop: "1px solid var(--border-color)", margin: "16px 0" }}></div>
              
              <div style={{ fontWeight: 600 }}>Order Items</div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <div style={{ flex: 2 }}>
                  <label>Search Drug</label>
                  <input type="text" className="emr-input" value={drugSearch} onChange={e => setDrugSearch(e.target.value)} placeholder="Type to search..." />
                  {drugSearch && !selectedDrug && (
                    <div style={{ position: "absolute", background: "var(--bg-card)", border: "1px solid var(--border-color)", width: "300px", maxHeight: "200px", overflowY: "auto", zIndex: 10 }}>
                      {drugs.filter(d => matchesSearch(drugSearch, d.genericName)).map(d => (
                        <div key={d.id} style={{ padding: "8px 12px", cursor: "pointer", borderBottom: "1px solid var(--border-color)" }} onClick={() => { setSelectedDrug(d); setDrugSearch(d.genericName); }}>
                          {d.genericName} {d.strength ? `(${d.strength})` : ""}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ flex: 1 }}>
                  <label>Quantity ({selectedDrug?.baseUnit || "dispensing unit"}s)</label>
                  <input type="number" className="emr-input" value={lineQty} onChange={e => setLineQty(e.target.value)} placeholder="Qty" />
                </div>
                <div style={{ flex: 1 }}>
                  <label>Unit Cost (₦ per {selectedDrug?.baseUnit || "dispensing unit"})</label>
                  <input type="number" className="emr-input" value={lineUnitCost} onChange={e => setLineUnitCost(e.target.value)} placeholder="Cost" />
                </div>
                <button className="btn btn-secondary" onClick={handleAddLine} disabled={!selectedDrug || !lineQty || !lineUnitCost}>Add Item</button>
              </div>

              {lines.length > 0 && (
                <div className="overflow-x-auto"><table className="emr-table" style={{ marginTop: 16, fontSize: "0.9rem" }}>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Unit Cost</th>
                      <th>Total</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, idx) => {
                      const drug = drugs.find(d => d.id === line.drugItemId);
                      return (
                        <tr key={idx}>
                          <td>{drug?.genericName} {drug?.strength ? `(${drug.strength})` : ""}</td>
                          <td>{line.quantity}</td>
                          <td>₦{parseFloat(line.unitCost).toLocaleString()}</td>
                          <td>₦{(line.quantity * parseFloat(line.unitCost)).toLocaleString()}</td>
                          <td><button className="btn btn-danger btn-sm" onClick={() => handleRemoveLine(idx)}>Remove</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
              )}

            </div>
            <div className="modal-actions" style={{ justifyContent: "space-between" }}>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSubmit} disabled={createMutation.isPending || lines.length === 0 || !supplierName}>
                {createMutation.isPending ? "Creating..." : "Create Purchase Order"}
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
