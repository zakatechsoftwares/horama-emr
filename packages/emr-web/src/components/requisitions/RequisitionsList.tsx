"use client";

import { CLOUD } from "@/lib/hospital";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { CommentsModal } from "@/components/CommentsModal";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { matchesSearch } from "@/lib/search";

interface Requisition {
  id: string;
  department: string;
  itemDescription: string;
  quantity: number;
  estimatedCost: number | null;
  reason: string | null;
  priority: "NORMAL" | "URGENT";
  status: "PENDING" | "REVIEWED" | "APPROVED" | "REJECTED" | "DELIVERY_ACKNOWLEDGED" | "RECEIPTS_VERIFIED" | "RECEIPTS_REJECTED";
  requestedAt: string;
  deliveredAt: string | null;
  requestedBy: { firstName: string; lastName: string; role: string };
  reviewedBy?: { firstName: string; lastName: string } | null;
  reviewNotes?: string | null;
  comments?: any[];
  dedicatedAccount?: { bankName: string; accountName: string; accountNumber: string; } | null;
  receiptFileUrl?: string | null;
}

export default function RequisitionsList({ departmentTitle, department }: { departmentTitle: string; department: string }) {
  const { user } = useAuthStore();
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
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
  const [adminDedicatedAccountId, setAdminDedicatedAccountId] = useState("");
  const [adminReviewNotes, setAdminReviewNotes] = useState("");
  const [reviewing, setReviewing] = useState(false);

  // Upload Modal State
  const [uploadReq, setUploadReq] = useState<Requisition | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Verify Modal State
  const [verifyReq, setVerifyReq] = useState<Requisition | null>(null);
  const [verifyNote, setVerifyNote] = useState("");
  const [verifying, setVerifying] = useState(false);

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

  const fetchAccounts = () => {
    api.get("/dedicated-accounts").then(res => setAccounts(res.data.filter((a: any) => a.isActive))).catch(console.error);
  };

  useEffect(() => {
    fetchRequisitions();
    fetchAccounts(); // Admin/Proprietor usually need this, but good to have it cached
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter(i => i.itemDescription.trim() !== "");
    if (validItems.length === 0) {
      toast.error("Please add at least one item.");
      return;
    }
    if (validItems.some(i => !i.estimatedCost || Number(i.estimatedCost) <= 0)) {
      toast.error("Please enter an estimated cost for every item.");
      return;
    }

    try {
      await Promise.all(
        validItems.map(item =>
          api.post("/requisitions", {
            department: department.toUpperCase(),
            itemDescription: item.itemDescription,
            quantity: item.quantity,
            estimatedCost: Number(item.estimatedCost),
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
    if (!adminDedicatedAccountId) {
      toast.error("Please select a dedicated account.");
      return;
    }
    setReviewing(true);
    try {
      await api.patch(`/requisitions/${reviewingReq.id}/review`, {
        dedicatedAccountId: adminDedicatedAccountId,
        reviewNotes: adminReviewNotes,
      });
      toast.success("Requisition reviewed and forwarded to Proprietor");
      setReviewingReq(null);
      setAdminDedicatedAccountId("");
      setAdminReviewNotes("");
      fetchRequisitions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to review requisition");
    } finally {
      setReviewing(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadReq || !uploadFile) return;

    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64Data = reader.result as string;
        try {
          await api.post(`/requisitions/${uploadReq.id}/upload-receipt`, {
            base64Data,
            mimeType: uploadFile.type,
            filename: uploadFile.name
          });
          toast.success("Receipt uploaded successfully");
          setUploadReq(null);
          setUploadFile(null);
          fetchRequisitions();
        } catch (err: any) {
          toast.error(err.response?.data?.error || "Failed to upload receipt");
        } finally {
          setUploading(false);
        }
      };
      reader.readAsDataURL(uploadFile);
    } catch (error) {
      toast.error("Failed to read file");
      setUploading(false);
    }
  };

  const handleVerify = async (verified: boolean) => {
    if (!verifyReq) return;
    if (!verified && !verifyNote) {
      toast.error("Please provide a reason for rejecting the receipt.");
      return;
    }

    setVerifying(true);
    try {
      await api.patch(`/requisitions/${verifyReq.id}/verify-receipt`, {
        verified,
        note: verifyNote
      });
      toast.success(verified ? "Receipt verified" : "Receipt rejected");
      setVerifyReq(null);
      setVerifyNote("");
      fetchRequisitions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to verify receipt");
    } finally {
      setVerifying(false);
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

  const getStatusStyle = (status: string) => {
    if (status === "RECEIPTS_VERIFIED") return { bg: "rgba(16,185,129,0.2)", color: "var(--green-500)", label: "VERIFIED" };
    if (status === "DELIVERY_ACKNOWLEDGED") return { bg: "rgba(16,185,129,0.15)", color: "var(--green-400)", label: "DELIVERED" };
    if (status === "APPROVED") return { bg: "rgba(59,130,246,0.15)", color: "var(--blue-500)", label: "APPROVED" };
    if (status === "RECEIPTS_REJECTED") return { bg: "rgba(239,68,68,0.2)", color: "var(--red-500)", label: "RECEIPT REJECTED" };
    if (status === "REJECTED") return { bg: "rgba(239,68,68,0.12)", color: "var(--red-400)", label: "REJECTED" };
    if (status === "REVIEWED") return { bg: "rgba(59,130,246,0.12)", color: "var(--blue-400)", label: "REVIEWED" };
    return { bg: "rgba(234,179,8,0.12)", color: "#ca8a04", label: "PENDING" };
  };

  // Filter Logic — search/status/department filters apply on both tabs; the Active tab
  // additionally excludes fully-resolved requisitions (rejected or receipt-verified).
  const filteredList = requisitions.filter(req => {
    if (viewTab === "ACTIVE" && (req.status === "REJECTED" || req.status === "RECEIPTS_VERIFIED" || (CLOUD && req.status === "DELIVERY_ACKNOWLEDGED"))) {
      return false;
    }
    if (searchTerm) {
      if (!matchesSearch(searchTerm, req.itemDescription, req.department, req.requestedBy.firstName, req.requestedBy.lastName)) return false;
    }
    if (filterStatus !== "ALL" && req.status !== filterStatus) return false;
    if (filterDept !== "ALL" && req.department !== filterDept) return false;
    return true;
  });

  return (
    <>
      <TopBar title="Purchase Requisitions" subtitle={user?.role === "ACCOUNTANT" ? "Requisitions Archive" : `${departmentTitle} Department`} />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        {user?.role !== "ACCOUNTANT" && (user?.isHeadOfCadre || user?.role === "ADMIN" || user?.role === "PROPRIETOR") && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}>
              + New Requisition
            </button>
          </div>
        )}

        <div className="glass animate-fade-up" style={{ padding: "16px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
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
            
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Search item, dept, or requester..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                style={{ width: 220 }}
              />
              <SearchableSelect className="form-control form-control-sm" value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{ width: 130 }}>
                <option value="ALL">All Status</option>
                <option value="PENDING">Pending</option>
                <option value="REVIEWED">Reviewed</option>
                <option value="APPROVED">Approved</option>
                <option value="DELIVERY_ACKNOWLEDGED">Delivered</option>
                {!CLOUD && <option value="RECEIPTS_VERIFIED">Receipt Verified</option>}
                {!CLOUD && <option value="RECEIPTS_REJECTED">Receipt Rejected</option>}
                <option value="REJECTED">Rejected</option>
              </SearchableSelect>
              {(user?.role === "ADMIN" || user?.role === "PROPRIETOR" || user?.role === "ACCOUNTANT") && (
                <SearchableSelect className="form-control form-control-sm" value={filterDept} onChange={e => setFilterDept(e.target.value)} style={{ width: 130 }}>
                  <option value="ALL">All Depts</option>
                  <option value="NURSING">Nursing</option>
                  <option value="PHARMACY">Pharmacy</option>
                  <option value="LABORATORY">Laboratory</option>
                  <option value="ADMIN">Admin</option>
                </SearchableSelect>
              )}
            </div>
            
            <button className="btn btn-secondary btn-sm" onClick={fetchRequisitions}>↻ Refresh</button>
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
          ) : filteredList.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              {viewTab === "ACTIVE" ? "No active purchase requisitions." : "No archived requisitions found."}
            </div>
          ) : (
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
                    const statusStyle = getStatusStyle(req.status);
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
                            
                            {/* Requester Delivery Action — Admin may only confirm their own
                                ADMIN-department requisitions; other departments confirm their own. */}
                            {req.status === "APPROVED" && user?.role !== "ACCOUNTANT" && user?.role !== "PROPRIETOR" && (user?.role !== "ADMIN" || req.department === "ADMIN") && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: "0.75rem", background: "var(--green-500)" }}
                                disabled={delivering === req.id}
                                onClick={() => handleDeliver(req.id)}
                              >
                                {delivering === req.id ? "..." : "✅ Received"}
                              </button>
                            )}

                            {/* Admin Review Action */}
                            {user?.role === "ADMIN" && req.status === "PENDING" && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: "0.75rem" }}
                                onClick={() => setReviewingReq(req)}
                              >
                                Review
                              </button>
                            )}

                            {/* Admin Upload Receipt Action */}
                            {!CLOUD && user?.role === "ADMIN" && (req.status === "DELIVERY_ACKNOWLEDGED" || req.status === "RECEIPTS_REJECTED") && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: "0.75rem", background: "var(--purple-500)" }}
                                onClick={() => setUploadReq(req)}
                              >
                                Upload Receipt
                              </button>
                            )}

                            {/* Accountant Verify Action */}
                            {!CLOUD && user?.role === "ACCOUNTANT" && req.status === "DELIVERY_ACKNOWLEDGED" && req.receiptFileUrl && (
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: "0.75rem", background: "var(--teal-500)" }}
                                onClick={() => setVerifyReq(req)}
                              >
                                Verify Receipt
                              </button>
                            )}

                            {/* View Receipt Action (for everyone, if receipt exists) */}
                            {!CLOUD && req.receiptFileUrl && (
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => window.open(req.receiptFileUrl as string, "_blank")}
                                title="View Receipt"
                              >
                                📄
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
          )}
        </div>
      </div>

        {/* New Requisition Modal */}
        {showModal && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: 600, padding: 28 }}>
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
                      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                        <div>
                          <label className="form-label">Quantity *</label>
                          <input type="number" className="form-control" required min={1} value={item.quantity} onChange={e => updateItem(item.id, "quantity", parseInt(e.target.value) || 1)} />
                        </div>
                        <div>
                          <label className="form-label">Estimated Cost (₦) *</label>
                          <input type="number" className="form-control" required min={0.01} step="0.01" value={item.estimatedCost} onChange={e => updateItem(item.id, "estimatedCost", e.target.value)} placeholder="Enter estimated cost" />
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
            <div className="modal-content" style={{ maxWidth: 500, padding: 28 }}>
              <h3 style={{ marginTop: 0, marginBottom: 20 }}>Review & Forward Requisition</h3>
              <div style={{ marginBottom: 20, padding: 16, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
                <div style={{ marginBottom: 8 }}><strong>Item:</strong> {reviewingReq.quantity}× {reviewingReq.itemDescription}</div>
                <div style={{ marginBottom: 8 }}><strong>Department:</strong> {reviewingReq.department}</div>
                <div style={{ marginBottom: 8 }}><strong>Requester:</strong> {reviewingReq.requestedBy.firstName} {reviewingReq.requestedBy.lastName}</div>
                <div><strong>Est. Cost:</strong> {reviewingReq.estimatedCost ? `₦${Number(reviewingReq.estimatedCost).toLocaleString()}` : "Not specified"}</div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Dedicated Bank Account *</label>
                <SearchableSelect
                  className="form-control"
                  required
                  value={adminDedicatedAccountId}
                  onChange={e => setAdminDedicatedAccountId(e.target.value)}
                >
                  <option value="">Select Account...</option>
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.bankName} - {acc.accountName} ({acc.accountNumber})
                    </option>
                  ))}
                </SearchableSelect>
                {accounts.length === 0 && <div style={{ fontSize: "0.8rem", color: "var(--red-400)", marginTop: 4 }}>No active dedicated accounts found. Please add them in Settings.</div>}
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

        {/* Upload Receipt Modal */}
        {!CLOUD && uploadReq && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: 500, padding: 28 }}>
              <h3 style={{ marginTop: 0, marginBottom: 20 }}>Upload Receipt</h3>
              <p style={{ color: "var(--text-muted)", marginBottom: 20 }}>
                Upload the receipt for the procured item ({uploadReq.quantity}x {uploadReq.itemDescription}).
              </p>
              
              <form onSubmit={handleUploadSubmit}>
                <div style={{ marginBottom: 20 }}>
                  <label className="form-label">Receipt Image / File *</label>
                  <input 
                    type="file" 
                    className="form-control" 
                    accept="image/*,application/pdf"
                    required
                    onChange={e => setUploadFile(e.target.files?.[0] || null)} 
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => { setUploadReq(null); setUploadFile(null); }} disabled={uploading}>Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={uploading || !uploadFile}>
                    {uploading ? "Uploading..." : "Upload Receipt"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Verify Receipt Modal */}
        {!CLOUD && verifyReq && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: 800, padding: 28 }}>
              <h3 style={{ marginTop: 0, marginBottom: 20 }}>Verify Receipt</h3>
              <p style={{ color: "var(--text-muted)", marginBottom: 20 }}>
                Please verify the receipt uploaded by the Admin for <strong>{verifyReq.quantity}x {verifyReq.itemDescription}</strong>.
              </p>
              
              <div style={{ marginBottom: 24, height: 400, background: "rgba(0,0,0,0.03)", borderRadius: "var(--radius-md)", overflow: "hidden", display: "flex", justifyContent: "center", alignItems: "center" }}>
                {verifyReq.receiptFileUrl ? (
                  <iframe 
                    src={verifyReq.receiptFileUrl} 
                    style={{ width: "100%", height: "100%", border: "none" }}
                    title="Receipt"
                  />
                ) : (
                  <div style={{ color: "var(--text-muted)" }}>No file uploaded</div>
                )}
              </div>

              <div style={{ marginBottom: 20 }}>
                <label className="form-label">Rejection Note (Only if rejecting)</label>
                <textarea 
                  className="form-control" 
                  rows={2} 
                  placeholder="Why is this receipt being rejected?"
                  value={verifyNote}
                  onChange={e => setVerifyNote(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setVerifyReq(null); setVerifyNote(""); }} disabled={verifying}>Cancel</button>
                <button type="button" className="btn btn-secondary" style={{ color: "var(--red-500)", borderColor: "var(--red-500)" }} onClick={() => handleVerify(false)} disabled={verifying}>
                  Reject Receipt
                </button>
                <button type="button" className="btn btn-primary" onClick={() => handleVerify(true)} disabled={verifying}>
                  {verifying ? "Verifying..." : "Confirm & Verify"}
                </button>
              </div>
            </div>
          </div>
        )}

      {activeCommentId && (
        <CommentsModal isOpen={true} onClose={() => setActiveCommentId(null)} entityId={activeCommentId} entityType="requisitions" />
      )}
    </>
  );
}
