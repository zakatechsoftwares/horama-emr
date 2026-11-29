"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useSessionState } from "@/hooks/useSessionState";

interface Invoice {
  id: string;
  invoiceNo: string;
  totalAmount: number;
  netAmount: number;
  paidAmount: number;
  balanceDue: number;
  discount: number;
  status: string;
  paymentType: string;
  createdAt: string;
  paidAt: string | null;
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    hospitalNumber: string;
    paymentType: string;
  };
  lines: { description: string; totalPrice: number }[];
}

const STATUS_COLOR: Record<string, string> = {
  PAID: "badge-green",
  PARTIAL: "badge-teal",
  ISSUED: "badge-amber",
  WAIVED: "badge-slate",
  CANCELLED: "badge-red",
};

const PAYMENT_TYPE_COLOR: Record<string, string> = {
  OUT_OF_POCKET: "badge-teal",
  INSURANCE: "badge-violet",
  FAMILY_DEFERRED: "badge-amber", CORPORATE_DEFERRED: "badge-amber",
};

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

export default function AccountantInvoicesPage() {
  const [status, setStatus] = useSessionState("status", "");
  const [paymentType, setPaymentType] = useSessionState("paymentType", "");
  const [startDate, setStartDate] = useSessionState("startDate", "");
  const [endDate, setEndDate] = useSessionState("endDate", "");
  const [page, setPage] = useSessionState("page", 1);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["accountant-invoices", status, paymentType, startDate, endDate, page],
    queryFn: () => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (paymentType) params.set("paymentType", paymentType);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      params.set("page", String(page));
      params.set("limit", "25");
      return api.get(`/billing/invoices?${params.toString()}`).then((r) => r.data);
    },
  });

  const invoices: Invoice[] = data?.data || [];
  const total: number = data?.total || 0;
  const pages = Math.ceil(total / 25);

  return (
    <>
      <TopBar title="All Invoices" subtitle="Browse, filter, and manage all hospital invoices" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        {/* Filters */}
        <div className="glass animate-fade-up" style={{ padding: "16px 24px", marginBottom: 20, display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label className="form-label">Status</label>
            <SearchableSelect className="form-control" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All Statuses</option>
              {["ISSUED", "PARTIAL", "PAID", "WAIVED", "CANCELLED"].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Payment Type</label>
            <SearchableSelect className="form-control" value={paymentType} onChange={(e) => { setPaymentType(e.target.value); setPage(1); }}>
              <option value="">All Types</option>
              <option value="OUT_OF_POCKET">Out of Pocket</option>
              <option value="INSURANCE">Insurance / HMO</option>
              <option value="FAMILY_DEFERRED">Family Deferred</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">From</label>
            <input type="date" className="form-control" value={startDate} onChange={(e) => { setStartDate(e.target.value); setPage(1); }} />
          </div>
          <div>
            <label className="form-label">To</label>
            <input type="date" className="form-control" value={endDate} onChange={(e) => { setEndDate(e.target.value); setPage(1); }} />
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
        </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Invoice Register</div>
              <div className="section-subtitle">{total} total invoices</div>
            </div>
          </div>

          {isLoading ? (
            <div style={{ padding: "60px 0", textAlign: "center", color: "var(--text-muted)" }}>Loading invoices...</div>
          ) : invoices.length === 0 ? (
            <div style={{ padding: "60px 0", textAlign: "center", color: "var(--text-muted)" }}>
              <div style={{ fontSize: "2.5rem", marginBottom: 12 }}>🧾</div>
              <div style={{ fontWeight: 600 }}>No invoices found</div>
            </div>
          ) : (
            <table className="emr-table">
              <thead>
                  <tr>
                    <th>Invoice No.</th>
                    <th>Date</th>
                    <th>Patient</th>
                    <th>Payment Type</th>
                    <th style={{ textAlign: "right" }}>Total</th>
                    <th style={{ textAlign: "right" }}>Discount</th>
                    <th style={{ textAlign: "right" }}>Paid</th>
                    <th style={{ textAlign: "right" }}>Balance</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 600, fontSize: "0.82rem" }}>
                        {inv.invoiceNo}
                      </td>
                      <td style={{ fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                        {new Date(inv.createdAt).toLocaleDateString("en-GB")}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>
                          {inv.patient.firstName} {inv.patient.lastName}
                        </div>
                        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
                          {inv.patient.hospitalNumber}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${PAYMENT_TYPE_COLOR[inv.paymentType] || "badge-slate"}`} style={{ fontSize: "0.68rem" }}>
                          {inv.paymentType.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{fmt(inv.totalAmount)}</td>
                      <td style={{ textAlign: "right", color: inv.discount > 0 ? "var(--amber-400)" : "var(--text-muted)" }}>
                        {inv.discount > 0 ? fmt(inv.discount) : "—"}
                      </td>
                      <td style={{ textAlign: "right", color: "var(--green-400)", fontWeight: 600 }}>{fmt(inv.paidAmount)}</td>
                      <td style={{ textAlign: "right", fontWeight: 700, color: inv.balanceDue > 0 ? "var(--red-400)" : "var(--green-400)" }}>
                        {fmt(inv.balanceDue)}
                      </td>
                      <td>
                        <span className={`badge ${STATUS_COLOR[inv.status] || "badge-slate"}`}>
                          {inv.status}
                        </span>
                      </td>
                      <td>
                        <Link href={`/accountant/invoices/${inv.id}`} className="btn btn-secondary btn-sm">
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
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
