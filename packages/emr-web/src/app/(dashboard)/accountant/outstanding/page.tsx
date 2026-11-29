"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import toast from "react-hot-toast";
import { useSessionState } from "@/hooks/useSessionState";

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
  const [search, setSearch] = useSessionState("search", "");
  const [activeHistoryInvoice, setActiveHistoryInvoice] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["invoices"],
    queryFn: () => api.get(`/billing/invoices?limit=100`).then((r) => r.data),
    refetchInterval: 60_000,
  });

  // Filter invoices to only those with a balance due, and optionally apply search
  const invoices: Invoice[] = data?.data || [];
  const outstanding = invoices.filter(inv =>
    Number(inv.balanceDue) > 0 && 
    ((inv.patient.firstName + ' ' + inv.patient.lastName).toLowerCase().includes(search.toLowerCase()) || 
     inv.patient.hospitalNumber.toLowerCase().includes(search.toLowerCase()) ||
     inv.invoiceNo.toLowerCase().includes(search.toLowerCase()))
  );

  const totalOutstandingAmount = outstanding.reduce((sum, inv) => sum + Number(inv.balanceDue), 0);

  return (
    <>
      <TopBar title="Outstanding Debts" subtitle="Unpaid and part-payment invoices" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        {/* Summary Card */}
        <div className="glass animate-fade-up" style={{ padding: "14px 20px", marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 4 }}>Total Outstanding Balance</div>
            <div style={{ fontSize: "1.9rem", fontWeight: 700, color: "var(--amber-400)" }}>
              ₦{totalOutstandingAmount.toLocaleString()}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 4 }}>Total Unpaid Invoices</div>
            <div style={{ fontSize: "1.5rem", fontWeight: 700 }}>{outstanding.length}</div>
          </div>
        </div>
        </div>

          <div style={{ display: "flex", gap: 12, alignItems: "center", background: "rgba(255,255,255,0.02)", padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.05)" }}>
            <div style={{ flex: 1 }}>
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

        {/* List */}
        <div className="table-scroll-container animate-fade-up">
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
                {outstanding.length === 0 && !isLoading && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No outstanding debts matching your criteria.</td></tr>
                )}
                {outstanding.map(inv => (
                  <tr key={inv.id}>
                    <td style={{ fontWeight: 600 }}>{inv.invoiceNo}</td>
                    <td>
                      <Link href={`/accountant/patients/${inv.patient.id}`} style={{ fontWeight: 600, color: "var(--teal-400)" }}>
                        {inv.patient.firstName} {inv.patient.lastName}
                      </Link>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.patient.hospitalNumber}</div>
                    </td>
                    <td>₦{Number(inv.totalAmount).toLocaleString()}</td>
                    <td>₦{Number(inv.paidAmount).toLocaleString()}</td>
                    <td style={{ fontWeight: 700, color: "var(--amber-400)" }}>₦{Number(inv.balanceDue).toLocaleString()}</td>
                    <td>{new Date(inv.createdAt).toLocaleDateString()}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Link href={`/accountant/invoices/${inv.id}`} className="btn btn-secondary" style={{ padding: "4px 8px", fontSize: "0.75rem" }}>
                          View
                        </Link>
                        <button 
                          className="btn btn-primary" 
                          style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          onClick={async (e) => {
                            e.currentTarget.disabled = true;
                            e.currentTarget.textContent = "Sending...";
                            try {
                              const res = await api.post(`/billing/invoices/${inv.id}/remind`);
                              toast.success("Reminders sent successfully!\n" + JSON.stringify(res.data.results));
                            } catch (err: any) {
                              toast.error(err.response?.data?.error || "Failed to send reminder");
                            } finally {
                              e.currentTarget.disabled = false;
                              e.currentTarget.textContent = "Send Reminder";
                            }
                          }}
                        >
                          Send Reminder
                        </button>
                        <button 
                          className="btn btn-secondary" 
                          style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          onClick={() => setActiveHistoryInvoice(inv.id)}
                        >
                          History
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>

      {activeHistoryInvoice && (
        <ReminderHistoryModal 
          invoiceId={activeHistoryInvoice} 
          onClose={() => setActiveHistoryInvoice(null)} 
        />
      )}
    </>
  );
}

function ReminderHistoryModal({ invoiceId, onClose }: { invoiceId: string, onClose: () => void }) {
  const { data: logs, isLoading } = useQuery({
    queryKey: ["reminder-history", invoiceId],
    queryFn: () => api.get(`/billing/invoices/${invoiceId}/reminders`).then(r => r.data)
  });

  return (
    <div className="modal-overlay">
      <div className="modal-content animate-zoom-in" style={{ maxWidth: 600, padding: 32 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <h2 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text-primary)" }}>Reminder History</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "1.5rem" }}>&times;</button>
        </div>
        {isLoading ? (
          <div style={{ textAlign: "center", padding: 20 }}>Loading history...</div>
        ) : (logs || []).length === 0 ? (
          <div style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>No reminders sent yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, maxHeight: 400, overflowY: "auto" }}>
            {logs.map((log: any) => (
              <div key={log.id} style={{ padding: 16, border: "1px solid var(--border-color)", borderRadius: 8, background: "rgba(255,255,255,0.02)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--teal-400)" }}>{log.method}</span>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{new Date(log.sentAt).toLocaleString()}</span>
                </div>
                <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: 8 }}>
                  {log.message}
                </div>
                <span className={`badge ${log.status === 'SUCCESS' ? 'badge-green' : 'badge-red'}`}>{log.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
