"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface InsuranceClaim {
  id: string;
  insurerName: string;
  authCode: string | null;
  claimAmount: number;
  status: string;
  createdAt: string;
  invoice: {
    invoiceNo: string;
    patient: { 
      firstName: string; 
      lastName: string; 
      hospitalNumber: string; 
      insurancePolicyNo: string | null;
    };
    lines?: {
      description: string;
      quantity: number;
    }[];
  };
}

const statusStyle: Record<string, { color: string; bg: string }> = {
  PENDING: { color: "var(--amber-400)", bg: "rgba(245,158,11,0.1)" },
  SUBMITTED: { color: "var(--blue-400)", bg: "rgba(59,130,246,0.1)" },
  APPROVED: { color: "var(--green-400)", bg: "rgba(34,197,94,0.1)" },
  PAID: { color: "var(--teal-400)", bg: "rgba(20,184,166,0.1)" },
  REJECTED: { color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" },
};

export default function CashierInsurancePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["insurance-claims"],
    queryFn: () => api.get("/reports/insurance").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const claims: InsuranceClaim[] = data?.claims || [];
  const summary: any[] = data?.summary || [];

  const totalClaimed = summary.reduce((sum: number, s: any) => sum + (Number(s._sum.claimAmount) || 0), 0);
  const pendingCount = summary.find((s: any) => s.status === "PENDING")?._count || 0;
  const approvedTotal = Number(summary.find((s: any) => s.status === "APPROVED")?._sum?.claimAmount || 0);

  return (
    <>
      <TopBar title="Insurance Claims" subtitle="HMO and corporate billing" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        {/* KPI Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 20, marginBottom: 16 }}>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "0ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Claimed</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--teal-400)" }}>
              ₦{totalClaimed.toLocaleString()}
            </div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "50ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Pending Claims</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--amber-400)" }}>{pendingCount}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "100ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Approved Amount</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--green-400)" }}>
              ₦{approvedTotal.toLocaleString()}
            </div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "150ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Claims</div>
            <div style={{ fontSize: "1.75rem", fontWeight: 700 }}>{claims.length}</div>
          </div>
        </div>
        </div>

        {/* Claims Table */}
        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
            <div className="section-title">Claims Register</div>
            <div className="section-subtitle">All insurance / HMO claims this month</div>
          </div>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Invoice No.</th>
                  <th>Patient</th>
                  <th>Insurer</th>
                  <th>Auth Code</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={8} style={{ textAlign: "center", padding: "48px 0" }}>Loading claims...</td></tr>
                )}
                {!isLoading && claims.length === 0 && (
                  <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No claims found for this period.</td></tr>
                )}
                {claims.map((claim) => {
                  const st = statusStyle[claim.status] || { color: "var(--text-muted)", bg: "rgba(255,255,255,0.05)" };
                  return (
                    <tr key={claim.id}>
                      <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{claim.invoice.invoiceNo}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{claim.invoice.patient.firstName + ' ' + claim.invoice.patient.lastName}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                          ID: {claim.invoice.patient.hospitalNumber} | Policy: {claim.invoice.patient.insurancePolicyNo || "—"}
                        </div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{claim.insurerName}</td>
                      <td style={{ color: "var(--text-muted)" }}>{claim.authCode || "—"}</td>
                      <td style={{ fontWeight: 700 }}>₦{Number(claim.claimAmount).toLocaleString()}</td>
                      <td>
                        <span style={{ padding: "4px 8px", borderRadius: "var(--radius-sm)", fontSize: "0.75rem", fontWeight: 600, backgroundColor: st.bg, color: st.color }}>
                          {claim.status}
                        </span>
                      </td>
                      <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                        {new Date(claim.createdAt).toLocaleDateString()}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          className="emr-btn"
                          style={{
                            padding: "6px 12px",
                            fontSize: "0.75rem",
                            borderRadius: "var(--radius-sm)",
                            background: "linear-gradient(135deg, var(--teal-400), #0d9488)",
                            color: "#0f172a",
                            border: "none",
                            fontWeight: 600,
                            cursor: "pointer",
                            transition: "opacity 0.2s"
                          }}
                          onClick={() => {
                            const detail = {
                              patientName: `${claim.invoice.patient.firstName} ${claim.invoice.patient.lastName}`,
                              policyNo: claim.invoice.patient.insurancePolicyNo || claim.invoice.patient.hospitalNumber,
                              authCode: claim.authCode,
                              claimAmount: claim.claimAmount,
                              lines: claim.invoice.lines || []
                            };
                            window.dispatchEvent(new CustomEvent("EMR_CLAIM_SELECTED", { detail }));
                            toast(`Claim details for ${detail.patientName} sent to HMO Extension!`);
                          }}
                        >
                          Send to HMO Extension
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
        </div>
      </div>
    </>
  );
}
