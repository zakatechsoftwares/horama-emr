"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

interface ApprovalRequest {
  id: string;
  amount?: number;
  amountNow?: number;
  reason: string;
  createdAt: string;
  requestedBy: { firstName: string; lastName: string };
  invoice: { invoiceNo: string; totalAmount: number; balanceDue?: number; patient: { firstName: string; lastName: string; hospitalNumber: string } };
}

interface FamilyApproval {
  id: string;
  firstName: string;
  lastName: string;
  hospitalNumber: string;
  createdAt: string;
  familyProfile: { familyName: string };
  registeredBy: { firstName: string; lastName: string };
}

export default function ProprietorApprovalsPage() {
  const qc = useQueryClient();
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [overrideAmounts, setOverrideAmounts] = useState<Record<string, string>>({});

  const { data: approvals } = useQuery({
    queryKey: ["pending-approvals"],
    queryFn: () => api.get("/billing/pending-approvals").then((r) => r.data),
  });

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const approve = async (type: "discount" | "part-payment" | "exemption" | "wardClearance" | "family", id: string) => {
    if (type === "family") {
      await api.post(`/patients/${id}/approve-family`, { status: "APPROVED" });
      qc.invalidateQueries({ queryKey: ["pending-approvals"] });
      return;
    }
    const pathMap: Record<string, string> = {
      discount: `/billing/discount-requests/${id}/approve`,
      "part-payment": `/billing/part-payment-requests/${id}/approve`,
      exemption: `/billing/exemption-requests/${id}/approve`,
      wardClearance: `/billing/ward-clearance-requests/${id}/approve`,
    };
    const payload: any = { reviewNotes: reviewNotes[id] || "" };
    if (type === "part-payment" && overrideAmounts[id] !== undefined) {
      payload.approvedAmountNow = Number(overrideAmounts[id]);
    } else if (type === "discount" && overrideAmounts[id] !== undefined) {
      payload.amount = Number(overrideAmounts[id]);
    }
    await api.patch(pathMap[type], payload);
    qc.invalidateQueries({ queryKey: ["pending-approvals"] });
  };

  const reject = async (type: "discount" | "part-payment" | "exemption" | "wardClearance" | "family", id: string) => {
    if (type === "family") {
      await api.post(`/patients/${id}/approve-family`, { status: "REJECTED" });
      qc.invalidateQueries({ queryKey: ["pending-approvals"] });
      return;
    }
    const pathMap: Record<string, string> = {
      discount: `/billing/discount-requests/${id}/reject`,
      "part-payment": `/billing/part-payment-requests/${id}/reject`,
      exemption: `/billing/exemption-requests/${id}/reject`,
      wardClearance: `/billing/ward-clearance-requests/${id}/reject`,
    };
    await api.patch(pathMap[type], { reviewNotes: reviewNotes[id] || "" });
    qc.invalidateQueries({ queryKey: ["pending-approvals"] });
  };

  const discounts: ApprovalRequest[] = approvals?.discounts || [];
  const partPayments: ApprovalRequest[] = approvals?.partPayments || [];
  const exemptions: ApprovalRequest[] = approvals?.exemptions || [];
  const wardClearances: ApprovalRequest[] = approvals?.wardClearances || [];
  const familyApprovals: FamilyApproval[] = approvals?.familyApprovals || [];
  const totalPending = discounts.length + partPayments.length + exemptions.length + wardClearances.length + familyApprovals.length;

  return (
    <>
      <TopBar title="Pending Approvals" subtitle={`${totalPending} request${totalPending !== 1 ? "s" : ""} awaiting decision`} />
      <div className="page-content" style={{ maxWidth: 900 }}>
        {totalPending === 0 && (
          <div className="glass animate-fade-up" style={{ padding: 48, textAlign: "center" }}>
            <div style={{ fontSize: "3rem", marginBottom: 16 }}>✅</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 700, marginBottom: 8 }}>All clear!</div>
            <div style={{ color: "var(--text-muted)" }}>No pending approvals at this time.</div>
          </div>
        )}

        {exemptions.length > 0 && (
          <>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12 }}>
              🎟️ Exemption Requests ({exemptions.length})
            </div>
            {exemptions.map((e) => (
              <RequestCard 
                key={e.id} req={e} type="exemption" 
                overrideAmount={overrideAmounts[e.id]}
                onOverrideAmountChange={(v) => setOverrideAmounts(prev => ({ ...prev, [e.id]: v }))}
                reviewNote={reviewNotes[e.id]}
                onReviewNoteChange={(v) => setReviewNotes(prev => ({ ...prev, [e.id]: v }))}
                onApprove={() => approve("exemption", e.id)}
                onReject={() => reject("exemption", e.id)}
                fmt={fmt}
              />
            ))}
          </>
        )}

        {discounts.length > 0 && (
          <>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--amber-400)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12, marginTop: exemptions.length > 0 ? 24 : 0 }}>
              🏷️ Discount Requests ({discounts.length})
            </div>
            {discounts.map((d) => (
              <RequestCard 
                key={d.id} req={d} type="discount" 
                overrideAmount={overrideAmounts[d.id]}
                onOverrideAmountChange={(v) => setOverrideAmounts(prev => ({ ...prev, [d.id]: v }))}
                reviewNote={reviewNotes[d.id]}
                onReviewNoteChange={(v) => setReviewNotes(prev => ({ ...prev, [d.id]: v }))}
                onApprove={() => approve("discount", d.id)}
                onReject={() => reject("discount", d.id)}
                fmt={fmt}
              />
            ))}
          </>
        )}

        {partPayments.length > 0 && (
          <>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12, marginTop: 24 }}>
              💳 Part-Payment Requests ({partPayments.length})
            </div>
            {partPayments.map((p) => (
              <RequestCard 
                key={p.id} req={p} type="part-payment" 
                overrideAmount={overrideAmounts[p.id]}
                onOverrideAmountChange={(v) => setOverrideAmounts(prev => ({ ...prev, [p.id]: v }))}
                reviewNote={reviewNotes[p.id]}
                onReviewNoteChange={(v) => setReviewNotes(prev => ({ ...prev, [p.id]: v }))}
                onApprove={() => approve("part-payment", p.id)}
                onReject={() => reject("part-payment", p.id)}
                fmt={fmt}
              />
            ))}
          </>
        )}

        {wardClearances.length > 0 && (
          <>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--red-400)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12, marginTop: 24 }}>
              🏥 Ward Clearance Requests ({wardClearances.length})
            </div>
            {wardClearances.map((w) => (
              <RequestCard 
                key={w.id} req={w} type="wardClearance" 
                overrideAmount={overrideAmounts[w.id]}
                onOverrideAmountChange={(v) => setOverrideAmounts(prev => ({ ...prev, [w.id]: v }))}
                reviewNote={reviewNotes[w.id]}
                onReviewNoteChange={(v) => setReviewNotes(prev => ({ ...prev, [w.id]: v }))}
                onApprove={() => approve("wardClearance", w.id)}
                onReject={() => reject("wardClearance", w.id)}
                fmt={fmt}
              />
            ))}
          </>
        )}

        {familyApprovals.length > 0 && (
          <>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12, marginTop: 24 }}>
              👨‍👩‍👧‍👦 Family Account Registrations ({familyApprovals.length})
            </div>
            {familyApprovals.map((f) => (
              <div key={f.id} className="glass animate-fade-up" style={{ padding: 24, marginBottom: 12, borderLeft: "4px solid var(--teal-400)" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 }}>
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                      <span className="badge badge-teal">👨‍👩‍👧‍👦 Family Account Reg</span>
                      <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        Registered by {f.registeredBy?.firstName || ''} {f.registeredBy?.lastName || ''} • {new Date(f.createdAt).toLocaleDateString("en-GB")}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{f.firstName} {f.lastName}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{f.hospitalNumber} • Family: <strong>{f.familyProfile?.familyName}</strong></div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12 }}>
                  <button className="btn btn-primary" onClick={() => approve("family", f.id)}>✅ Approve Registration</button>
                  <button className="btn btn-secondary" style={{ color: "var(--red-400)" }} onClick={() => reject("family", f.id)}>❌ Reject</button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

const RequestCard = ({
  req,
  type,
  overrideAmount,
  onOverrideAmountChange,
  reviewNote,
  onReviewNoteChange,
  onApprove,
  onReject,
  fmt
}: {
  req: ApprovalRequest;
  type: "discount" | "part-payment" | "exemption" | "wardClearance";
  overrideAmount?: string;
  onOverrideAmountChange: (v: string) => void;
  reviewNote?: string;
  onReviewNoteChange: (v: string) => void;
  onApprove: () => void;
  onReject: () => void;
  fmt: (n: number) => string;
}) => {
  const badgeMap: Record<string, { label: string; color: string }> = {
    discount: { label: "🏷️ Discount Request", color: "badge-amber" },
    "part-payment": { label: "💳 Part-Payment Request", color: "badge-teal" },
    exemption: { label: "🎟️ Exemption Request", color: "badge-slate" },
    wardClearance: { label: "🏥 Ward Clearance Request", color: "badge-red" },
  };
  const { label, color } = badgeMap[type];

  return (
    <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 }}>
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
            <span className={`badge ${color}`}>{label}</span>
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
              Requested by {req.requestedBy ? req.requestedBy.firstName + ' ' + req.requestedBy.lastName : '—'} • {new Date(req.createdAt).toLocaleDateString("en-GB")}
            </span>
          </div>
          <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{req.invoice?.patient ? req.invoice.patient.firstName + ' ' + req.invoice.patient.lastName : ''}</div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{req.invoice?.patient?.hospitalNumber} • Invoice: {req.invoice?.invoiceNo}</div>
        </div>
        <div style={{ display: "flex", gap: 24, textAlign: "right" }}>
          <div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Invoice Total</div>
            <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{fmt(req.invoice?.totalAmount)}</div>
          </div>
          <div>
            <div style={{ fontSize: "0.75rem", color: "var(--red-300)" }}>Balance Due</div>
            <div style={{ fontWeight: 700, fontSize: "1.1rem", color: "var(--red-400)" }}>{fmt(req.invoice?.balanceDue || 0)}</div>
          </div>
        </div>
      </div>

      <div style={{ padding: "12px 16px", borderRadius: "var(--radius-md)", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)", marginBottom: 16 }}>
        {type !== "exemption" && (
          <>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 4 }}>
              {type === "discount" ? "Discount Amount" : "Amount to Pay Now"}
            </div>
            {type === "part-payment" ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontWeight: 800, fontSize: "1.5rem", color: "var(--teal-400)" }}>₦</span>
                <input
                  type="number"
                  className="form-control"
                  style={{ fontSize: "1.25rem", fontWeight: 700, width: 150, color: "var(--teal-400)", padding: "4px 12px", background: "rgba(0,0,0,0.2)" }}
                  value={overrideAmount !== undefined ? overrideAmount : req.amountNow}
                  onChange={(e) => onOverrideAmountChange(e.target.value)}
                />
                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>(editable)</span>
              </div>
            ) : type === "discount" ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontWeight: 800, fontSize: "1.5rem", color: "var(--amber-400)" }}>₦</span>
                <input
                  type="number"
                  className="form-control"
                  style={{ fontSize: "1.25rem", fontWeight: 700, width: 150, color: "var(--amber-400)", padding: "4px 12px", background: "rgba(0,0,0,0.2)" }}
                  value={overrideAmount !== undefined ? overrideAmount : req.amount}
                  onChange={(e) => onOverrideAmountChange(e.target.value)}
                />
                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>(editable)</span>
              </div>
            ) : (
              <div style={{ fontWeight: 800, fontSize: "1.5rem", color: "var(--amber-400)" }}>
                {fmt(req.amount!)}
              </div>
            )}
          </>
        )}
        {type === "exemption" && (
          <div style={{ fontWeight: 600, color: "var(--text-muted)", fontSize: "0.9rem" }}>
            🎟️ This patient is requesting a <strong>full invoice waiver</strong>
          </div>
        )}
        {type === "wardClearance" && (
          <div style={{ fontWeight: 600, color: "var(--red-300)", fontSize: "0.9rem" }}>
            🏥 This patient is requesting an <strong>inpatient ward clearance</strong> without immediate payment.
          </div>
        )}
        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 6 }}>Reason: {req.reason}</div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <label className="form-label">Review Notes (Optional)</label>
        <input className="form-control" value={reviewNote || ""} onChange={(e) => onReviewNoteChange(e.target.value)} placeholder="Add approval / rejection notes..." />
      </div>

      <div style={{ display: "flex", gap: 10 }}>
        <button className="btn btn-primary" onClick={onApprove} style={{ background: "rgba(34,197,94,0.2)", color: "var(--green-400)", border: "1px solid rgba(34,197,94,0.3)" }}>
          ✅ Approve
        </button>
        <button className="btn btn-danger" onClick={onReject}>
          ✕ Reject
        </button>
      </div>
    </div>
  );
}


