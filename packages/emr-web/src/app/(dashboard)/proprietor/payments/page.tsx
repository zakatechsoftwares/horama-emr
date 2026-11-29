"use client";
import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import Link from "next/link";
import { useSessionState } from "@/hooks/useSessionState";

interface PaymentLine {
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface PaymentRecord {
  id: string;
  receiptNo: string;
  amount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  processedBy?: {
    id: string;
    firstName: string;
    lastName: string;
    staffId: string;
    role: string;
  };
  invoice: {
    id: string;
    invoiceNo: string;
    totalAmount: number;
    paymentType: string;
    patient: {
      id: string;
      firstName: string;
      lastName: string;
      hospitalNumber: string;
    };
    lines: PaymentLine[];
  };
}

interface PaymentsResponse {
  data: PaymentRecord[];
  total: number;
  page: number;
  pages: number;
  cashiers: { id: string; firstName: string; lastName: string; staffId: string; role: string }[];
}

const METHODS = ["CASH", "BANK_TRANSFER", "POS", "PAYMENT_LINK", "CHEQUE", "WAIVED"];

const METHOD_COLORS: Record<string, { bg: string; text: string }> = {
  CASH: { bg: "rgba(34,197,94,0.12)", text: "var(--green-400)" },
  BANK_TRANSFER: { bg: "rgba(46,74,158,0.15)", text: "var(--teal-400)" },
  POS: { bg: "rgba(139,92,246,0.12)", text: "var(--violet-400)" },
  PAYMENT_LINK: { bg: "rgba(245,158,11,0.12)", text: "var(--amber-400)" },
  CHEQUE: { bg: "rgba(255,255,255,0.08)", text: "var(--text-secondary)" },
  WAIVED: { bg: "rgba(100,116,139,0.12)", text: "var(--slate-400)" },
};

const PAYMENT_TYPE_BADGE: Record<string, string> = {
  OUT_OF_POCKET: "badge-teal",
  INSURANCE: "badge-violet",
  FAMILY_DEFERRED: "badge-amber", CORPORATE_DEFERRED: "badge-amber",
};

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

export default function ProprietorPaymentsPage() {
  const qc = useQueryClient();
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [filters, setFilters] = useSessionState("filters", {
    from: monthStart,
    to: today,
    cashierId: "",
    method: "",
    patient: "",
    invoiceNo: "",
  });
  const [appliedFilters, setAppliedFilters] = useSessionState("appliedFilters", filters);
  const [page, setPage] = useSessionState("page", 1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery<PaymentsResponse>({
    queryKey: ["proprietor-payments", appliedFilters, page],
    queryFn: () => {
      const params = new URLSearchParams();
      if (appliedFilters.from) params.set("from", appliedFilters.from);
      if (appliedFilters.to) params.set("to", appliedFilters.to);
      if (appliedFilters.cashierId) params.set("cashierId", appliedFilters.cashierId);
      if (appliedFilters.method) params.set("method", appliedFilters.method);
      if (appliedFilters.patient) params.set("patient", appliedFilters.patient);
      if (appliedFilters.invoiceNo) params.set("invoiceNo", appliedFilters.invoiceNo);
      params.set("page", String(page));
      params.set("limit", "30");
      return api.get(`/payments?${params.toString()}`).then((r) => r.data);
    },
    refetchInterval: 30_000,
  });

  const handleApply = () => {
    setPage(1);
    setAppliedFilters(filters);
  };

  const handleReset = () => {
    const reset = { from: monthStart, to: today, cashierId: "", method: "", patient: "", invoiceNo: "" };
    setFilters(reset);
    setAppliedFilters(reset);
    setPage(1);
  };

  const payments = data?.data || [];
  const cashiers = data?.cashiers || [];
  const totalPages = data?.pages || 1;

  // Summary stats
  const totalAmt = payments.reduce((s, p) => s + Number(p.amount), 0);
  const byMethod = METHODS.reduce((acc, m) => {
    const sum = payments.filter(p => p.method === m).reduce((s, p) => s + Number(p.amount), 0);
    if (sum > 0) acc[m] = sum;
    return acc;
  }, {} as Record<string, number>);

  return (
    <>
      <TopBar
        title="Payments Log"
        subtitle="All hospital payment transactions with filtering"
      />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        {/* Filter Panel */}
        <div className="glass animate-fade-up" style={{ padding: "12px 16px", marginBottom: 12 }}>
          <div style={{ fontWeight: 700, fontSize: "0.8rem", marginBottom: 10, color: "var(--teal-400)" }}>
            🔍 Filters
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
            <div>
              <label className="form-label">Date From</label>
              <input
                type="date"
                className="form-control"
                value={filters.from}
                onChange={e => setFilters(f => ({ ...f, from: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label">Date To</label>
              <input
                type="date"
                className="form-control"
                value={filters.to}
                onChange={e => setFilters(f => ({ ...f, to: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label">Cashier / Staff</label>
              <SearchableSelect
                className="form-control"
                value={filters.cashierId}
                onChange={e => setFilters(f => ({ ...f, cashierId: e.target.value }))}
              >
                <option value="">All Staff</option>
                {cashiers.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.firstName} {c.lastName} ({c.role})
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Payment Method</label>
              <SearchableSelect
                className="form-control"
                value={filters.method}
                onChange={e => setFilters(f => ({ ...f, method: e.target.value }))}
              >
                <option value="">All Methods</option>
                {METHODS.map(m => (
                  <option key={m} value={m}>{m.replace(/_/g, " ")}</option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Patient Search</label>
              <input
                className="form-control"
                placeholder="Name or hospital no..."
                value={filters.patient}
                onChange={e => setFilters(f => ({ ...f, patient: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label">Invoice No.</label>
              <input
                className="form-control"
                placeholder="INV-2026-..."
                value={filters.invoiceNo}
                onChange={e => setFilters(f => ({ ...f, invoiceNo: e.target.value }))}
              />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
            <button className="btn btn-primary" onClick={handleApply}>Apply Filters</button>
            <button className="btn btn-secondary" onClick={handleReset}>Reset</button>
          </div>
        </div>

        {/* Summary Bar */}
        {payments.length > 0 && (
          <div
            className="glass animate-fade-up"
            style={{
              padding: "10px 16px",
              marginBottom: 12,
              display: "flex",
              gap: 24,
              flexWrap: "wrap",
              alignItems: "center",
              borderLeft: "4px solid var(--teal-400)",
            }}
          >
            <div>
              <div style={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", letterSpacing: "0.06em" }}>
                Showing {payments.length} of {data?.total} results
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--teal-400)" }}>{fmt(totalAmt)}</div>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>Total in current view</div>
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {Object.entries(byMethod).map(([m, amt]) => {
                const style = METHOD_COLORS[m] || { bg: "rgba(255,255,255,0.06)", text: "var(--text-secondary)" };
                return (
                  <div key={m} style={{ padding: "6px 14px", borderRadius: "var(--radius-md)", background: style.bg, border: `1px solid ${style.text}30` }}>
                    <div style={{ fontSize: "0.65rem", fontWeight: 700, color: style.text, textTransform: "uppercase" }}>
                      {m.replace(/_/g, " ")}
                    </div>
                    <div style={{ fontWeight: 700, color: style.text, fontSize: "0.9rem" }}>{fmt(amt)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </div>

        {/* Payments Table */}
        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Payment Transactions</div>
              <div className="section-subtitle">{data?.total ?? 0} records found</div>
            </div>
          </div>

          {isLoading ? (
            <div style={{ padding: "60px 0", textAlign: "center", color: "var(--text-muted)" }}>Loading payments...</div>
          ) : payments.length === 0 ? (
            <div style={{ padding: "60px 0", textAlign: "center", color: "var(--text-muted)" }}>
              <div style={{ fontSize: "2.5rem", marginBottom: 12 }}>💳</div>
              <div style={{ fontWeight: 600 }}>No payments found</div>
              <div style={{ fontSize: "0.875rem", marginTop: 6 }}>Adjust the filters and try again.</div>
            </div>
          ) : (
            <table className="emr-table">
                <thead>
                  <tr>
                    <th>Date & Time</th>
                    <th>Receipt No.</th>
                    <th>Patient</th>
                    <th>Invoice</th>
                    <th>Cashier</th>
                    <th>Method</th>
                    <th>Payment Type</th>
                    <th style={{ textAlign: "right" }}>Amount</th>
                    <th>Services (preview)</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => {
                    const methodStyle = METHOD_COLORS[p.method] || { bg: "rgba(255,255,255,0.06)", text: "var(--text-secondary)" };
                    const isExpanded = expandedId === p.id;
                    const servicesPreview = p.invoice?.lines?.map(l => l.description).join(", ") || "—";

                    return (
                      <React.Fragment key={p.id}>
                        <tr
                          style={{ cursor: "pointer" }}
                          onClick={() => setExpandedId(isExpanded ? null : p.id)}
                        >
                          <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: "0.8rem" }}>
                            <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: "0.85rem" }}>
                              {new Date(p.paidAt).toLocaleDateString("en-GB")}
                            </div>
                            <div>{new Date(p.paidAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
                          </td>
                          <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 600, fontSize: "0.82rem" }}>
                            {p.receiptNo}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>
                              {p.invoice?.patient?.firstName} {p.invoice?.patient?.lastName}
                            </div>
                            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
                              {p.invoice?.patient?.hospitalNumber}
                            </div>
                          </td>
                          <td>
                            <Link
                              href={`/proprietor/invoices/${p.invoice?.id}`}
                              className="btn btn-secondary btn-sm"
                              style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                              onClick={e => e.stopPropagation()}
                            >
                              {p.invoice?.invoiceNo}
                            </Link>
                          </td>
                          <td>
                            {p.processedBy ? (
                              <>
                                <div style={{ fontWeight: 500, fontSize: "0.85rem" }}>
                                  {p.processedBy.firstName} {p.processedBy.lastName}
                                </div>
                                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                                  {p.processedBy.role} · {p.processedBy.staffId}
                                </div>
                              </>
                            ) : (
                              <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>System</span>
                            )}
                          </td>
                          <td>
                            <span style={{
                              padding: "3px 10px",
                              borderRadius: "var(--radius-sm)",
                              background: methodStyle.bg,
                              color: methodStyle.text,
                              fontWeight: 700,
                              fontSize: "0.72rem",
                              textTransform: "uppercase",
                              whiteSpace: "nowrap",
                            }}>
                              {p.method.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td>
                            <span className={`badge ${PAYMENT_TYPE_BADGE[p.invoice?.paymentType] || "badge-slate"}`} style={{ fontSize: "0.7rem" }}>
                              {p.invoice?.paymentType?.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td style={{ textAlign: "right", fontWeight: 800, color: "var(--green-400)", fontSize: "1rem", whiteSpace: "nowrap" }}>
                            {fmt(Number(p.amount))}
                          </td>
                          <td style={{ maxWidth: 220, fontSize: "0.78rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {servicesPreview}
                          </td>
                          <td>
                            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{isExpanded ? "▲" : "▼"}</span>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr key={`${p.id}-detail`}>
                            <td colSpan={10} style={{ padding: 0, background: "rgba(46,74,158,0.04)" }}>
                              <div style={{ padding: "16px 24px" }}>
                                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                                  {/* Services billed */}
                                  <div>
                                    <div style={{ fontWeight: 700, fontSize: "0.8rem", marginBottom: 10, color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                                      Services / Items Billed
                                    </div>
                                    <div className="overflow-x-auto"><table style={{ width: "100%", fontSize: "0.82rem", borderCollapse: "collapse" }}>
                                      <thead>
                                        <tr style={{ color: "var(--text-muted)", textAlign: "left" }}>
                                          <th style={{ padding: "4px 8px", fontWeight: 600 }}>Description</th>
                                          <th style={{ padding: "4px 8px", fontWeight: 600, textAlign: "center" }}>Qty</th>
                                          <th style={{ padding: "4px 8px", fontWeight: 600, textAlign: "right" }}>Unit Price</th>
                                          <th style={{ padding: "4px 8px", fontWeight: 600, textAlign: "right" }}>Total</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {(p.invoice?.lines || []).map((l, i) => (
                                          <tr key={i} style={{ borderTop: "1px solid var(--border-color)" }}>
                                            <td style={{ padding: "4px 8px" }}>{l.description}</td>
                                            <td style={{ padding: "4px 8px", textAlign: "center" }}>{l.quantity}</td>
                                            <td style={{ padding: "4px 8px", textAlign: "right", color: "var(--text-muted)" }}>{fmt(Number(l.unitPrice))}</td>
                                            <td style={{ padding: "4px 8px", textAlign: "right", fontWeight: 600 }}>{fmt(Number(l.totalPrice))}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table></div>
                                  </div>
                                  {/* Payment details */}
                                  <div>
                                    <div style={{ fontWeight: 700, fontSize: "0.8rem", marginBottom: 10, color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                                      Payment Details
                                    </div>
                                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                      {[
                                        { label: "Receipt No.", value: p.receiptNo },
                                        { label: "Invoice Total", value: fmt(Number(p.invoice?.totalAmount)) },
                                        { label: "Amount Paid", value: fmt(Number(p.amount)) },
                                        { label: "Reference", value: p.reference || "—" },
                                        { label: "Notes", value: p.notes || "—" },
                                        { label: "Processed At", value: new Date(p.paidAt).toLocaleString("en-GB") },
                                      ].map(({ label, value }) => (
                                        <div key={label} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", padding: "4px 0", borderBottom: "1px solid var(--border-color)" }}>
                                          <span style={{ color: "var(--text-muted)" }}>{label}</span>
                                          <span style={{ fontWeight: 500 }}>{value}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ padding: "16px 24px", borderTop: "1px solid var(--border-color)", display: "flex", justifyContent: "center", gap: 8, alignItems: "center" }}>
              <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
              <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                Page {page} of {totalPages} ({data?.total} records)
              </span>
              <button className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next →</button>
            </div>
          )}
        </div>

      </div>
    </>
  );
}
