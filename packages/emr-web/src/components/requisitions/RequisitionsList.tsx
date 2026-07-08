"use client";

import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";

interface Requisition {
  id: string;
  department: string;
  itemDescription: string;
  quantity: number;
  estimatedCost: number | null;
  reason: string | null;
  priority: "NORMAL" | "URGENT";
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedAt: string;
  deliveredAt: string | null;
  requestedBy: { firstName: string; lastName: string; role: string };
  reviewedBy?: { firstName: string; lastName: string } | null;
  reviewNotes?: string | null;
}

export default function RequisitionsList({ departmentTitle, department }: { departmentTitle: string; department: string }) {
  const { user } = useAuthStore();
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [delivering, setDelivering] = useState<string | null>(null);

  // Form state
  const [itemDescription, setItemDescription] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [estimatedCost, setEstimatedCost] = useState("");
  const [reason, setReason] = useState("");
  const [priority, setPriority] = useState<"NORMAL" | "URGENT">("NORMAL");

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
    try {
      await api.post("/requisitions", {
        department: department.toUpperCase(),
        itemDescription,
        quantity,
        estimatedCost: estimatedCost ? parseFloat(estimatedCost) : undefined,
        reason,
        priority,
      });
      setShowModal(false);
      setItemDescription("");
      setQuantity(1);
      setEstimatedCost("");
      setReason("");
      setPriority("NORMAL");
      fetchRequisitions();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to submit requisition");
    }
  };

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
    if (status === "APPROVED") return { bg: "rgba(16,185,129,0.12)", color: "var(--green-400)" };
    if (status === "REJECTED") return { bg: "rgba(239,68,68,0.12)", color: "var(--red-400)" };
    return { bg: "rgba(234,179,8,0.12)", color: "#ca8a04" };
  };

  return (
    <>
      <TopBar title="Purchase Requisitions" subtitle={`${departmentTitle} Department`} />
      <div className="page-content">
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 20 }}>
          <button className="btn btn-primary" onClick={() => setShowModal(true)}>
            + New Requisition
          </button>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Department Requisitions</div>
              <div className="section-subtitle">All requests from your department</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={fetchRequisitions}>↻ Refresh</button>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
          ) : requisitions.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No purchase requisitions found. Create one to get started.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Requested By</th>
                    <th>Item</th>
                    <th style={{ textAlign: "center" }}>Qty</th>
                    <th style={{ textAlign: "right" }}>Est. Cost</th>
                    <th style={{ textAlign: "center" }}>Priority</th>
                    <th style={{ textAlign: "center" }}>Status</th>
                    <th>Proprietor Notes</th>
                    <th style={{ textAlign: "center" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {requisitions.map((req) => {
                    const statusStyle = getStatusStyle(req.status);
                    const isUrgent = req.priority === "URGENT";
                    return (
                      <tr key={req.id} style={isUrgent && req.status === "PENDING" ? { background: "rgba(239,68,68,0.04)", borderLeft: "3px solid var(--red-400)" } : {}}>
                        <td style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
                          {new Date(req.requestedAt).toLocaleDateString()}
                        </td>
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
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 12, fontSize: "0.72rem", fontWeight: 700, background: "rgba(239,68,68,0.12)", color: "var(--red-400)" }}>
                              🚨 URGENT
                            </span>
                          ) : (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 12, fontSize: "0.72rem", fontWeight: 600, background: "rgba(148,163,184,0.1)", color: "var(--text-muted)" }}>
                              Normal
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span style={{ display: "inline-block", padding: "4px 10px", borderRadius: 12, fontSize: "0.75rem", fontWeight: 600, background: statusStyle.bg, color: statusStyle.color }}>
                            {req.deliveredAt ? "DELIVERED" : req.status}
                          </span>
                        </td>
                        <td style={{ fontSize: "0.83rem", color: "var(--text-muted)" }}>
                          {req.reviewNotes || "—"}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {req.status === "APPROVED" && !req.deliveredAt ? (
                            <button
                              className="btn btn-primary btn-sm"
                              style={{ fontSize: "0.75rem" }}
                              disabled={delivering === req.id}
                              onClick={() => handleDeliver(req.id)}
                            >
                              {delivering === req.id ? "..." : "✅ Mark Delivered"}
                            </button>
                          ) : req.deliveredAt ? (
                            <span style={{ fontSize: "0.78rem", color: "var(--green-400)", fontWeight: 600 }}>
                              {new Date(req.deliveredAt).toLocaleDateString()}
                            </span>
                          ) : (
                            <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>—</span>
                          )}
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
            <div className="modal-content" style={{ maxWidth: 520 }}>
              <h3 style={{ marginTop: 0, marginBottom: 20 }}>New Purchase Requisition</h3>
              <form onSubmit={handleSubmit}>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label">Item Description *</label>
                  <input
                    type="text"
                    className="form-control"
                    required
                    value={itemDescription}
                    onChange={e => setItemDescription(e.target.value)}
                    placeholder="e.g. 500ml Normal Saline, Paracetamol 500mg…"
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Quantity *</label>
                    <input
                      type="number"
                      className="form-control"
                      required
                      min={1}
                      value={quantity}
                      onChange={e => setQuantity(parseInt(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="form-label">Estimated Total Cost (Optional)</label>
                    <input
                      type="number"
                      className="form-control"
                      min={0}
                      step="0.01"
                      value={estimatedCost}
                      onChange={e => setEstimatedCost(e.target.value)}
                      placeholder="₦"
                    />
                  </div>
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label">Reason for Request</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    placeholder="Why is this needed?"
                  />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <label className="form-label">Priority</label>
                  <div style={{ display: "flex", gap: 12 }}>
                    {(["NORMAL", "URGENT"] as const).map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPriority(p)}
                        style={{
                          flex: 1,
                          padding: "10px 16px",
                          borderRadius: "var(--radius-md)",
                          border: priority === p
                            ? `2px solid ${p === "URGENT" ? "var(--red-400)" : "var(--teal-400)"}`
                            : "2px solid var(--border-color)",
                          background: priority === p
                            ? p === "URGENT" ? "rgba(239,68,68,0.08)" : "rgba(20,184,166,0.08)"
                            : "transparent",
                          color: priority === p
                            ? p === "URGENT" ? "var(--red-400)" : "var(--teal-400)"
                            : "var(--text-secondary)",
                          fontWeight: 600,
                          cursor: "pointer",
                          transition: "all 0.2s",
                        }}
                      >
                        {p === "URGENT" ? "🚨 Urgent" : "📋 Normal"}
                      </button>
                    ))}
                  </div>
                  {priority === "URGENT" && (
                    <div style={{ marginTop: 8, fontSize: "0.8rem", color: "var(--red-400)", background: "rgba(239,68,68,0.08)", padding: "8px 12px", borderRadius: "var(--radius-sm)" }}>
                      ⚠️ Urgent requisitions trigger an immediate notification to the Proprietor.
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary" style={priority === "URGENT" ? { background: "var(--red-400)" } : {}}>
                    {priority === "URGENT" ? "🚨 Submit Urgent Request" : "Submit Request"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
