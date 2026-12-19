"use client";
import { Fragment, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CLOUD } from "@/lib/hospital";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { InvoiceBreakdown, toLedgerRows } from "@/components/InvoiceLedger";

interface WalletPatient {
  id: string;
  firstName: string;
  lastName: string;
  hospitalNumber: string;
  walletBalance: number;
  phone: string | null;
  email: string | null;
}

interface WalletTransaction {
  id: string;
  amount: number;
  type: "DEPOSIT" | "DEDUCTION" | "REFUND";
  reference: string | null;
  notes: string | null;
  createdAt: string;
  processedBy?: { firstName: string; lastName: string } | null;
}

const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

export function PatientWalletsPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const [search, setSearch] = useState("");
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  // Opened from an invoice's "Deposit to wallet" link (?q=<hospital number>): start
  // with that patient searched for.
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("q");
      if (q) setSearch(q);
    } catch {}
  }, []);
  const [selected, setSelected] = useState<WalletPatient | null>(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [depositMethod, setDepositMethod] = useState<"MANUAL" | "POS" | "BANK_TRANSFER" | "PAYMENT_LINK">(CLOUD ? "MANUAL" : "POS");
  const [moniepointLink, setMoniepointLink] = useState("");
  const [dynamicAccount, setDynamicAccount] = useState<{ bankName: string; accountName: string; accountNumber: string } | null>(null);
  const [sendingWhatsapp, setSendingWhatsapp] = useState(false);

  const [refundAmount, setRefundAmount] = useState("");
  const [refundReference, setRefundReference] = useState("");
  const [refundNotes, setRefundNotes] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState("");

  const canDeposit = user?.role === "CASHIER";

  useWebSocket({
    [NotificationType.GENERAL]: (payload: any) => {
      if (payload?.title === "Patient Wallet Deposit Received") {
        qc.invalidateQueries({ queryKey: ["patient-wallet-search"] });
        if (selected) {
          qc.invalidateQueries({ queryKey: ["patient-wallet-transactions", selected.id] });
          api.get(`/patient-wallet/search?q=${encodeURIComponent(selected.hospitalNumber)}`).then((r) => {
            const match = (r.data as WalletPatient[]).find((p) => p.id === selected.id);
            if (match) setSelected(match);
          });
        }
        setMoniepointLink("");
        setDynamicAccount(null);
        setAmount("");
      }
    },
  });

  const { data: results = [], isFetching } = useQuery<WalletPatient[]>({
    queryKey: ["patient-wallet-search", search],
    queryFn: () => api.get(`/patient-wallet/search?q=${encodeURIComponent(search)}`).then((r) => r.data),
    enabled: search.trim().length >= 2,
  });

  const { data: transactions = [], refetch: refetchTransactions } = useQuery<WalletTransaction[]>({
    queryKey: ["patient-wallet-transactions", selected?.id],
    queryFn: () => api.get(`/patient-wallet/${selected!.id}/transactions`).then((r) => r.data),
    enabled: !!selected,
  });

  const selectPatient = (p: WalletPatient) => {
    setSelected(p);
    setAmount("");
    setReference("");
    setNotes("");
    setError("");
    setMoniepointLink("");
    setDynamicAccount(null);
    setRefundAmount("");
    setRefundReference("");
    setRefundNotes("");
    setRefundError("");
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !refundAmount) return;
    if(CLOUD&&!refundReference.trim()){setRefundError("Enter the unique receipt reference for cash already returned.");return;}
    const amt = parseFloat(refundAmount);
    if (amt > Number(selected.walletBalance)) {
      setRefundError("Refund amount exceeds the patient's wallet balance");
      return;
    }
    if (!window.confirm(CLOUD ? `Confirm that ${fmt(amt)} in cash has already been returned to ${selected.firstName} ${selected.lastName}. This records the refund only; it does not transfer money.` : `Refund ${fmt(amt)} to ${selected.firstName} ${selected.lastName}? This reduces their wallet balance.`)) return;

    setRefunding(true);
    setRefundError("");
    try {
      const { data } = await api.post(`/patient-wallet/${selected.id}/refund`, {
        amount: amt,
        reference: refundReference || undefined,
        ...(CLOUD?{cashReturned:true}:{}),
        notes: refundNotes || undefined,
      });
      toast.success("Refund recorded");
      setSelected((prev) => (prev ? { ...prev, walletBalance: data.patient.walletBalance } : prev));
      setRefundAmount("");
      setRefundReference("");
      setRefundNotes("");
      refetchTransactions();
      qc.invalidateQueries({ queryKey: ["patient-wallet-search"] });
    } catch (err: any) {
      setRefundError(err.response?.data?.error || "Failed to record refund");
    } finally {
      setRefunding(false);
    }
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !amount) return;
    setSaving(true);
    setError("");
    setMoniepointLink("");
    setDynamicAccount(null);
    try {
      if (depositMethod === "MANUAL" || (CLOUD && ["POS","BANK_TRANSFER"].includes(depositMethod))) {
        if (CLOUD && depositMethod !== "MANUAL" && !reference.trim()) { setError("Enter the independently verified external transaction reference"); return; }
        const { data } = await api.post(`/patient-wallet/${selected.id}/deposit`, {
          amount: parseFloat(amount),
          reference: reference || undefined,
          ...(CLOUD ? {method:depositMethod === "MANUAL" ? "CASH" : depositMethod} : {}),
          notes: CLOUD && depositMethod !== "MANUAL" ? [ "Verified external "+depositMethod+" deposit",notes ].filter(Boolean).join("; ") : notes || undefined,
        });
        toast.success("Deposit recorded");
        setSelected((prev) => (prev ? { ...prev, walletBalance: data.patient.walletBalance } : prev));
        setAmount("");
        setReference("");
        setNotes("");
        refetchTransactions();
        qc.invalidateQueries({ queryKey: ["patient-wallet-search"] });
      } else if (depositMethod === "POS") {
        await api.post("/payments/patient-wallet-moniepoint-pos", {
          patientId: selected.id,
          amount: parseFloat(amount),
        });
        toast("Deposit request pushed to Moniepoint POS Terminal. Waiting for card insert...");
      } else if (depositMethod === "BANK_TRANSFER") {
        const res = await api.post("/payments/patient-wallet-moniepoint-transfer", {
          patientId: selected.id,
          amount: parseFloat(amount),
        });
        setDynamicAccount({
          bankName: res.data.bankName,
          accountName: res.data.accountName,
          accountNumber: res.data.accountNumber,
        });
      } else if (depositMethod === "PAYMENT_LINK") {
        const res = await api.post("/payments/patient-wallet-moniepoint-link", {
          patientId: selected.id,
          amount: parseFloat(amount),
        });
        setMoniepointLink(res.data.paymentUrl);
        window.open(res.data.paymentUrl, "_blank");
      }
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to record deposit");
    } finally {
      setSaving(false);
    }
  };

  const handleSendWhatsapp = async () => {
    if (!selected) return;
    if (!selected.phone) {
      toast("Patient does not have a phone number registered.");
      return;
    }
    if (!amount) {
      toast.error("Please enter a deposit amount first.");
      return;
    }
    setSendingWhatsapp(true);
    try {
      await api.post("/payments/send-patient-wallet-whatsapp-link", {
        patientId: selected.id,
        amount: parseFloat(amount),
        phone: selected.phone,
      });
      toast.success("Payment link sent successfully via WhatsApp!");
    } catch (err: any) {
      toast.error("Failed to send WhatsApp link: " + (err.response?.data?.error || err.message));
    } finally {
      setSendingWhatsapp(false);
    }
  };

  return (
    <>
      <TopBar title="Patient Wallets" subtitle="Pre-paid balances for out-of-pocket patients" />
      <div className="page-content">
        <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20 }}>
          <label className="form-label">Search Patient</label>
          <input
            type="text"
            className="form-control"
            placeholder="Search by name or hospital number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search.trim().length >= 2 && (
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflowY: "auto" }}>
              {isFetching && <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Searching...</div>}
              {!isFetching && results.length === 0 && (
                <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No out-of-pocket patients match your search.</div>
              )}
              {results.map((p) => (
                <div
                  key={p.id}
                  onClick={() => selectPatient(p)}
                  className="hover-bg"
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 12, border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", cursor: "pointer" }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{p.hospitalNumber}</div>
                  </div>
                  <div style={{ fontWeight: 700, color: "var(--green-400)" }}>{fmt(p.walletBalance)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {selected && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{selected.firstName} {selected.lastName}</div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{selected.hospitalNumber}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Wallet Balance</div>
                <div style={{ fontWeight: 800, fontSize: "1.4rem", color: "var(--green-400)" }}>{fmt(selected.walletBalance)}</div>
              </div>
            </div>

            {canDeposit && (
              <form onSubmit={handleDeposit} style={{ marginBottom: 24, paddingBottom: 24, borderBottom: "1px solid var(--border-color)" }}>
                {error && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.85rem" }}>
                    ⚠️ {error}
                  </div>
                )}
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Deposit Amount (₦) *</label>
                    <input type="number" step="0.01" min="0.01" className="form-control" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 20000" required />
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
                        <label className="form-label">{CLOUD && depositMethod!=="MANUAL" ? "Verified transaction reference *" : "Reference (Optional)"}</label>
                        <input className="form-control" value={reference} onChange={(e) => setReference(e.target.value)} required={CLOUD && depositMethod!=="MANUAL"} maxLength={128} placeholder={CLOUD ? "External payment reference or cash receipt" : "Receipt/transaction ref..."} />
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
                    <div style={{ fontWeight: 700, fontSize: "1.2rem", color: "var(--text-primary)", letterSpacing: 2 }}>{dynamicAccount.accountNumber}</div>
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

                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <button type="submit" className="btn btn-primary" disabled={saving || !amount}>
                    {saving ? "Processing..." : CLOUD ? "Record deposit" : depositMethod === "POS" ? "💳 Push to POS Terminal" : depositMethod === "BANK_TRANSFER" ? "🏦 Generate Transfer Account" : depositMethod === "PAYMENT_LINK" ? "🔗 Generate Payment Link" : "💰 Record Deposit"}
                  </button>
                  {!CLOUD && depositMethod === "PAYMENT_LINK" && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ background: "var(--green-600)", borderColor: "var(--green-500)" }}
                      onClick={handleSendWhatsapp}
                      disabled={sendingWhatsapp || !amount}
                    >
                      {sendingWhatsapp ? "Sending..." : "💬 Send Link via WhatsApp"}
                    </button>
                  )}
                </div>
              </form>
            )}

            {canDeposit && (
              <form onSubmit={handleRefund} style={{ marginBottom: 24, paddingBottom: 24, borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-title" style={{ marginBottom: 12 }}>Refund to Patient</div>
                {refundError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.85rem" }}>
                    ⚠️ {refundError}
                  </div>
                )}
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Refund Amount (₦) *</label>
                    <input type="number" step="0.01" min="0.01" max={Number(selected.walletBalance)} className="form-control" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} placeholder="e.g. 5000" required />
                  </div>
                  <div>
                    <label className="form-label">Reference (Optional)</label>
                    <input className="form-control" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} required={CLOUD} maxLength={CLOUD?128:undefined} placeholder={CLOUD?"Unique cash refund receipt (required)":"Receipt/transaction ref..."} />
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label">Notes (Optional)</label>
                    <input className="form-control" value={refundNotes} onChange={(e) => setRefundNotes(e.target.value)} placeholder="e.g. Patient no longer needs the pre-paid service" />
                  </div>
                </div>
                <button type="submit" className="btn btn-secondary" style={{ color: "var(--red-400)", borderColor: "var(--red-400)" }} disabled={refunding || !refundAmount || (CLOUD&&!refundReference.trim())}>
                  {refunding ? "Processing..." : CLOUD ? "Record cash already refunded" : "↩️ Refund to Patient"}
                </button>
              </form>
            )}

            <div className="section-title" style={{ marginBottom: 12 }}>Transaction History</div>
            {transactions.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", textAlign: "center", padding: "16px 0" }}>No transactions yet.</div>
            ) : (
              <div className="overflow-x-auto"><table className="emr-table">
                <thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Reference</th><th>Notes</th><th>By</th></tr></thead>
                <tbody>
                  {/* Every deduction against the same invoice is one row (see InvoiceLedger). */}
                  {toLedgerRows(transactions).map((t) => {
                    const expandable = !!t.invoiceId;
                    const expanded = expandedRow === t.key;
                    return (
                      <Fragment key={t.key}>
                        <tr
                          className={expandable ? "hover-bg" : undefined}
                          style={expandable ? { cursor: "pointer" } : undefined}
                          onClick={expandable ? () => setExpandedRow(expanded ? null : t.key) : undefined}
                        >
                          <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>{new Date(t.createdAt).toLocaleString("en-GB")}</td>
                          <td><span className={`badge ${t.type === "DEPOSIT" ? "badge-green" : t.type === "REFUND" ? "badge-red" : "badge-amber"}`}>{t.type}</span></td>
                          <td style={{ fontWeight: 700, color: t.type === "DEPOSIT" ? "var(--green-400)" : "var(--red-400)" }}>
                            {t.type === "DEPOSIT" ? "+" : "-"}{fmt(t.amount)}
                          </td>
                          <td style={{ fontFamily: "monospace", fontSize: "0.8rem" }}>{t.invoiceId ? (t.notes || "").replace(/^Invoice /, "") : t.parts[0].reference || "—"}</td>
                          <td style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                            {t.invoiceId ? "Payment for invoice" : t.notes || "—"}
                            {expandable && <span style={{ marginLeft: 8, fontSize: "0.72rem", color: "var(--teal-400)" }}>{expanded ? "▲ hide breakdown" : "▼ view breakdown"}</span>}
                          </td>
                          <td style={{ fontSize: "0.85rem" }}>{t.processedBy === "System" ? "—" : t.processedBy}</td>
                        </tr>
                        {expanded && expandable && (
                          <tr>
                            <td colSpan={6} style={{ background: "rgba(255,255,255,0.02)" }}>
                              <InvoiceBreakdown invoiceId={t.invoiceId as string} parts={t.parts} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table></div>
            )}
          </div>
        )}
      </div>
    </>
  );
}


