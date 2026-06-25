"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

interface ExemptionRequest {
  id: string;
  reason: string;
  status: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  requestedBy: { firstName: string; lastName: string };
  approvedBy: { firstName: string; lastName: string } | null;
  invoice: {
    invoiceNo: string;
    totalAmount: number;
    patient: { firstName: string; lastName: string; hospitalNumber: string };
  };
}

export default function ExemptionLogPage() {
  const { data: exemptions = [], refetch } = useQuery<ExemptionRequest[]>({
    queryKey: ["exemption-log"],
    queryFn: () => api.get("/billing/exemption-history").then((r) => r.data),
  });

  const fmt = (n: number) =>
    `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const statusColor: Record<string, string> = {
    PENDING: "badge-amber",
    APPROVED: "badge-green",
    REJECTED: "badge-red",
  };

  return (
    <>
      <TopBar
        title="Exemption Log"
        subtitle="All per-visit exemption requests — granted and rejected"
      />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div
            style={{
              padding: "20px 24px",
              borderBottom: "1px solid var(--border-color)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div className="section-title">Exemption Requests</div>
              <div className="section-subtitle">
                Only the Proprietor can approve or reject these
              </div>
            </div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => refetch()}
            >
              ↻ Refresh
            </button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Invoice</th>
                  <th style={{ textAlign: "right" }}>Invoice Total</th>
                  <th>Reason</th>
                  <th>Requested By</th>
                  <th>Status</th>
                  <th>Reviewed By</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {exemptions.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      style={{
                        textAlign: "center",
                        color: "var(--text-muted)",
                        padding: "48px 0",
                      }}
                    >
                      🎟️ No exemption requests found
                    </td>
                  </tr>
                )}
                {exemptions.map((ex) => (
                  <tr key={ex.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {ex.invoice?.patient ? ex.invoice.patient.firstName + ' ' + ex.invoice.patient.lastName : ''}
                      </div>
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "var(--text-muted)",
                        }}
                      >
                        {ex.invoice?.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td
                      style={{
                        fontFamily: "monospace",
                        color: "var(--teal-400)",
                      }}
                    >
                      {ex.invoice?.invoiceNo}
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>
                      {fmt(ex.invoice?.totalAmount)}
                    </td>
                    <td
                      style={{
                        maxWidth: 200,
                        fontSize: "0.85rem",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {ex.reason}
                    </td>
                    <td style={{ fontSize: "0.85rem" }}>
                      {ex.requestedBy ? ex.requestedBy.firstName + ' ' + ex.requestedBy.lastName : '—'}
                    </td>
                    <td>
                      <span
                        className={`badge ${statusColor[ex.status] || "badge-slate"}`}
                      >
                        {ex.status}
                      </span>
                    </td>
                    <td
                      style={{
                        fontSize: "0.8rem",
                        color: ex.approvedBy
                          ? "var(--text-primary)"
                          : "var(--text-muted)",
                      }}
                    >
                      {(ex.approvedBy ? ex.approvedBy.firstName + ' ' + ex.approvedBy.lastName : '—') || "—"}
                      {ex.reviewNotes && (
                        <div
                          style={{
                            fontSize: "0.72rem",
                            color: "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          {ex.reviewNotes}
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        fontSize: "0.8rem",
                        color: "var(--text-muted)",
                      }}
                    >
                      {new Date(ex.createdAt).toLocaleDateString("en-GB")}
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
