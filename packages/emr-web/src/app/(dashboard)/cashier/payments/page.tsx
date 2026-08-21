"use client";
import { useState } from "react";
import { useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { PrintableReceipt } from "@/components/print/PrintableReceipt";
import { useReactToPrint } from "react-to-print";
import { SearchableSelect } from "@/components/SearchableSelect";

interface PaymentRecord {
  id: string;
  receiptNo: string;
  amount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  processedBy?: { firstName: string; lastName: string; staffId: string; role: string };
  invoice: {
    invoiceNo: string;
    totalAmount: number;
    paymentType: string;
    patient: { firstName: string; lastName: string; hospitalNumber: string };
  };
}

const METHOD_COLORS: Record<string, { bg: string; text: string }> = {
  CASH: { bg: "rgba(34,197,94,0.12)", text: "var(--green-400)" },
  BANK_TRANSFER: { bg: "rgba(26,94,140,0.15)", text: "var(--teal-400)" },
  POS: { bg: "rgba(139,92,246,0.12)", text: "var(--violet-400)" },
  PAYMENT_LINK: { bg: "rgba(245,158,11,0.12)", text: "var(--amber-400)" },
  CHEQUE: { bg: "rgba(255,255,255,0.08)", text: "var(--text-secondary)" },
  WAIVED: { bg: "rgba(100,116,139,0.12)", text: "var(--slate-400)" },
};

const METHODS = ["CASH", "BANK_TRANSFER", "POS", "PAYMENT_LINK", "CHEQUE", "WAIVED"];

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

export default function CashierPaymentsPage() {
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [method, setMethod] = useState("");
  const [patient, setPatient] = useState("");
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState({ from: monthStart, to: today, method: "", patient: "" });
  
  const [selectedPayment, setSelectedPayment] = useState<PaymentRecord | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const handlePrintFn = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Receipt-${selectedPayment?.receiptNo || 'Print'}`,
  });

  useEffect(() => {
    if (isPrinting && selectedPayment) {
      const timer = setTimeout(() => {
        handlePrintFn();
        setIsPrinting(false);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isPrinting, selectedPayment, handlePrintFn]);

  const handlePrintClick = (payment: PaymentRecord) => {
    setSelectedPayment(payment);
    setIsPrinting(true);
  };

  const { data, isLoading } = useQuery({
    queryKey: ["cashier-payments", applied, page],
    queryFn: () => {
      const params = new URLSearchParams();
      if (applied.from) params.set("from", applied.from);
      if (applied.to) params.set("to", applied.to);
      if (applied.method) params.set("method", applied.method);
      if (applied.patient) params.set("patient", applied.patient);
      params.set("page", String(page));
      params.set("limit", "25");
      return api.get(`/payments?${params.toString()}`).then((r) => r.data);
    },
  });

  const payments: PaymentRecord[] = data?.data || [];
  const total: number = data?.total || 0;
  const pages = Math.ceil(total / 25);

  const totalAmt = payments.reduce((s, p) => s + Number(p.amount), 0);

  const handleApply = () => { setApplied({ from, to, method, patient }); setPage(1); };

  return (
    <>
      <TopBar title="Payments" subtitle="All received payments — searchable and filterable" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        <div style={{ display: "none" }}>
          <PrintableReceipt ref={printRef} payment={selectedPayment} />
        </div>

        {/* Filters */}
        <div className="glass animate-fade-up" style={{ padding: "12px 16px", marginBottom: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
            <div>
              <label className="form-label">Date From</label>
              <input type="date" className="form-control" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <label className="form-label">Date To</label>
              <input type="date" className="form-control" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <div>
              <label className="form-label">Payment Method</label>
              <SearchableSelect className="form-control" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">All Methods</option>
                {METHODS.map((m) => <option key={m} value={m}>{m.replace(/_/g, " ")}</option>)}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Patient Search</label>
              <input className="form-control" placeholder="Name or hospital no..." value={patient} onChange={(e) => setPatient(e.target.value)} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
            <button className="btn btn-primary" onClick={handleApply}>Apply</button>
            <button className="btn btn-secondary" onClick={() => { setFrom(monthStart); setTo(today); setMethod(""); setPatient(""); setApplied({ from: monthStart, to: today, method: "", patient: "" }); setPage(1); }}>Reset</button>
          </div>
        </div>

        {/* Summary */}
        {payments.length > 0 && (
          <div
            className="glass animate-fade-up"
            style={{ padding: "10px 16px", marginBottom: 12, display: "flex", gap: 24, flexWrap: "wrap", alignItems: "center", borderLeft: "4px solid var(--teal-400)" }}
          >
            <div>
              <div style={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)" }}>
                Showing {payments.length} of {total}
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--teal-400)" }}>{fmt(totalAmt)}</div>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>Total in current view</div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {METHODS.map((m) => {
                const sum = payments.filter((p) => p.method === m).reduce((s, p) => s + Number(p.amount), 0);
                if (!sum) return null;
                const style = METHOD_COLORS[m] || { bg: "rgba(255,255,255,0.06)", text: "var(--text-secondary)" };
                return (
                  <div key={m} style={{ padding: "5px 12px", borderRadius: "var(--radius-md)", background: style.bg, border: `1px solid ${style.text}30` }}>
                    <div style={{ fontSize: "0.65rem", fontWeight: 700, color: style.text, textTransform: "uppercase" }}>{m.replace(/_/g, " ")}</div>
                    <div style={{ fontWeight: 700, color: style.text, fontSize: "0.88rem" }}>{fmt(sum)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
            <div className="section-title">Payment History</div>
            <div className="section-subtitle">{total} records found</div>
          </div>

          {isLoading ? (
            <div style={{ padding: "60px 0", textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
          ) : payments.length === 0 ? (
            <div style={{ padding: "60px 0", textAlign: "center", color: "var(--text-muted)" }}>
              <div style={{ fontSize: "2.5rem", marginBottom: 12 }}>💳</div>
              <div style={{ fontWeight: 600 }}>No payments found</div>
              <div style={{ fontSize: "0.875rem", marginTop: 6 }}>Try adjusting the filters.</div>
            </div>
          ) : (
            <table className="emr-table">
              <thead>
                  <tr>
                    <th>Date</th>
                    <th>Receipt No.</th>
                    <th>Patient</th>
                    <th>Invoice</th>
                    <th>Cashier</th>
                    <th>Method</th>
                    <th style={{ textAlign: "right" }}>Amount</th>
                    <th>Reference</th>
                    <th style={{ textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => {
                    const ms = METHOD_COLORS[p.method] || { bg: "rgba(255,255,255,0.06)", text: "var(--text-secondary)" };
                    return (
                      <tr key={p.id}>
                        <td style={{ fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                          <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: "0.85rem" }}>
                            {new Date(p.paidAt).toLocaleDateString("en-GB")}
                          </div>
                          <div>{new Date(p.paidAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
                        </td>
                        <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 600, fontSize: "0.82rem" }}>
                          {p.receiptNo}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>
                            {p.invoice?.patient?.firstName} {p.invoice?.patient?.lastName}
                          </div>
                          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
                            {p.invoice?.patient?.hospitalNumber}
                          </div>
                        </td>
                        <td style={{ fontFamily: "monospace", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {p.invoice?.invoiceNo}
                        </td>
                        <td style={{ fontSize: "0.82rem" }}>
                          {p.processedBy
                            ? `${p.processedBy.firstName} ${p.processedBy.lastName}`
                            : <span style={{ color: "var(--text-muted)" }}>System</span>}
                        </td>
                        <td>
                          <span style={{
                            padding: "3px 10px",
                            borderRadius: "var(--radius-sm)",
                            background: ms.bg,
                            color: ms.text,
                            fontWeight: 700,
                            fontSize: "0.7rem",
                            textTransform: "uppercase",
                            whiteSpace: "nowrap",
                          }}>
                            {p.method.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 800, color: "var(--green-400)", fontSize: "1rem", whiteSpace: "nowrap" }}>
                          {fmt(Number(p.amount))}
                        </td>
                        <td style={{ fontSize: "0.75rem", color: "var(--text-muted)", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {p.reference || "—"}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => handlePrintClick(p)} disabled={isPrinting && selectedPayment?.id === p.id}>
                            {isPrinting && selectedPayment?.id === p.id ? (
                              <span style={{ display: "inline-block", animation: "spin 1s linear infinite" }}>⏳</span>
                            ) : "🖨️ Print"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
          )}

          {pages > 1 && (
            <div style={{ padding: "16px 24px", borderTop: "1px solid var(--border-color)", display: "flex", justifyContent: "center", gap: 8, alignItems: "center" }}>
              <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Prev</button>
              <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>Page {page} of {pages} ({total} records)</span>
              <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next →</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
