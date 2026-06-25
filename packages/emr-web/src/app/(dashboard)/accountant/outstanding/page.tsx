"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";

interface Invoice {
  id: string;
  invoiceNo: string;
  totalAmount: number;
  paidAmount: number;
  discount: number;
  netAmount: number;
  balanceDue: number;
  status: string;
  createdAt: string;
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    hospitalNumber: string;
  };
}

export default function AccountantOutstandingPage() {
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["invoices"],
    queryFn: () => api.get(`/billing/invoices?limit=100`).then((r) => r.data),
    refetchInterval: 60_000,
  });

  // Filter invoices to only those with a balance due, and optionally apply search
  const invoices: Invoice[] = data?.data || [];
  const outstanding = invoices.filter(inv =>
    inv.balanceDue > 0 && 
    ((inv.patient.firstName + ' ' + inv.patient.lastName).toLowerCase().includes(search.toLowerCase()) || 
     inv.patient.hospitalNumber.toLowerCase().includes(search.toLowerCase()) ||
     inv.invoiceNo.toLowerCase().includes(search.toLowerCase()))
  );

  const totalOutstandingAmount = outstanding.reduce((sum, inv) => sum + inv.balanceDue, 0);

  return (
    <>
      <TopBar title="Outstanding Debts" subtitle="Unpaid and part-payment invoices" />
      <div className="page-content">
        
        {/* Summary Card */}
        <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Outstanding Balance</div>
            <div style={{ fontSize: "2.5rem", fontWeight: 700, color: "var(--amber-400)" }}>
              ₦{totalOutstandingAmount.toLocaleString()}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Unpaid Invoices</div>
            <div style={{ fontSize: "2rem", fontWeight: 700 }}>{outstanding.length}</div>
          </div>
        </div>

        {/* List */}
        <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Debtors List</div>
              <div className="section-subtitle">Invoices pending full settlement</div>
            </div>
            <div>
              <input 
                type="text" 
                className="form-control" 
                placeholder="Search patient or invoice..." 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 250 }}
              />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Invoice No.</th>
                  <th>Patient</th>
                  <th>Total Amount</th>
                  <th>Paid Amount</th>
                  <th>Balance Due</th>
                  <th>Date Issued</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Loading outstanding invoices...</td></tr>
                )}
                {!isLoading && outstanding.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No outstanding invoices found.</td></tr>
                )}
                {outstanding.map((inv) => (
                  <tr key={inv.id}>
                    <td style={{ color: "var(--teal-400)", fontWeight: 600 }}>{inv.invoiceNo}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inv.patient.firstName} {inv.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.patient.hospitalNumber}</div>
                    </td>
                    <td style={{ fontWeight: 600 }}>₦{inv.netAmount.toLocaleString()}</td>
                    <td style={{ color: "var(--text-muted)" }}>₦{inv.paidAmount.toLocaleString()}</td>
                    <td style={{ fontWeight: 700, color: "var(--amber-400)" }}>₦{inv.balanceDue.toLocaleString()}</td>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(inv.createdAt).toLocaleDateString()}
                    </td>
                    <td>
                      <Link href={`/cashier/invoices/${inv.id}`} className="btn btn-secondary btn-sm">
                        View Details
                      </Link>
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
