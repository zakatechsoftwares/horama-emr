"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { Eye } from "lucide-react";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useSessionState } from "@/hooks/useSessionState";

interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  totalAmount: number;
  netAmount: number;
  paidAmount: number;
  balanceDue: number;
  paymentType: string;
  createdAt: string;
  patient: { firstName: string; lastName: string; hospitalNumber: string; corporateOrganization?: { name: string } };
  isClearedToQueue?: boolean;
  lines?: any[];
}

export default function CorporateDeskPage() {
  const { data: invoices = [], refetch } = useQuery<Invoice[]>({
    queryKey: ["corporate-invoices"],
    queryFn: () => api.get("/corporate/invoices").then((r) => r.data),
    refetchInterval: 20_000,
  });

  useWebSocket({ [NotificationType.INVOICE_GENERATED]: () => refetch() });

  const statusColor: Record<string, string> = { ISSUED: "badge-amber", PARTIAL: "badge-teal", PAID: "badge-green", WAIVED: "badge-slate" };

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const [activeTab, setActiveTab] = useSessionState<"PENDING" | "CLEARED">("activeTab", "PENDING");
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [monthFilter, setMonthFilter] = useSessionState("monthFilter", "");
  const [companyFilter, setCompanyFilter] = useSessionState("companyFilter", "ALL");

  const distinctCompanies = Array.from(new Set(invoices.map(i => i.patient.corporateOrganization?.name).filter(Boolean)));

  const filteredInvoices = invoices.filter((inv) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const name = `${inv.patient.firstName} ${inv.patient.lastName}`.toLowerCase();
      if (!name.includes(q) &&
          !inv.patient.hospitalNumber.toLowerCase().includes(q) &&
          !inv.invoiceNo.toLowerCase().includes(q)) {
        return false;
      }
    }
    if (companyFilter !== "ALL" && inv.patient.corporateOrganization?.name !== companyFilter) {
      return false;
    }
    if (monthFilter) {
      const invMonth = new Date(inv.createdAt).toISOString().slice(0, 7);
      if (invMonth !== monthFilter) return false;
    }
    return true;
  });

  const pendingInvoices = filteredInvoices.filter(inv => inv.lines && inv.lines.length > 0 && inv.lines.some((l: any) => l.approvalStatus === "PENDING"));
  const clearedInvoices = filteredInvoices.filter(inv => !inv.lines || inv.lines.length === 0 || !inv.lines.some((l: any) => l.approvalStatus === "PENDING"));

  const displayedInvoices = activeTab === "PENDING" ? pendingInvoices : clearedInvoices;

  return (
    <>
      <TopBar title="Corporate Desk" subtitle="Corporate deferred invoice processing" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 12, marginBottom: 12 }}>
          {[
            { label: "Pending Review Invoices", value: pendingInvoices.length, icon: "📋", color: "var(--amber-400)" },
            { label: "Total Pending Value", value: fmt(pendingInvoices.reduce((s, i) => s + Number(i.balanceDue), 0)), icon: "💰", color: "var(--red-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: "1.1rem" }}>{s.icon}</span>
                <span style={{ fontSize: typeof s.value === "string" ? "1.05rem" : "1.5rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
        </div>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 24, borderBottom: "2px solid transparent" }}>
              <div
                onClick={() => setActiveTab("PENDING")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "PENDING" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "PENDING" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "PENDING" ? 700 : 500 }}
              >
                Requires Review <span className="badge badge-amber" style={{ marginLeft: 8 }}>{pendingInvoices.length}</span>
              </div>
              <div
                onClick={() => setActiveTab("CLEARED")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "CLEARED" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "CLEARED" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "CLEARED" ? 700 : 500 }}
              >
                Cleared <span className="badge badge-slate" style={{ marginLeft: 8 }}>{clearedInvoices.length}</span>
              </div>
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
            </div>
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div className="sticky-toolbar-inner" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <input
              type="text"
              className="form-control"
              placeholder="Search patient or invoice no..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ width: 250 }}
            />
            <SearchableSelect className="form-control" value={companyFilter} onChange={e => setCompanyFilter(e.target.value)} style={{ width: 220 }}>
              <option value="ALL">All Companies</option>
              {distinctCompanies.map(c => typeof c === 'string' ? <option key={c} value={c}>{c}</option> : null)}
            </SearchableSelect>
            <input
              type="month"
              className="form-control"
              value={monthFilter}
              onChange={e => setMonthFilter(e.target.value)}
              style={{ width: 180 }}
            />
            {monthFilter && (
              <button className="btn btn-secondary btn-sm" onClick={() => setMonthFilter("")}>Clear Month</button>
            )}
          </div>
          <table className="emr-table">
            <thead>
              <tr><th>Date Raised</th><th>Invoice No.</th><th>Patient</th><th>Corporate Organization</th><th>Total</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {displayedInvoices.length === 0 && (
                <tr><td colSpan={7} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>No invoices found</td></tr>
              )}
              {displayedInvoices.map((inv) => (
                <tr key={inv.id}>
                  <td>{new Date(inv.createdAt).toLocaleString("en-GB")}</td>
                  <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{inv.invoiceNo}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{inv.patient.firstName} {inv.patient.lastName}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.patient.hospitalNumber}</div>
                  </td>
                  <td>{inv.patient.corporateOrganization?.name || "—"}</td>
                  <td style={{ fontWeight: 700 }}>{fmt(inv.totalAmount)}</td>
                  <td>
                    <span className={`badge ${statusColor[inv.status] || "badge-slate"}`}>{inv.status}</span>
                  </td>
                  <td>
                    <Link href={`/reception/corporate/invoices/${inv.id}`} className="btn btn-secondary btn-sm" style={{ display: "inline-flex", gap: 6 }}>
                      <Eye size={16} /> Review
                    </Link>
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
