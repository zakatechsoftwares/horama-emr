"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import { format } from "date-fns";
import { SearchableSelect } from "@/components/SearchableSelect";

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
  patient: { firstName: string; lastName: string; hospitalNumber: string };
  isClearedToQueue?: boolean;
  isClearedForInpatient?: boolean;
  hasUnclearedAddition?: boolean;
}

export default function CashierPage() {
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const { data: invoices = [], refetch } = useQuery<Invoice[]>({
    queryKey: ["cashier-invoices", paymentTypeFilter],
    queryFn: () => api.get(`/billing/cashier-invoices?status=ISSUED,PARTIAL${paymentTypeFilter ? `&paymentType=${paymentTypeFilter}` : ""}`).then((r) => r.data.data),
    refetchInterval: 20_000,
  });

  useWebSocket({ [NotificationType.INVOICE_GENERATED]: () => refetch() });

  const statusColor: Record<string, string> = { ISSUED: "badge-amber", PARTIAL: "badge-teal", PAID: "badge-green", WAIVED: "badge-slate" };

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const [activeTab, setActiveTab] = useState<"PENDING" | "PARTIAL_CLEAR" | "CLEARED">("PENDING");
  const [showTotalOutstanding, setShowTotalOutstanding] = useState(false);

  const filteredInvoices = invoices.filter(inv => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const name = `${inv.patient.firstName} ${inv.patient.lastName}`.toLowerCase();
    return name.includes(q) || inv.invoiceNo.toLowerCase().includes(q) || inv.patient.hospitalNumber.toLowerCase().includes(q);
  });

  const pendingInvoices = filteredInvoices.filter(inv => !inv.isClearedToQueue && !inv.isClearedForInpatient);
  // A charge appended after this invoice was cleared (a second "Order Now" test, a
  // pharmacy device) that hasn't itself been paid for yet — the invoice still shows as
  // cleared to its department queue, but genuinely needs another payment collected.
  const partlyClearedInvoices = filteredInvoices.filter(inv => (inv.isClearedToQueue || inv.isClearedForInpatient) && inv.hasUnclearedAddition);
  const clearedInvoices = filteredInvoices.filter(inv => (inv.isClearedToQueue || inv.isClearedForInpatient) && !inv.hasUnclearedAddition);
  const displayedInvoices = activeTab === "PENDING" ? pendingInvoices : activeTab === "PARTIAL_CLEAR" ? partlyClearedInvoices : clearedInvoices;

  const rawOutstanding = displayedInvoices.reduce((s, i) => s + Number(i.balanceDue), 0);

  return (
    <>
      <TopBar title="Cashier" subtitle="Invoice management & payment processing" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 12, marginBottom: 12 }}>
          <div className="glass stat-card animate-fade-up">
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ fontSize: "1.1rem" }}>🧾</span>
              <span style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--amber-400)" }}>{displayedInvoices.length}</span>
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Pending Invoices</div>
          </div>

          <div className="glass stat-card animate-fade-up">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ fontSize: "1.1rem" }}>💰</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--red-400)", fontFamily: showTotalOutstanding ? "inherit" : "monospace" }}>
                  {showTotalOutstanding ? fmt(rawOutstanding) : "₦ ••••••••"}
                </span>
                <button
                  type="button"
                  onClick={() => setShowTotalOutstanding(!showTotalOutstanding)}
                  title={showTotalOutstanding ? "Hide total outstanding" : "Show total outstanding"}
                  style={{
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid var(--border-color)",
                    borderRadius: 4,
                    color: "var(--text-secondary)",
                    cursor: "pointer",
                    padding: "2px 6px",
                    fontSize: "0.75rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    position: "relative",
                    zIndex: 1
                  }}
                >
                  {showTotalOutstanding ? "🙈 Hide" : "👁️ Show"}
                </button>
              </div>
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Total Outstanding</div>
          </div>
        </div>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 24, borderBottom: "2px solid transparent" }}>
              <div 
                onClick={() => setActiveTab("PENDING")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "PENDING" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "PENDING" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "PENDING" ? 700 : 500 }}
              >
                Requires Payment <span className="badge badge-amber" style={{ marginLeft: 8 }}>{pendingInvoices.length}</span>
              </div>
              <div
                onClick={() => setActiveTab("PARTIAL_CLEAR")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "PARTIAL_CLEAR" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "PARTIAL_CLEAR" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "PARTIAL_CLEAR" ? 700 : 500 }}
              >
                Partly Cleared <span className="badge badge-red" style={{ marginLeft: 8 }}>{partlyClearedInvoices.length}</span>
              </div>
              <div
                onClick={() => setActiveTab("CLEARED")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "CLEARED" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "CLEARED" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "CLEARED" ? 700 : 500 }}
              >
                Cleared (Deferred Balance) <span className="badge badge-slate" style={{ marginLeft: 8 }}>{clearedInvoices.length}</span>
              </div>
            </div>
            
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginTop: 12 }}>
              <input 
                type="text" 
                className="form-control form-control-sm" 
                placeholder="Search by invoice no, patient name or ID..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                style={{ width: 250 }}
              />
              <SearchableSelect className="form-control form-control-sm" value={paymentTypeFilter} onChange={e => setPaymentTypeFilter(e.target.value)} style={{ width: 180 }}>
                <option value="">All Payment Types</option>
                <option value="OUT_OF_POCKET">Out of Pocket</option>
                <option value="FAMILY_DEFERRED">Family Deferred</option>
              </SearchableSelect>
              <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
            </div>
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
            <table className="emr-table">
              <thead>
                <tr><th>Invoice No.</th><th>Arrival Time</th><th>Patient</th><th>Payment Type</th><th>Total</th><th>Paid</th><th>Balance Due</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {displayedInvoices.length === 0 && (
                  <tr><td colSpan={9} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>🎉 No {activeTab === "PENDING" ? "pending" : activeTab === "PARTIAL_CLEAR" ? "partly cleared" : "cleared"} invoices</td></tr>
                )}
                {displayedInvoices.map((inv) => (
                  <tr key={inv.id}>
                    <td style={{ fontFamily: "monospace", fontWeight: 700, color: "var(--teal-400)" }}>{inv.invoiceNo}</td>
                    <td style={{ fontSize: "0.8rem", color: "var(--teal-400)" }}>{format(new Date(inv.createdAt), "PPP p")}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inv.patient.firstName} {inv.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.patient.hospitalNumber}</div>
                    </td>
                    <td><span className={`badge ${inv.paymentType === "INSURANCE" ? "badge-teal" : (inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "CORPORATE_DEFERRED") ? "badge-amber" : "badge-slate"}`}>{inv.paymentType.replace(/_/g, " ")}</span></td>
                    <td style={{ color: "var(--text-secondary)" }}>{fmt(inv.totalAmount)}</td>
                    <td style={{ color: "var(--green-400)" }}>{fmt(inv.paidAmount)}</td>
                    <td style={{ color: Number(inv.balanceDue) > 0 ? "var(--red-400)" : "var(--green-400)", fontWeight: 700 }}>{fmt(inv.balanceDue)}</td>
                    <td>
                      <span className={`badge ${statusColor[inv.status] || "badge-slate"}`}>{inv.status}</span>
                      {(inv.isClearedToQueue || inv.isClearedForInpatient) && (
                        inv.hasUnclearedAddition ? (
                          <div style={{ marginTop: 4, fontSize: "0.7rem", color: "var(--red-400)", fontWeight: 700 }}>PARTLY CLEARED</div>
                        ) : (
                          <div style={{ marginTop: 4, fontSize: "0.7rem", color: "var(--green-400)", fontWeight: 700 }}>CLEARED</div>
                        )
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Link href={`/cashier/invoices/${inv.id}`} className="btn btn-primary btn-sm">Process</Link>
                      </div>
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
