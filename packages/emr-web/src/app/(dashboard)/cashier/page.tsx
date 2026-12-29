"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import { format } from "date-fns";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";
import { useSessionState } from "@/hooks/useSessionState";
import { matchesSearch } from "@/lib/search";
import { CLOUD } from "@/lib/hospital";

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
  patient: { id: string; firstName: string; lastName: string; hospitalNumber: string };
  isClearedToQueue?: boolean;
  isClearedForInpatient?: boolean;
  hasUnclearedAddition?: boolean;
  payments?: {method:string;amount:string|number}[];
}

const fmtNaira = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

// Recharges the wallet of the patient on an invoice, without leaving the queue —
// mirrors the deposit flow on the full Patient Wallets page, scoped to one known patient.
function RechargeWalletModal({ patient, onClose }: { patient: Invoice["patient"]; onClose: () => void }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [depositMethod, setDepositMethod] = useState<"MANUAL" | "POS" | "BANK_TRANSFER" | "PAYMENT_LINK">(CLOUD ? "MANUAL" : "POS");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dynamicAccount, setDynamicAccount] = useState<{ bankName: string; accountName: string; accountNumber: string } | null>(null);
  const [moniepointLink, setMoniepointLink] = useState("");

  const { data: balanceInfo, refetch: refetchBalance } = useQuery({
    queryKey: ["patient-wallet-balance", patient.id],
    queryFn: () => api.get(`/patient-wallet/search?q=${encodeURIComponent(patient.hospitalNumber)}`).then((r) => r.data.find((p: any) => p.id === patient.id)),
  });

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount) return;
    setSaving(true);
    setError("");
    setDynamicAccount(null);
    setMoniepointLink("");
    try {
      // Cloud: record money already received (cash, external POS or bank transfer); never call Moniepoint.
      if (depositMethod === "MANUAL" || (CLOUD && (depositMethod === "POS" || depositMethod === "BANK_TRANSFER"))) {
        if (CLOUD && depositMethod !== "MANUAL" && !reference.trim()) { setError("Enter the independently verified external transaction reference"); return; }
        await api.post(`/patient-wallet/${patient.id}/deposit`, {
          amount: parseFloat(amount),
          reference: reference || undefined,
          ...(CLOUD ? { method: depositMethod === "MANUAL" ? "CASH" : depositMethod } : {}),
          notes: CLOUD && depositMethod !== "MANUAL" ? ["Verified external " + depositMethod + " deposit", notes].filter(Boolean).join("; ") : notes || undefined,
        });
        toast.success("Deposit recorded");
        setAmount("");
        setReference("");
        setNotes("");
        refetchBalance();
        qc.invalidateQueries({ queryKey: ["patient-wallet-search"] });
      } else if (depositMethod === "POS") {
        await api.post("/payments/patient-wallet-moniepoint-pos", { patientId: patient.id, amount: parseFloat(amount) });
        toast("Deposit request pushed to Moniepoint POS Terminal. Waiting for card insert...");
      } else if (depositMethod === "BANK_TRANSFER") {
        const res = await api.post("/payments/patient-wallet-moniepoint-transfer", { patientId: patient.id, amount: parseFloat(amount) });
        setDynamicAccount({ bankName: res.data.bankName, accountName: res.data.accountName, accountNumber: res.data.accountNumber });
      } else if (depositMethod === "PAYMENT_LINK") {
        const res = await api.post("/payments/patient-wallet-moniepoint-link", { patientId: patient.id, amount: parseFloat(amount) });
        setMoniepointLink(res.data.paymentUrl);
        window.open(res.data.paymentUrl, "_blank");
      }
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to record deposit");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: 480, padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <h3 style={{ margin: 0 }}>Recharge Wallet</h3>
            <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 4 }}>
              {patient.firstName} {patient.lastName} ({patient.hospitalNumber})
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Current Balance</div>
            <div style={{ fontWeight: 800, fontSize: "1.2rem", color: "var(--green-400)" }}>{fmtNaira(balanceInfo?.walletBalance ?? 0)}</div>
          </div>
        </div>

        {error && (
          <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.85rem" }}>
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleDeposit}>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <div>
              <label className="form-label">Deposit Amount (₦) *</label>
              <input type="number" step="0.01" min="0.01" className="form-control" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 20000" required autoFocus />
            </div>
            <div>
              <label className="form-label">Deposit Method</label>
              <SearchableSelect className="form-control" value={depositMethod} onChange={(e) => setDepositMethod(e.target.value as typeof depositMethod)}>
                <option value="POS">{CLOUD ? "External POS (received)" : "💳 Moniepoint POS"}</option>
                <option value="BANK_TRANSFER">{CLOUD ? "Bank transfer (received)" : "🏦 Moniepoint Bank Transfer"}</option>
                {!CLOUD && <option value="PAYMENT_LINK">🔗 Moniepoint Payment Link</option>}
                <option value="MANUAL">{CLOUD ? "Cash already received" : "📝 Manual (Cash Already Received)"}</option>
              </SearchableSelect>
            </div>
            {(depositMethod === "MANUAL" || CLOUD) && (
              <>
                <div>
                  <label className="form-label">{CLOUD && depositMethod !== "MANUAL" ? "Verified transaction reference *" : "Reference (Optional)"}</label>
                  <input className="form-control" value={reference} onChange={(e) => setReference(e.target.value)} required={CLOUD && depositMethod !== "MANUAL"} maxLength={128} placeholder={CLOUD ? "External payment reference or cash receipt number" : "Receipt/transaction ref..."} />
                </div>
                <div style={{ gridColumn: "1 / -1" }}>
                  <label className="form-label">Notes (Optional)</label>
                  <input className="form-control" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Cash deposit at front desk" />
                </div>
              </>
            )}
          </div>

          {dynamicAccount && (
            <div style={{ padding: 16, background: "rgba(16, 185, 129, 0.1)", border: "1px solid var(--green-400)", borderRadius: "var(--radius-md)", marginBottom: 16 }}>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 8 }}>Dynamic Virtual Account Generated:</div>
              <div style={{ fontWeight: 700, fontSize: "1.2rem", letterSpacing: 2 }}>{dynamicAccount.accountNumber}</div>
              <div style={{ fontWeight: 600 }}>{dynamicAccount.bankName}</div>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>{dynamicAccount.accountName}</div>
              <div style={{ marginTop: 8, fontSize: "0.8rem", color: "var(--green-400)", fontWeight: 600 }}>Awaiting automatic bank confirmation...</div>
            </div>
          )}

          {moniepointLink && (
            <div style={{ padding: 16, background: "rgba(16, 185, 129, 0.1)", border: "1px solid var(--green-400)", borderRadius: "var(--radius-md)", marginBottom: 16 }}>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 8 }}>Payment Link Generated:</div>
              <a href={moniepointLink} target="_blank" rel="noreferrer" style={{ fontWeight: 700, color: "var(--teal-400)", wordBreak: "break-all" }}>{moniepointLink}</a>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
            <button type="submit" className="btn btn-primary" disabled={saving || !amount}>
              {saving ? "Processing..." : CLOUD ? "Record deposit" : depositMethod === "POS" ? "💳 Push to POS Terminal" : depositMethod === "BANK_TRANSFER" ? "🏦 Generate Transfer Account" : depositMethod === "PAYMENT_LINK" ? "🔗 Generate Payment Link" : "💰 Record Deposit"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CashierPage() {
  const { user } = useAuthStore();
  const isCashier = user?.role === "CASHIER";
  const [paymentTypeFilter, setPaymentTypeFilter] = useSessionState<string>("paymentTypeFilter", "");
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const { data: invoices = [], refetch } = useQuery<Invoice[]>({
    queryKey: ["cashier-invoices", paymentTypeFilter],
    queryFn: () => api.get(`/billing/cashier-invoices?status=ISSUED,PARTIAL${paymentTypeFilter ? `&paymentType=${paymentTypeFilter}` : ""}`).then((r) => r.data.data),
    refetchInterval: 20_000,
  });

  useWebSocket({ [NotificationType.INVOICE_GENERATED]: () => refetch() });

  const statusColor: Record<string, string> = { ISSUED: "badge-amber", PARTIAL: "badge-teal", PAID: "badge-green", WAIVED: "badge-slate" };

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const [activeTab, setActiveTab] = useSessionState<"PENDING" | "PARTIAL_CLEAR" | "CLEARED">("activeTab", "PENDING");
  const [showTotalOutstanding, setShowTotalOutstanding] = useState(false);
  const [rechargingPatient, setRechargingPatient] = useState<Invoice["patient"] | null>(null);

  const filteredInvoices = invoices.filter(inv => {
    return matchesSearch(searchQuery, inv.patient.firstName, inv.patient.lastName, inv.invoiceNo, inv.patient.hospitalNumber);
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
                    <td style={{ fontFamily: "monospace", fontWeight: 700, color: "var(--teal-400)" }}>{inv.invoiceNo}
                      {CLOUD&&inv.payments?.some(p=>p.method==="PAYMENT_LINK"&&Number(p.amount)<0)&&
                        <div className="badge badge-amber">Payment reversed</div>}</td>
                    <td style={{ fontSize: "0.8rem", color: "var(--teal-400)" }}>{format(new Date(inv.createdAt), "PPP p")}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inv.patient.firstName} {inv.patient.lastName}<DebtBadge patientId={inv.patient.id} /></div>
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
                        {isCashier && inv.paymentType === "OUT_OF_POCKET" && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            title="Recharge patient wallet"
                            onClick={() => setRechargingPatient(inv.patient)}
                          >
                            💰 Recharge
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>

      {rechargingPatient && (
        <RechargeWalletModal patient={rechargingPatient} onClose={() => setRechargingPatient(null)} />
      )}
    </>
  );
}
