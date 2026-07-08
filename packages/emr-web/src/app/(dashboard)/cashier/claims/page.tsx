"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface ClaimLine {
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
  claimLines: ClaimLine[] | null;
  createdAt: string;
}

interface HmoCompany {
  id: string;
  name: string;
}

interface HmoAuthorization {
  id: string;
  verificationCode: string | null;
  serviceId: string | null;
  membershipNo: string;
  hmoCompany: { id: string; name: string };
  patient: { name: string };
}

export default function ClaimsPage() {
  const qc = useQueryClient();

  const currentPeriod = new Date().toISOString().slice(0, 7);
  const [period, setPeriod] = useState(currentPeriod);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [showNewClaim, setShowNewClaim] = useState(false);
  const [claimLines, setClaimLines] = useState<ClaimLine[]>([]);
  const [searchClaim, setSearchClaim] = useState("");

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

  const { data: authorizations = [] } = useQuery<HmoAuthorization[]>({
    queryKey: ["hmo-authorizations-for-claims", selectedCompanyId],
    queryFn: () => api.get(`/hmo/authorizations?hmoCompanyId=${selectedCompanyId}`).then((r) => r.data),
    enabled: !!selectedCompanyId,
  });

  const loadAuthorizationsAsLines = () => {
    const lines = authorizations
      .filter((a) => a.verificationCode)
      .map((a) => ({
        serviceDescription: a.serviceId || "Service",
        authCode: a.verificationCode!,
        amount: 0,
      }));
    setClaimLines(lines);
  };

  const handleSubmitClaim = async () => {
    if (!selectedCompanyId || !period || claimLines.length === 0) {
      toast("Company, period, and at least one service line are required");
      return;
    }
    const company = companies.find((c) => c.id === selectedCompanyId);
    const totalAmount = claimLines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);

    await api.post("/claims/monthly", {
      hmoCompanyId: selectedCompanyId,
      insurerName: company?.name,
      period,
      claimLines,
      claimAmount: totalAmount,
    });
    qc.invalidateQueries({ queryKey: ["monthly-claims"] });
    setShowNewClaim(false);
    setClaimLines([]);
  };

  const handleMarkSubmitted = async (id: string) => {
    await api.patch(`/claims/${id}/submit`);
    refetch();
  };

  const handleMarkPaid = async (id: string) => {
    await api.patch(`/claims/${id}/paid`);
    refetch();
  };

  const statusColor: Record<string, string> = {
    DRAFT: "badge-slate", SUBMITTED: "badge-amber", ACKNOWLEDGED: "badge-teal",
    APPROVED: "badge-teal", REJECTED: "badge-red", PAID: "badge-green",
  };

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  return (
    <>
      <TopBar title="Monthly HMO Claims" subtitle="Track and submit monthly insurance claims to HMO companies" />
      <div className="page-content">

        {showNewClaim && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20, borderLeft: "4px solid var(--teal-400)" }}>
            <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 20 }}>📄 New Monthly Claim</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 16 }}>
              <div>
                <label className="form-label">Claim Period</label>
                <input type="month" className="form-control" value={period} onChange={(e) => setPeriod(e.target.value)} />
              </div>
              <div>
                <label className="form-label">HMO Company</label>
                <select className="form-control" value={selectedCompanyId} onChange={(e) => setSelectedCompanyId(e.target.value)}>
                  <option value="">Select HMO...</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button className="btn btn-secondary" style={{ width: "100%" }} onClick={loadAuthorizationsAsLines} disabled={!selectedCompanyId}>
                  Auto-Fill from Auth Codes
                </button>
              </div>
            </div>

            {/* Claim Lines */}
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: "0.875rem" }}>Service Lines</div>
              {claimLines.map((line, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr auto 120px auto", gap: 8, marginBottom: 8, alignItems: "center" }}>
                  <input className="form-control" value={line.serviceDescription} onChange={(e) => { const l = [...claimLines]; l[i].serviceDescription = e.target.value; setClaimLines(l); }} placeholder="Service description" />
                  <input className="form-control" value={line.authCode} onChange={(e) => { const l = [...claimLines]; l[i].authCode = e.target.value; setClaimLines(l); }} placeholder="Auth Code" style={{ width: 120 }} />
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
                <button className="btn btn-primary" onClick={handleSubmitClaim}>Save Claim Draft</button>
                <button className="btn btn-secondary" onClick={() => setShowNewClaim(false)}>Cancel</button>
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

          <button className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }} onClick={() => setShowNewClaim(true)}>+ Generate New Claim</button>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <div className="section-title">Monthly Claims — {period}</div>
            <div className="section-subtitle">Submit to HMO portal and track payment</div>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>HMO Company</th>
                  <th>Period</th>
                  <th style={{ textAlign: "right" }}>Claim Amount</th>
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
                    <td style={{ textAlign: "center" }}>{Array.isArray(claim.claimLines) ? claim.claimLines.length : 0}</td>
                    <td><span className={`badge ${statusColor[claim.status] || "badge-slate"}`}>{claim.status}</span></td>
                    <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{claim.submittedAt ? new Date(claim.submittedAt).toLocaleDateString("en-GB") : "—"}</td>
                    <td style={{ fontSize: "0.8rem", color: claim.paidAt ? "var(--green-400)" : "var(--text-muted)" }}>{claim.paidAt ? new Date(claim.paidAt).toLocaleDateString("en-GB") : "—"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        {claim.status === "DRAFT" && (
                          <button className="btn btn-primary btn-sm" onClick={() => handleMarkSubmitted(claim.id)}>Submit</button>
                        )}
                        {claim.status === "SUBMITTED" && (
                          <button className="btn btn-secondary btn-sm" onClick={() => handleMarkPaid(claim.id)}>Mark Paid</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
