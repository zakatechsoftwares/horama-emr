"use client";

import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { CommentsModal } from "@/components/CommentsModal";
import toast from "react-hot-toast";

interface Requisition {
  id: string;
  department: string;
  itemDescription: string;
  quantity: number;
  estimatedCost: number | null;
  reason: string | null;
  priority: "NORMAL" | "URGENT";
  status: "PENDING" | "REVIEWED" | "APPROVED" | "REJECTED";
  requestedAt: string;
  deliveredAt: string | null;
  requestedBy: { firstName: string; lastName: string; role: string };
  reviewedBy?: { firstName: string; lastName: string } | null;
  reviewNotes?: string | null;
  comments?: any[];
}

export default function RequisitionsList({ departmentTitle, department }: { departmentTitle: string; department: string }) {
  const { user } = useAuthStore();
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [delivering, setDelivering] = useState<string | null>(null);
  
  // Tabs & Filters
  const [viewTab, setViewTab] = useState<"ACTIVE" | "ARCHIVE">("ACTIVE");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [filterDept, setFilterDept] = useState("ALL");

  const [items, setItems] = useState<{ id: string, itemDescription: string, quantity: number, estimatedCost: string }[]>([
    { id: "1", itemDescription: "", quantity: 1, estimatedCost: "" }
  ]);
  const [reason, setReason] = useState("");
  const [priority, setPriority] = useState<"NORMAL" | "URGENT">("NORMAL");

  // Admin Review Modal State
  const [reviewingReq, setReviewingReq] = useState<Requisition | null>(null);
  const [adminBankName, setAdminBankName] = useState("");
  const [adminAccountNumber, setAdminAccountNumber] = useState("");
  const [adminAccountName, setAdminAccountName] = useState("");
  const [adminReviewNotes, setAdminReviewNotes] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  const fetchRequisitions = () => {
    setLoading(true);
    api.get("/requisitions").then((res: any) => {
      setRequisitions(res.data);
      setLoading(false);
    }).catch((err: any) => {
      console.error(err);
      setLoading(false);
    });
  };

  useEffect(() => {
    fetchRequisitions();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter(i => i.itemDescription.trim() !== "");
    if (validItems.length === 0) {
      toast.error("Please add at least one item.");
      return;
    }

    try {
      await Promise.all(
        validItems.map(item => 
          api.post("/requisitions", {
            department: department.toUpperCase(),
            itemDescription: item.itemDescription,
            quantity: item.quantity,
            estimatedCost: item.estimatedCost ? parseFloat(item.estimatedCost) : undefined,
            reason,
            priority,
          })
        )
      );
      setShowModal(false);
      setItems([{ id: "1", itemDescription: "", quantity: 1, estimatedCost: "" }]);
      setReason("");
      setPriority("NORMAL");
      fetchRequisitions();
      toast.success("Requisitions submitted successfully");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to submit requisition");
    }
  };

  const handleAdminReview = async () => {
    if (!reviewingReq) return;
    if (!adminBankName || !adminAccountNumber || !adminAccountName) {
      toast.error("Please provide all supplier account details.");
      return;
    }
    setReviewing(true);
    try {
      await api.patch(`/requisitions/${reviewingReq.id}/review`, {
        adminBankName,
        adminAccountNumber,
        adminAccountName,
        reviewNotes: adminReviewNotes
      });
      toast.success("Requisition reviewed and forwarded to Proprietor");
      setReviewingReq(null);
      setAdminBankName("");
      setAdminAccountNumber("");
      setAdminAccountName("");
      setAdminReviewNotes("");
      fetchRequisitions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to review requisition");
    } finally {
      setReviewing(false);
    }
  };

  const addItem = () => setItems([...items, { id: Math.random().toString(), itemDescription: "", quantity: 1, estimatedCost: "" }]);
  const removeItem = (id: string) => { if (items.length > 1) setItems(items.filter(i => i.id !== id)); };
  const updateItem = (id: string, field: string, value: any) => setItems(items.map(i => i.id === id ? { ...i, [field]: value } : i));

  const handleDeliver = async (id: string) => {
    if (!confirm("Confirm that the items for this requisition have been received?")) return;
    setDelivering(id);
    try {
      await api.patch(`/requisitions/${id}/deliver`, {});
      fetchRequisitions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to mark as delivered");
    } finally {
      setDelivering(null);
    }
  };

  const getStatusStyle = (status: string, deliveredAt: string | null) => {
    if (deliveredAt) return { bg: "rgba(16,185,129,0.15)", color: "var(--green-400)", label: "DELIVERED" };
    if (status === "APPROVED") return { bg: "rgba(16,185,129,0.12)", color: "var(--green-400)", label: "APPROVED" };
    if (status === "REJECTED") return { bg: "rgba(239,68,68,0.12)", color: "var(--red-400)", label: "REJECTED" };
    if (status === "REVIEWED") return { bg: "rgba(59,130,246,0.12)", color: "var(--blue-400)", label: "REVIEWED" };
    return { bg: "rgba(234,179,8,0.12)", color: "#ca8a04", label: "PENDING" };
  };

  // Filter Logic
  const filteredList = requisitions.filter(req => {
    if (viewTab === "ACTIVE") {
      return !req.deliveredAt && req.status !== "REJECTED";
    }
    // Archive view
    let matches = true;
    if (searchTerm) {
      matches = req.itemDescription.toLowerCase().includes(searchTerm.toLowerCase()) || 
                req.department.toLowerCase().includes(searchTerm.toLowerCase());
    }
    if (filterStatus !== "ALL" && req.status !== filterStatus) matches = false;
    if (filterDept !== "ALL" && req.department !== filterDept) matches = false;
    return matches;
  });

  return (
    <>
      <TopBar title="Purchase Requisitions" subtitle={user?.role === "ACCOUNTANT" ? "Requisitions Archive" : `${departmentTitle} Department`} />
      <div className="page-content">
        {user?.role !== "ACCOUNTANT" && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 20 }}>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              + New Requisition
            </button>
          </div>
        )}

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
            <div style={{ display: "flex", gap: 12 }}>
              <button 
                className={`btn btn-sm ${viewTab === "ACTIVE" ? "btn-primary" : "btn-secondary"}`} 
                onClick={() => setViewTab("ACTIVE")}
                style={{ padding: "8px 16px" }}
              >
                Active
              </button>
              <button 
                className={`btn btn-sm ${viewTab === "ARCHIVE" ? "btn-primary" : "btn-secondary"}`} 
                onClick={() => setViewTab("ARCHIVE")}
                style={{ padding: "8px 16px" }}
              >
                Archive
              </button>
            </div>
            
            {viewTab === "ARCHIVE" && (
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <input 
                  type="text" 
                  className="form-control form-control-sm" 
                  placeholder="Search item or dept..." 
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  style={{ width: 200 }}
                />
                <select className="form-control form-control-sm" value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{ width: 130 }}>
                  <option value="ALL">All Status</option>
                  <option value="PENDING">Pending</option>
                  <option value="REVIEWED">Reviewed</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                </select>
                {(user?.role === "ADMIN" || user?.role === "PROPRIETOR" || user?.role === "ACCOUNTANT") && (
                  <select className="form-control form-control-sm" value={filterDept} onChange={e => setFilterDept(e.target.value)} style={{ width: 130 }}>
                    <option value="ALL">All Depts</option>
                    <option value="NURSING">Nursing</option>
                    <option value="PHARMACY">Pharmacy</option>
                    <option value="LABORATORY">Laboratory</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                )}
              </div>
            )}
            
            <button className="btn btn-secondary btn-sm" onClick={fetchRequisitions}>↻ Refresh</button>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
          ) : filteredList.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              {viewTab === "ACTIVE" ? "No active purchase requisitions." : "No archived requisitions found."}
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Department</th>
                    <th>Requester</th>
                    <th>Item</th>
                    <th style={{ textAlign: "center" }}>Qty</th>
                    <th style={{ textAlign: "right" }}>Est. Cost</th>
                    <th style={{ textAlign: "center" }}>Priority</th>
                    <th style={{ textAlign: "center" }}>Status</th>
                    <th>Notes</th>
                    <th style={{ textAlign: "center" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredList.map((req) => {
                    const statusStyle = getStatusStyle(req.status, req.deliveredAt);
                    const isUrgent = req.priority === "URGENT";
                    return (
                      <tr key={req.id} style={isUrgent && req.status === "PENDING" ? { background: "rgba(239,68,68,0.04)", borderLeft: "3px solid var(--red-400)" } : {}}>
                        <td style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
                          {new Date(req.requestedAt).toLocaleDateString()}
                        </td>
                        <td style={{ fontWeight: 500 }}>{req.department}</td>
                        <td style={{ fontSize: "0.85rem" }}>
                          {req.requestedBy.firstName} {req.requestedBy.lastName}
                        </td>
                        <td style={{ fontWeight: 500 }}>{req.itemDescription}</td>
                        <td style={{ textAlign: "center" }}>{req.quantity}</td>
                        <td style={{ textAlign: "right" }}>
                          {req.estimatedCost ? `₦${Number(req.estimatedCost).toLocaleString()}` : "—"}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {isUrgent ? (
                            <span style={{ display: "inline-flex", padding: "3px 8px", borderRadius: 12, fontSize: "0.72rem", fontWeight: 700, background: "rgba(239,68,68,0.12)", color: "var(--red-400)" }}>🚨 URGENT</span>
                          ) : (
                            <span style={{ display: "inline-flex", padding: "3px 8px", borderRadius: 12, fontSize: "0.72rem", fontWeight: 600, background: "rgba(148,163,184,0.1)", color: "var(--text-muted)" }}>Normal</span>
                          )}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span style={{ display: "inline-block", padding: "4px 10px", borderRadius: 12, fontSize: "0.75rem", fontWeight: 600, background: statusStyle.bg, color: statusStyle.color }}>
                            {statusStyle.label}
                          </span>
                        </td>
                        <td style={{ fontSize: "0.83rem", color: "var(--text-muted)", maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {req.reviewNotes || "—"}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <div style={{ display: "flex", justifyContent: "center", gap: 8 }}>
                            {req.status === "APPROVED" && !req.deliveredAt && user?.role !== "ACCOUNTANT" && user?.role !== "ADMIN" && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: "0.75rem", background: "var(--green-500)" }}
                                disabled={delivering === req.id}
                                onClick={() => handleDeliver(req.id)}
                              >
                                {delivering === req.id ? "..." : "✅ Received"}
                              </button>
                            )}
                            {user?.role === "ADMIN" && req.status === "PENDING" && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: "0.75rem" }}
                                onClick={() => setReviewingReq(req)}
                              >
                                Review
                              </button>
                            )}
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => setActiveCommentId(req.id)}
                            >
                              💬
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* New Requisition Modal */}
        {showModal && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: 600 }}>
              <h3 style={{ marginTop: 0, marginBottom: 20 }}>New Purchase Requisition</h3>
              <form onSubmit={handleSubmit}>
                <div style={{ maxHeight: "400px", overflowY: "auto", paddingRight: "8px" }}>
                  {items.map((item, index) => (
                    <div key={item.id} style={{ background: "var(--card-bg)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: "16px", marginBottom: "16px", position: "relative" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                        <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-muted)" }}>Item {index + 1}</span>
                        {items.length > 1 && <button type="button" onClick={() => removeItem(item.id)} style={{ background: "none", border: "none", color: "var(--red-400)", cursor: "pointer", fontSize: "0.85rem", fontWeight: 500 }}>✕ Remove</button>}
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        <label className="form-label">Item Description *</label>
                        <input type="text" className="form-control" required value={item.itemDescription} onChange={e => updateItem(item.id, "itemDescription", e.target.value)} placeholder="e.g. 500ml Normal Saline" />
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                        <div>
                          <label className="form-label">Quantity *</label>
                          <input type="number" className="form-control" required min={1} value={item.quantity} onChange={e => updateItem(item.id, "quantity", parseInt(e.target.value) || 1)} />
                        </div>
                        <div>
                          <label className="form-label">Estimated Cost (Total)</label>
                          <input type="number" className="form-control" min={0} step="0.01" value={item.estimatedCost} onChange={e => updateItem(item.id, "estimatedCost", e.target.value)} placeholder="₦" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ marginBottom: 20 }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={addItem} style={{ width: "100%", borderStyle: "dashed" }}>+ Add Another Item</button>
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label">Reason for Request</label>
                  <textarea className="form-control" rows={3} value={reason} onChange={e => setReason(e.target.value)} />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <label className="form-label">Priority</label>
                  <div style={{ display: "flex", gap: 12 }}>
                    {(["NORMAL", "URGENT"] as const).map(p => (
                      <button key={p} type="button" onClick={() => setPriority(p)} style={{ flex: 1, padding: "10px 16px", borderRadius: "var(--radius-md)", border: priority === p ? `2px solid ${p === "URGENT" ? "var(--red-400)" : "var(--teal-400)"}` : "2px solid var(--border-color)", background: priority === p ? p === "URGENT" ? "rgba(239,68,68,0.08)" : "rgba(20,184,166,0.08)" : "transparent", color: priority === p ? p === "URGENT" ? "var(--red-400)" : "var(--teal-400)" : "var(--text-secondary)", fontWeight: 600, cursor: "pointer", transition: "all 0.2s" }}>
                        {p === "URGENT" ? "🚨 Urgent" : "📋 Normal"}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary" style={priority === "URGENT" ? { background: "var(--red-400)" } : {}}>Submit Request</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Admin Review Modal */}
        {reviewingReq && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: 500 }}>
              <h3 style={{ marginTop: 0, marginBottom: 20 }}>Review & Forward Requisition</h3>
              <div style={{ marginBottom: 20, padding: 16, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
                <div style={{ marginBottom: 8 }}><strong>Item:</strong> {reviewingReq.quantity}× {reviewingReq.itemDescription}</div>
                <div style={{ marginBottom: 8 }}><strong>Department:</strong> {reviewingReq.department}</div>
                <div style={{ marginBottom: 8 }}><strong>Requester:</strong> {reviewingReq.requestedBy.firstName} {reviewingReq.requestedBy.lastName}</div>
                <div style={{ marginBottom: 8 }}><strong>Est. Cost:</strong> {reviewingReq.estimatedCost ? `₦${Number(reviewingReq.estimatedCost).toLocaleString()}` : "Not specified"}</div>
              </div>
              
              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Dedicated Bank Name *</label>
                <input type="text" className="form-control" required value={adminBankName} onChange={e => setAdminBankName(e.target.value)} placeholder="e.g. Zenith Bank" />
              </div>
              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Dedicated Account Number *</label>
                <input type="text" className="form-control" required value={adminAccountNumber} onChange={e => setAdminAccountNumber(e.target.value)} placeholder="e.g. 1012345678" />
              </div>
              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Dedicated Account Name *</label>
                <input type="text" className="form-control" required value={adminAccountName} onChange={e => setAdminAccountName(e.target.value)} placeholder="e.g. Admin Disbursements" />
              </div>
              <div style={{ marginBottom: 24 }}>
                <label className="form-label">Review Notes (Optional)</label>
                <textarea className="form-control" rows={3} value={adminReviewNotes} onChange={e => setAdminReviewNotes(e.target.value)} placeholder="Any notes for the Proprietor..." />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setReviewingReq(null)} disabled={reviewing}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={handleAdminReview} disabled={reviewing}>
                  {reviewing ? "Processing..." : "Review & Forward"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {activeCommentId && (
        <CommentsModal isOpen={true} onClose={() => setActiveCommentId(null)} entityId={activeCommentId} entityType="requisitions" />
      )}
    </>
  );
}
