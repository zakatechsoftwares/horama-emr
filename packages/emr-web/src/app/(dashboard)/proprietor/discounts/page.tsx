"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

interface DiscountRequest {
  id: string;
  amount: number;
  reason: string;
  status: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  requestedBy: { firstName: string; lastName: string; role: string } | null;
  approvedBy: { firstName: string; lastName: string } | null;
  invoice: {
    invoiceNo: string;
    totalAmount: number;
    patient: { firstName: string; lastName: string; hospitalNumber: string };
  };
}

const STATUS_BADGE: Record<string, string> = {
  PENDING:  "badge-amber",
  APPROVED: "badge-green",
  REJECTED: "badge-red",
};

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

export default function DiscountLogPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const { data: discounts = [], refetch } = useQuery<DiscountRequest[]>({
    queryKey: ["discount-log"],
    queryFn: () => api.get("/billing/discount-history").then((r) => r.data),
  });

  const filteredDiscounts = discounts.filter((d: any) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return d.invoice?.patient?.firstName?.toLowerCase().includes(q) ||
           d.invoice?.patient?.lastName?.toLowerCase().includes(q) ||
           d.invoice?.invoiceNo?.toLowerCase().includes(q);
  });

  const pending   = filteredDiscounts.filter(d => d.status === "PENDING").length;
  const approved  = filteredDiscounts.filter(d => d.status === "APPROVED").length;
  const rejected  = filteredDiscounts.filter(d => d.status === "REJECTED").length;
  const totalSaved = filteredDiscounts
    .filter(d => d.status === "APPROVED")
    .reduce((s, d) => s + Number(d.amount), 0);

  return (
    <>
      <TopBar title="Discount Log" subtitle="All discount requests — pending, approved, and rejected" />
      <div className="page-content layout-full-height">

        <div className="sticky-stats-container">
          {/* Summary Stats */}
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 16 }}>
            {[
              { label: "Total Requests",  value: filteredDiscounts.length, icon: "🏷️", color: "var(--text-primary)" },
            { label: "Pending",         value: pending,           icon: "⏳", color: "var(--amber-400)" },
            { label: "Approved",        value: approved,          icon: "✅", color: "var(--green-400)" },
            { label: "Total Discounted",value: fmt(totalSaved),   icon: "💸", color: "var(--red-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <span style={{ fontSize: typeof s.value === "string" ? "1rem" : "2rem", fontWeight: 800, color: s.color }}>
                  {s.value}
                </span>
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>
                {s.label}
              </div>
            </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 12, alignItems: "center", background: "rgba(255,255,255,0.02)", padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.05)" }}>
            <input 
              type="text" 
              className="form-control" 
              placeholder="Search by patient name or invoice no..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ width: 300 }}
            />
            <div style={{ flex: 1 }}></div>
            <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Discount Requests History</div>
              <div className="section-subtitle">Full audit trail of cashier-initiated discount requests</div>
            </div>
          </div>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Invoice</th>
                  <th style={{ textAlign: "right" }}>Invoice Total</th>
                  <th style={{ textAlign: "right" }}>Discount Amount</th>
                  <th>Reason</th>
                  <th>Requested By</th>
                  <th>Status</th>
                  <th>Reviewed By</th>
                  <th>Review Notes</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredDiscounts.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      🏷️ No discount requests found
                    </td>
                  </tr>
                )}
                {filteredDiscounts.map((d: any) => (
                  <tr key={d.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {d.invoice?.patient?.firstName} {d.invoice?.patient?.lastName}
                      </div>
                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
                        {d.invoice?.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 600 }}>
                      {d.invoice?.invoiceNo}
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>{fmt(d.invoice?.totalAmount)}</td>
                    <td style={{ textAlign: "right", fontWeight: 800, color: "var(--amber-400)" }}>
                      {fmt(Number(d.amount))}
                    </td>
                    <td style={{ maxWidth: 200, fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                      {d.reason}
                    </td>
                    <td style={{ fontSize: "0.85rem" }}>
                      {d.requestedBy
                        ? `${d.requestedBy.firstName} ${d.requestedBy.lastName}`
                        : "—"}
                      {d.requestedBy?.role && (
                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{d.requestedBy.role}</div>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${STATUS_BADGE[d.status] || "badge-slate"}`}>
                        {d.status}
                      </span>
                    </td>
                    <td style={{ fontSize: "0.8rem", color: d.approvedBy ? "var(--text-primary)" : "var(--text-muted)" }}>
                      {d.approvedBy ? `${d.approvedBy.firstName} ${d.approvedBy.lastName}` : "—"}
                    </td>
                    <td style={{ fontSize: "0.78rem", color: "var(--text-muted)", maxWidth: 180 }}>
                      {d.reviewNotes || "—"}
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(d.createdAt).toLocaleDateString("en-GB")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>
    </>
  );
}
