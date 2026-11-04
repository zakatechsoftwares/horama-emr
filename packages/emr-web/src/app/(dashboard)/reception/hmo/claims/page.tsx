"use client";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/authStore";
import { SearchableSelect } from "@/components/SearchableSelect";

interface ClaimLine {
  invoiceLineId?: string;
  serviceDescription: string;
  authCode: string;
  amount: number;
}

interface Claim {
  id: string;
  insurerName: string;
  monthlyClaimPeriod: string | null;
  claimAmount: number;
  status: string;
  submittedAt: string | null;
  paidAt: string | null;
  amountReceived?: number | null;
  claimLines: ClaimLine[] | null;
  rejectionReason?: string | null;
  createdAt: string;
}

interface HmoCompany {
  id: string;
  name: string;
}

export default function ReceptionClaimsPage() {
  const qc = useQueryClient();

  const currentPeriod = new Date().toISOString().slice(0, 7);
  const [period, setPeriod] = useState(currentPeriod);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [showNewClaim, setShowNewClaim] = useState(false);
  const [claimLines, setClaimLines] = useState<ClaimLine[]>([]);
  const [searchClaim, setSearchClaim] = useState("");
  const [auditClaim, setAuditClaim] = useState<Claim | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: rawClaims = [], refetch } = useQuery<Claim[]>({
    queryKey: ["monthly-claims", period],
    queryFn: () => api.get(`/claims/monthly${period ? `?period=${period}` : ""}`).then((r) => r.data),
    refetchInterval: 30_000,
  });

  const claims = rawClaims.filter(c => {
    const q = searchClaim.toLowerCase();
    return !q || c.insurerName?.toLowerCase().includes(q) || c.status?.toLowerCase().includes(q);
  });

  const { data: companies = [] } = useQuery<HmoCompany[]>({
    queryKey: ["hmo-companies"],
    queryFn: () => api.get("/hmo/companies").then((r) => r.data),
  });

  // Scoped to the selected period too — approved-lines only returns services
  // actually incurred that month, so this must refetch when either changes
  // (previously the query key omitted period entirely, so switching the
  // period without also changing the HMO silently served a stale/wrong list).
  const { data: approvedLines = [] } = useQuery<ClaimLine[]>({
    queryKey: ["hmo-approved-lines", selectedCompanyId, period],
    queryFn: () => api.get(`/claims/monthly/approved-lines?hmoCompanyId=${selectedCompanyId}&period=${period}`).then((r) => r.data),
    enabled: !!selectedCompanyId && !!period,
  });

  const loadAuthorizationsAsLines = () => {
    if (approvedLines.length === 0) {
      toast("No approved services found for this HMO.");
      return;
    }
    setClaimLines(approvedLines);
  };

  const handleSubmitClaim = async () => {
    // Guards against a double-click creating two identical claims — the
    // server now also rejects a second claim over the same lines (a unique
    // constraint on the underlying invoice line), but disabling the button
    // stops the redundant request from firing at all.
    if (isSubmitting) return;
    if (!selectedCompanyId || !period || claimLines.length === 0) {
      toast("Company, period, and at least one service line are required");
      return;
    }
    const company = companies.find((c) => c.id === selectedCompanyId);
    const totalAmount = claimLines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);

    setIsSubmitting(true);
    try {
      await api.post("/claims/monthly", {
        hmoCompanyId: selectedCompanyId,
        insurerName: company?.name,
        period,
        claimLines,
        claimAmount: totalAmount,
      });
      qc.invalidateQueries({ queryKey: ["monthly-claims"] });
      qc.invalidateQueries({ queryKey: ["hmo-approved-lines"] });
      setShowNewClaim(false);
      setClaimLines([]);
      toast.success("Claim draft saved");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save claim draft");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    if (!confirm("Delete this draft claim? Its service lines will become available to claim again.")) return;
    try {
      await api.delete(`/claims/monthly/${id}`);
      toast.success("Draft claim deleted");
      qc.invalidateQueries({ queryKey: ["hmo-approved-lines"] });
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete draft");
    }
  };

  const handleAcknowledge = async (id: string) => {
    try {
      await api.patch(`/claims/${id}/acknowledge`);
      toast.success("Claim marked as acknowledged by the HMO");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await api.patch(`/claims/${id}/approve`);
      toast.success("Claim marked as approved");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const handleReject = async (id: string) => {
    const reason = window.prompt("Reason the HMO rejected this claim:");
    if (!reason) return;
    try {
      await api.patch(`/claims/${id}/reject`, { rejectionReason: reason });
      toast.success("Claim marked as rejected");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const statusColor: Record<string, string> = {
    DRAFT: "badge-slate", SUBMITTED: "badge-amber", ACKNOWLEDGED: "badge-teal",
    APPROVED: "badge-teal", REJECTED: "badge-red", PAID: "badge-green",
  };

  const { user } = useAuthStore();

  const handleMarkSubmitted = async (id: string) => {
    try {
      await api.patch(`/claims/${id}/submit`);
      toast.success("Claim marked as submitted");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const handleMarkPaid = async (id: string) => {
    const rawAmount = window.prompt("Enter the exact amount received from the HMO for this claim:");
    if (rawAmount === null) return; // User cancelled
    const amountReceived = parseFloat(rawAmount);
    if (isNaN(amountReceived) || amountReceived < 0) {
      toast.error("Please enter a valid amount.");
      return;
    }

    if (!confirm(`Are you sure you want to mark this claim as paid with amount ₦${amountReceived}?`)) return;

    try {
      await api.patch(`/claims/${id}/paid`, { amountReceived });
      toast.success("Claim marked as paid");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  return (
    <>
      <TopBar title="HMO Claims Management" />
      {/* The form sits above the table and can grow with each service line, so while
          it's open the page scrolls normally instead of squeezing the table. */}
      <div className={`page-content${showNewClaim ? "" : " layout-full-height"}`}>
        <div className="sticky-stats-container">
        
        {user?.role !== "ACCOUNTANT" && user?.role !== "PROPRIETOR" && (
          <div style={{ marginBottom: 16 }}>
            <Link href="/reception/hmo" className="btn btn-secondary btn-sm" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <ArrowLeft size={16} /> Back to HMO Desk
            </Link>
          </div>
        )}

        {(user?.role === "ACCOUNTANT" || user?.role === "PROPRIETOR") && (
          <div className="glass animate-fade-up" style={{ padding: "10px 16px", marginBottom: 12, display: "flex", gap: 24, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 700 }}>Total Billed</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "var(--text-primary)" }}>
                {fmt(claims.reduce((s, c) => s + Number(c.claimAmount || 0), 0))}
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 700 }}>Total Received</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "var(--green-400)" }}>
                {fmt(claims.reduce((s, c) => s + Number(c.amountReceived || 0), 0))}
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 700 }}>Total Discrepancy</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "var(--red-400)" }}>
                {fmt(claims.reduce((s, c) => s + Math.max(0, Number(c.claimAmount || 0) - Number(c.amountReceived || 0)), 0))}
              </div>
            </div>
          </div>
        )}

        {showNewClaim && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20, borderLeft: "4px solid var(--teal-400)" }}>
            <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 20 }}>📄 New Monthly Claim</div>
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 16 }}>
              <div>
                <label className="form-label">Claim Period</label>
                <input type="month" className="form-control" value={period} onChange={(e) => setPeriod(e.target.value)} />
              </div>
              <div>
                <label className="form-label">HMO Company</label>
                <SearchableSelect className="form-control" value={selectedCompanyId} onChange={(e) => setSelectedCompanyId(e.target.value)}>
                  <option value="">Select HMO...</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </SearchableSelect>
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button className="btn btn-secondary" style={{ width: "100%" }} onClick={loadAuthorizationsAsLines} disabled={!selectedCompanyId}>
                  Auto-Fill from Approved Services
                </button>
              </div>
            </div>

            {/* Claim Lines */}
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: "0.875rem" }}>Service Lines</div>
              {claimLines.map((line, i) => (
                <div className="max-md:!grid-cols-1" key={i} style={{ display: "grid", gridTemplateColumns: "1fr auto 120px auto", gap: 8, marginBottom: 8, alignItems: "center" }}>
                  <input className="form-control" value={line.serviceDescription} onChange={(e) => { const l = [...claimLines]; l[i].serviceDescription = e.target.value; setClaimLines(l); }} placeholder="Service description" />
                  <input className="form-control" value={line.authCode} onChange={(e) => { const l = [...claimLines]; l[i].authCode = e.target.value; setClaimLines(l); }} placeholder="Auth / Invoice Code" style={{ width: 160 }} />
                  <input type="number" className="form-control" value={line.amount} onChange={(e) => { const l = [...claimLines]; l[i].amount = parseFloat(e.target.value); setClaimLines(l); }} placeholder="Amount (₦)" />
                  <button onClick={() => setClaimLines(claimLines.filter((_, j) => j !== i))} style={{ background: "none", border: "none", color: "var(--red-400)", cursor: "pointer", fontWeight: 700 }}>✕</button>
                </div>
              ))}
              <button className="btn btn-secondary btn-sm" onClick={() => setClaimLines([...claimLines, { serviceDescription: "", authCode: "", amount: 0 }])}>
                + Add Line
              </button>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>
                Total: {fmt(claimLines.reduce((s, l) => s + (Number(l.amount) || 0), 0))}
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <button className="btn btn-primary" onClick={handleSubmitClaim} disabled={isSubmitting}>
                  {isSubmitting ? "Saving..." : "Save Claim Draft"}
                </button>
                <button className="btn btn-secondary" onClick={() => setShowNewClaim(false)} disabled={isSubmitting}>Cancel</button>
              </div>
            </div>
          </div>
        )}

        {/* Period & Search Filter */}
        <div className="glass animate-fade-up" style={{ padding: "16px 24px", marginBottom: 20, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ fontWeight: 600 }}>Filter by Period:</div>
          <input type="month" className="form-control" value={period} onChange={(e) => { setPeriod(e.target.value); refetch(); }} style={{ width: 180 }} />
          
          <div style={{ fontWeight: 600, marginLeft: 16 }}>Search:</div>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Search HMO or status..." 
            value={searchClaim} 
            onChange={(e) => setSearchClaim(e.target.value)} 
            style={{ width: 200 }} 
          />

          {user?.role !== "ACCOUNTANT" && user?.role !== "PROPRIETOR" && (
            <button className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }} onClick={() => setShowNewClaim(true)}>+ Generate New Claim</button>
          )}
        </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
            <div className="section-title">Monthly Claims — {period}</div>
            <div className="section-subtitle">Submit to HMO portal and track payment</div>
          </div>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>HMO Company</th>
                  <th>Period</th>
                  <th style={{ textAlign: "right" }}>Claim Amount</th>
                  <th style={{ textAlign: "right" }}>Received</th>
                  <th># Services</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Paid</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {claims.length === 0 && (
                  <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No claims for this period</td></tr>
                )}
                {claims.map((claim) => (
                  <tr key={claim.id}>
                    <td style={{ fontWeight: 600 }}>{claim.insurerName}</td>
                    <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{claim.monthlyClaimPeriod ?? "—"}</td>
                    <td style={{ textAlign: "right", fontWeight: 700, color: "var(--text-primary)" }}>{fmt(claim.claimAmount)}</td>
                    <td style={{ textAlign: "right", fontWeight: 700, color: claim.amountReceived !== null && claim.amountReceived !== undefined && Number(claim.amountReceived) < Number(claim.claimAmount) ? "var(--red-500)" : "var(--green-500)" }}>
                      {claim.amountReceived !== null && claim.amountReceived !== undefined ? fmt(claim.amountReceived) : "—"}
                      {claim.amountReceived !== null && claim.amountReceived !== undefined && Number(claim.amountReceived) < Number(claim.claimAmount) && (
                        <div style={{ fontSize: "0.7rem", marginTop: 2 }} className="badge badge-red">⚠️ Discrepancy</div>
                      )}
                    </td>
                    <td style={{ textAlign: "center" }}>{Array.isArray(claim.claimLines) ? claim.claimLines.length : 0}</td>
                    <td>
                      <span className={`badge ${statusColor[claim.status] || "badge-slate"}`}>{claim.status}</span>
                      {claim.status === "REJECTED" && claim.rejectionReason && (
                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 4, maxWidth: 180 }} title={claim.rejectionReason}>
                          {claim.rejectionReason}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{claim.submittedAt ? new Date(claim.submittedAt).toLocaleDateString("en-GB") : "—"}</td>
                    <td style={{ fontSize: "0.8rem", color: claim.paidAt ? "var(--green-400)" : "var(--text-muted)" }}>{claim.paidAt ? new Date(claim.paidAt).toLocaleDateString("en-GB") : "—"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {claim.status === "DRAFT" && (
                          <>
                            <button className="btn btn-primary btn-sm" onClick={() => handleMarkSubmitted(claim.id)}>Mark as Submitted</button>
                            <button className="btn btn-danger btn-sm" onClick={() => handleDeleteDraft(claim.id)}>Delete Draft</button>
                          </>
                        )}
                        {claim.status === "SUBMITTED" && (
                          <button className="btn btn-secondary btn-sm" onClick={() => handleAcknowledge(claim.id)}>Acknowledge</button>
                        )}
                        {(claim.status === "SUBMITTED" || claim.status === "ACKNOWLEDGED") && (
                          <>
                            <button className="btn btn-secondary btn-sm" onClick={() => handleApprove(claim.id)}>Approve</button>
                            <button className="btn btn-danger btn-sm" onClick={() => handleReject(claim.id)}>Reject</button>
                          </>
                        )}
                        {["SUBMITTED", "ACKNOWLEDGED", "APPROVED"].includes(claim.status) && user?.role === "PROPRIETOR" && (
                          <button className="btn btn-success btn-sm" onClick={() => handleMarkPaid(claim.id)}>Mark as Paid</button>
                        )}
                        {claim.amountReceived !== null && claim.amountReceived !== undefined && Number(claim.amountReceived) < Number(claim.claimAmount) && (
                          <button className="btn btn-outline-secondary btn-sm" onClick={() => setAuditClaim(claim)}>Audit</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
        </div>

        {/* Audit Modal */}
        {auditClaim && (
          <div className="modal-backdrop">
            <div className="modal-content" style={{ maxWidth: 800 }}>
              <div className="modal-header">
                <h2>Audit Claim Discrepancy</h2>
                <button className="btn-close" onClick={() => setAuditClaim(null)}>✕</button>
              </div>
              <div className="modal-body">
                <div style={{ display: "flex", gap: 24, marginBottom: 20 }}>
                  <div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>HMO Company</div>
                    <div style={{ fontSize: "1rem", fontWeight: 700 }}>{auditClaim.insurerName}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Claim Period</div>
                    <div style={{ fontSize: "1rem", fontWeight: 700 }}>{auditClaim.monthlyClaimPeriod}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Billed Amount</div>
                    <div style={{ fontSize: "1rem", fontWeight: 700 }}>{fmt(auditClaim.claimAmount)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Amount Received</div>
                    <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--red-400)" }}>{fmt(auditClaim.amountReceived || 0)}</div>
                  </div>
                </div>

                <div style={{ fontWeight: 600, marginBottom: 12 }}>Claim Line Details</div>
                <div className="overflow-x-auto"><table className="emr-table">
                  <thead>
                    <tr>
                      <th>Service Description</th>
                      <th>Auth / Invoice Code</th>
                      <th style={{ textAlign: "right" }}>Billed Amount (₦)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(auditClaim.claimLines || []).map((line, idx) => (
                      <tr key={idx}>
                        <td>{line.serviceDescription}</td>
                        <td style={{ fontFamily: "monospace" }}>{line.authCode}</td>
                        <td style={{ textAlign: "right", fontWeight: 600 }}>{fmt(line.amount)}</td>
                      </tr>
                    ))}
                    {!auditClaim.claimLines?.length && (
                      <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--text-muted)" }}>No detailed lines available for this claim.</td></tr>
                    )}
                  </tbody>
                </table></div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => setAuditClaim(null)}>Close</button>
              </div>
            </div>
          </div>
        )}
    </>
  );
}
