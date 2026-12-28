"use client";
import { useState } from "react";
import { useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { PAYMENT_TEST } from "@/lib/paymentTest";
import { PrintableReceipt as TestReceipt } from "@/components/print/PrintableTestReceipt";
import { PrintableReceipt as NormalReceipt } from "@/components/print/PrintableReceipt";
import { useReactToPrint } from "react-to-print";
import { SearchableSelect } from "@/components/SearchableSelect";

const PrintableReceipt=PAYMENT_TEST?TestReceipt:NormalReceipt;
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
    id?: string;
    invoiceNo: string;
    totalAmount: number;
    discount?: number;
    netAmount?: number;
    paidAmount?: number;
    balanceDue?: number;
    paymentType: string;
    createdAt?: string;
    patient: { firstName: string; lastName: string; hospitalNumber: string; phone?: string };
    lines?: {
      id?: string;
      description?: string;
      quantity?: number;
      unitPrice?: number;
      totalPrice?: number;
      amount?: number;
      service?: { name?: string };
      drugItem?: { genericName?: string };
    }[];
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

  const [breakdownPayment, setBreakdownPayment] = useState<PaymentRecord | null>(null);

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
                    <th style={{ textAlign: "right" }}>Actions</th>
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
                          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => setBreakdownPayment(p)}
                              title="View Invoice Items Breakdown"
                            >
                              📋 Items
                            </button>
                            <button className="btn btn-primary btn-sm" onClick={() => handlePrintClick(p)} disabled={isPrinting && selectedPayment?.id === p.id}>
                              {isPrinting && selectedPayment?.id === p.id ? (
                                <span style={{ display: "inline-block", animation: "spin 1s linear infinite" }}>⏳</span>
                              ) : "🖨️ Print"}
                            </button>
                          </div>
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

      {/* Itemized Invoice Breakdown Modal */}
      {breakdownPayment && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div className="glass card animate-scale-up" style={{ maxWidth: 700, width: "100%", maxHeight: "90vh", overflowY: "auto", padding: 24, borderRadius: "var(--radius-lg)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, borderBottom: "1px solid var(--border-color)", paddingBottom: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700 }}>
                  Invoice Items Breakdown
                </h2>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                  Invoice <strong style={{ color: "var(--teal-400)" }}>#{breakdownPayment.invoice?.invoiceNo}</strong> • Receipt <strong style={{ color: "var(--green-400)" }}>#{breakdownPayment.receiptNo}</strong>
                </div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setBreakdownPayment(null)}>✕ Close</button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16, background: "rgba(255,255,255,0.03)", padding: 12, borderRadius: 8 }}>
              <div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>Patient</div>
                <div style={{ fontWeight: 600, fontSize: "0.95rem" }}>
                  {breakdownPayment.invoice?.patient?.firstName} {breakdownPayment.invoice?.patient?.lastName}
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                  Hospital No: {breakdownPayment.invoice?.patient?.hospitalNumber}
                </div>
              </div>
              <div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>Payment Details</div>
                <div style={{ fontSize: "0.85rem" }}>
                  Method: <strong>{breakdownPayment.method.replace(/_/g, " ")}</strong>
                </div>
                <div style={{ fontSize: "0.85rem", color: "var(--green-400)", fontWeight: 700 }}>
                  Paid Amount: {fmt(Number(breakdownPayment.amount))}
                </div>
              </div>
            </div>

            <h4 style={{ margin: "16px 0 8px", fontSize: "0.9rem", textTransform: "uppercase", color: "var(--teal-400)", fontWeight: 700 }}>
              Billed Items List ({breakdownPayment.invoice?.lines?.length || 0})
            </h4>

            <div className="overflow-x-auto" style={{ background: "rgba(0,0,0,0.2)", borderRadius: 8, border: "1px solid var(--border-color)", marginBottom: 16 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border-color)", background: "rgba(255,255,255,0.05)" }}>
                    <th style={{ padding: "8px 12px", textAlign: "left" }}>#</th>
                    <th style={{ padding: "8px 12px", textAlign: "left" }}>Description</th>
                    <th style={{ padding: "8px 12px", textAlign: "center", width: 60 }}>Qty</th>
                    <th style={{ padding: "8px 12px", textAlign: "right", width: 110 }}>Unit Price</th>
                    <th style={{ padding: "8px 12px", textAlign: "right", width: 120 }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdownPayment.invoice?.lines && breakdownPayment.invoice.lines.length > 0 ? (
                    breakdownPayment.invoice.lines.map((line, idx) => {
                      const desc = line.description || line.service?.name || line.drugItem?.genericName || `Item #${idx + 1}`;
                      const qty = line.quantity || 1;
                      const price = Number(line.unitPrice || 0);
                      const total = Number(line.totalPrice || line.amount || price * qty);
                      return (
                        <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                          <td style={{ padding: "8px 12px", color: "var(--text-muted)" }}>{idx + 1}</td>
                          <td style={{ padding: "8px 12px", fontWeight: 600 }}>{desc}</td>
                          <td style={{ padding: "8px 12px", textAlign: "center" }}>{qty}</td>
                          <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmt(price)}</td>
                          <td style={{ padding: "8px 12px", textAlign: "right", fontWeight: 700, color: "var(--teal-400)" }}>{fmt(total)}</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)", fontStyle: "italic" }}>
                        No individual line items detailed for this invoice.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Financial Summary Box */}
            <div style={{ background: "rgba(0,0,0,0.3)", padding: 14, borderRadius: 8, border: "1px solid var(--border-color)", fontSize: "0.85rem", marginBottom: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ color: "var(--text-muted)" }}>Gross Invoice Total:</span>
                <span style={{ fontWeight: 600 }}>{fmt(Number(breakdownPayment.invoice?.totalAmount || breakdownPayment.amount))}</span>
              </div>
              {Number(breakdownPayment.invoice?.discount || 0) > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4, color: "var(--green-400)" }}>
                  <span>Discount Applied:</span>
                  <span>- {fmt(Number(breakdownPayment.invoice?.discount))}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4, borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 4, fontWeight: 700 }}>
                <span>Net Invoice Amount:</span>
                <span>{fmt(Number(breakdownPayment.invoice?.netAmount || breakdownPayment.invoice?.totalAmount || breakdownPayment.amount))}</span>
              </div>
              {breakdownPayment.invoice?.paidAmount !== undefined && (
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4, color: "var(--teal-400)" }}>
                  <span>Total Paid to Date:</span>
                  <span>{fmt(Number(breakdownPayment.invoice.paidAmount))}</span>
                </div>
              )}
              {breakdownPayment.invoice?.balanceDue !== undefined && (
                <div style={{ display: "flex", justifyContent: "space-between", color: Number(breakdownPayment.invoice.balanceDue) > 0 ? "var(--red-400)" : "var(--green-400)", fontWeight: 700 }}>
                  <span>Balance Remaining Due:</span>
                  <span>{fmt(Number(breakdownPayment.invoice.balanceDue))}</span>
                </div>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button className="btn btn-secondary" onClick={() => setBreakdownPayment(null)}>Close</button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const p = breakdownPayment;
                  setBreakdownPayment(null);
                  handlePrintClick(p);
                }}
              >
                🖨️ Print Full Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
