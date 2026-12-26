"use client";

import React, { useEffect, useState } from "react";
import { CLOUD } from "@/lib/hospital";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { CommentsModal } from "@/components/CommentsModal";
import { useAuthStore } from "@/store/authStore";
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
  status: "PENDING" | "REVIEWED" | "APPROVED" | "REJECTED";
  requestedAt: string;
  deliveredAt: string | null;
  requestedBy: { firstName: string; lastName: string; role: string };
  reviewedBy?: { firstName: string; lastName: string } | null;
  reviewNotes?: string | null;
  adminBankName?: string | null;
  adminAccountNumber?: string | null;
  adminAccountName?: string | null;
  comments?: any[];
}

const DEPARTMENTS = ["ALL", "NURSING", "PHARMACY", "LABORATORY", "ADMIN"];
const STATUSES = ["ALL", "PENDING", "REVIEWED", "APPROVED", "REJECTED"];
const PRIORITIES = ["ALL", "URGENT", "NORMAL"];

export default function ProprietorRequisitionsPage() {
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedReq, setSelectedReq] = useState<Requisition | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const { user } = useAuthStore();

  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [filterDept, setFilterDept] = useState("ALL");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [filterPriority, setFilterPriority] = useState("ALL");

  const fetchRequisitions = () => {
    setLoading(true);
    const params: Record<string, string> = {};
    if (filterDept !== "ALL") params.department = filterDept;
    if (filterStatus !== "ALL") params.status = filterStatus;
    if (filterPriority !== "ALL") params.priority = filterPriority;

    api.get("/requisitions", { params }).then((res: any) => {
      setRequisitions(res.data);
      setLoading(false);
    }).catch((err: any) => {
      console.error(err);
      setLoading(false);
    });
  };

  useEffect(() => {
    fetchRequisitions();
  }, [filterDept, filterStatus, filterPriority]);

  const handleReview = async (status: "APPROVED" | "REJECTED") => {
    if (!selectedReq) return;
    setReviewing(true);
    try {
      await api.patch(`/requisitions/${selectedReq.id}/status`, { status, reviewNotes });
      setSelectedReq(null);
      setReviewNotes("");
      fetchRequisitions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to update requisition");
    } finally {
      setReviewing(false);
    }
  };

  const getStatusStyle = (status: string, deliveredAt: string | null) => {
    if (deliveredAt) return { bg: "rgba(16,185,129,0.15)", color: "var(--green-400)", label: "DELIVERED" };
    if (status === "APPROVED") return { bg: "rgba(16,185,129,0.12)", color: "var(--green-400)", label: "APPROVED" };
    if (status === "REJECTED") return { bg: "rgba(239,68,68,0.12)", color: "var(--red-400)", label: "REJECTED" };
    if (status === "REVIEWED") return { bg: "rgba(59,130,246,0.12)", color: "var(--blue-400)", label: "REVIEWED" };
    return { bg: "rgba(234,179,8,0.12)", color: "#ca8a04", label: "PENDING" };
  };

  // Free-text search applies client-side on top of the server-filtered (department/status/priority) list
  const displayedRequisitions = requisitions.filter(r => {
    return matchesSearch(searchTerm, r.itemDescription, r.department, r.requestedBy.firstName, r.requestedBy.lastName);
  });

  const pendingCount = displayedRequisitions.filter(r => r.status === "PENDING" || r.status === "REVIEWED").length;
  const urgentCount = displayedRequisitions.filter(r => r.priority === "URGENT" && (r.status === "PENDING" || r.status === "REVIEWED")).length;

  return (
    <>
      <TopBar title="Purchase Requisitions" subtitle="Review and approve department requests" />
      <div className="page-content layout-full-height">

        <div className="sticky-stats-container">
          {/* Summary cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 12 }}>
          <div className="glass" style={{ padding: 12, textAlign: "center" }}>
            <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--teal-400)" }}>{displayedRequisitions.length}</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>Total Shown</div>
          </div>
          <div className="glass" style={{ padding: 12, textAlign: "center" }}>
            <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#ca8a04" }}>{pendingCount}</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>Awaiting Action</div>
          </div>
          <div className="glass" style={{ padding: 12, textAlign: "center" }}>
            <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--red-400)" }}>{urgentCount}</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>Urgent Pending</div>
          </div>
          </div>

          {/* Filter bar */}
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", background: "rgba(255,255,255,0.02)", padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.05)" }}>
            <input
              type="text"
              className="form-control"
              style={{ padding: "6px 12px", fontSize: "0.85rem", width: 220 }}
              placeholder="Search item, dept, or requester..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Department:</label>
            <SearchableSelect className="form-control" style={{ padding: "6px 12px", fontSize: "0.85rem", width: "auto" }} value={filterDept} onChange={e => setFilterDept(e.target.value)}>
              {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
            </SearchableSelect>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Status:</label>
            <SearchableSelect className="form-control" style={{ padding: "6px 12px", fontSize: "0.85rem", width: "auto" }} value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
              {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            </SearchableSelect>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Priority:</label>
            <SearchableSelect className="form-control" style={{ padding: "6px 12px", fontSize: "0.85rem", width: "auto" }} value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
              {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
            </SearchableSelect>
          </div>
          <button className="btn btn-secondary btn-sm" style={{ marginLeft: "auto" }} onClick={fetchRequisitions}>↻ Refresh</button>
          </div>
        </div>

        {/* Table */}
        <div className="table-scroll-container animate-fade-up">
          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
          ) : displayedRequisitions.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No requisitions found for the selected filters.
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
                    <th style={{ textAlign: "center" }}>Delivered</th>
                    <th style={{ textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedRequisitions.map((req) => {
                    const statusStyle = getStatusStyle(req.status, req.deliveredAt);
                    const isUrgentPending = req.priority === "URGENT" && (req.status === "PENDING" || req.status === "REVIEWED");
                    return (
                      <tr
                        key={req.id}
                        style={isUrgentPending ? { background: "rgba(239,68,68,0.05)", borderLeft: "3px solid var(--red-400)" } : {}}
                      >
                        <td style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
                          {new Date(req.requestedAt).toLocaleDateString()}
                        </td>
                        <td style={{ fontWeight: 500 }}>{req.department}</td>
                        <td style={{ fontSize: "0.85rem" }}>
                          {req.requestedBy.firstName} {req.requestedBy.lastName}
                        </td>
                        <td>{req.itemDescription}</td>
                        <td style={{ textAlign: "center" }}>{req.quantity}</td>
                        <td style={{ textAlign: "right" }}>
                          {req.estimatedCost ? `₦${Number(req.estimatedCost).toLocaleString()}` : "—"}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {req.priority === "URGENT" ? (
                            <span style={{ display: "inline-block", padding: "3px 8px", borderRadius: 12, fontSize: "0.72rem", fontWeight: 700, background: "rgba(239,68,68,0.12)", color: "var(--red-400)" }}>
                              🚨 URGENT
                            </span>
                          ) : (
                            <span style={{ display: "inline-block", padding: "3px 8px", borderRadius: 12, fontSize: "0.72rem", fontWeight: 600, background: "rgba(148,163,184,0.1)", color: "var(--text-muted)" }}>
                              Normal
                            </span>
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
                        <td style={{ textAlign: "center", fontSize: "0.82rem" }}>
                          {req.deliveredAt ? (
                            <span style={{ color: "var(--green-400)", fontWeight: 600 }}>
                              ✅ {new Date(req.deliveredAt).toLocaleDateString()}
                            </span>
                          ) : "—"}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          {req.status === "PENDING" ? (
                            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Wait for Admin</span>
                          ) : req.status === "REVIEWED" ? (
                            user?.role === "PROPRIETOR" ? (
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => { setSelectedReq(req); setReviewNotes(""); }}
                              >
                                Action
                              </button>
                            ) : (
                              <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Wait for Proprietor</span>
                            )
                          ) : (
                            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Done</span>
                          )}
                          <button
                            className="btn btn-secondary btn-sm"
                            style={{ marginLeft: 8 }}
                            onClick={() => setActiveCommentId(req.id)}
                          >
                            💬
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
          )}
        </div>

        {/* Review Modal */}
        {selectedReq && (
          <div className="modal-overlay">
            <div className="modal-content" style={{ maxWidth: 520, padding: 28 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                <h3 style={{ margin: 0, flex: 1 }}>Review & Approve Requisition</h3>
                {selectedReq.priority === "URGENT" && (
                  <span style={{ padding: "4px 10px", borderRadius: 12, fontSize: "0.75rem", fontWeight: 700, background: "rgba(239,68,68,0.12)", color: "var(--red-400)" }}>
                    🚨 URGENT
                  </span>
                )}
              </div>

              <div style={{ marginBottom: 20, padding: 16, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
                <div style={{ marginBottom: 8 }}><strong>Item:</strong> {selectedReq.quantity}× {selectedReq.itemDescription}</div>
                <div style={{ marginBottom: 8 }}><strong>Department:</strong> {selectedReq.department}</div>
                <div style={{ marginBottom: 8 }}><strong>Requester:</strong> {selectedReq.requestedBy.firstName} {selectedReq.requestedBy.lastName}</div>
                <div style={{ marginBottom: 8 }}><strong>Est. Cost:</strong> {selectedReq.estimatedCost ? `₦${Number(selectedReq.estimatedCost).toLocaleString()}` : "Not specified"}</div>
                {selectedReq.reason && <div><strong>Reason:</strong> {selectedReq.reason}</div>}
              </div>

              {CLOUD && <p style={{color:"var(--text-muted)",fontSize:"0.85rem"}}>Approval creates a pending expense, not a payment. Record the completed external payment in Hospital Expenses.</p>}
              {selectedReq.adminBankName && (
                <div style={{ marginBottom: 20, padding: 16, background: "rgba(59,130,246,0.05)", border: "1px solid rgba(59,130,246,0.2)", borderRadius: "var(--radius-md)" }}>
                  <h4 style={{ margin: "0 0 12px 0", fontSize: "0.9rem", color: "var(--blue-400)" }}>Disbursement Details (from Admin)</h4>
                  <div style={{ marginBottom: 4, fontSize: "0.9rem" }}><strong>Bank Name:</strong> {selectedReq.adminBankName}</div>
                  <div style={{ marginBottom: 4, fontSize: "0.9rem" }}><strong>Account Number:</strong> {selectedReq.adminAccountNumber}</div>
                  <div style={{ marginBottom: 4, fontSize: "0.9rem" }}><strong>Account Name:</strong> {selectedReq.adminAccountName}</div>
                  {selectedReq.reviewNotes && <div style={{ marginTop: 8, fontSize: "0.85rem", color: "var(--text-muted)" }}><em>Admin Note: {selectedReq.reviewNotes}</em></div>}
                </div>
              )}

              <div style={{ marginBottom: 24 }}>
                <label className="form-label">Proprietor Notes (Optional)</label>
                <textarea
                  className="form-control"
                  rows={3}
                  value={reviewNotes}
                  onChange={e => setReviewNotes(e.target.value)}
                  placeholder={CLOUD ? "E.g. Approved — pay separately and record the external payment reference…" : "E.g. Approved — please disburse to the provided account…"}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setSelectedReq(null)} disabled={reviewing}>Cancel</button>
                <button type="button" className="btn btn-danger" onClick={() => handleReview("REJECTED")} disabled={reviewing}>Reject</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ background: "var(--green-500)" }}
                  onClick={() => handleReview("APPROVED")}
                  disabled={reviewing}
                >
                  {reviewing ? "Processing…" : CLOUD ? "Approve (not paid)" : "✅ Approve"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {activeCommentId && (
        <CommentsModal 
          isOpen={true} 
          onClose={() => setActiveCommentId(null)} 
          entityId={activeCommentId} 
          entityType="requisitions" 
        />
      )}
    </>
  );
}

