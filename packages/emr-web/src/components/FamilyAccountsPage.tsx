"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CLOUD } from "@/lib/hospital";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useSessionState } from "@/hooks/useSessionState";
import { matchesSearch } from "@/lib/search";

interface FamilyProfile {
  id: string;
  familyName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  creditLimit: number | null;
  accountBalance: number;
  createdAt: string;
  patients: { id: string; firstName: string; lastName: string; hospitalNumber: string; }[];
}

type AccountFilter = "ALL" | "OWING" | "DEFERRED" | "DEPOSIT";

export function FamilyAccountsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const { user } = useAuthStore();
  const [depositFamily, setDepositFamily] = useState<FamilyProfile | null>(null);
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);
  const [search, setSearch] = useSessionState("search", "");
  const [filter, setFilter] = useSessionState<AccountFilter>("filter", "ALL");
  const [expandedMembers, setExpandedMembers] = useSessionState<Record<string, boolean>>("expandedMembers", {});

  useEffect(() => {
    setMounted(true);
  }, []);

  useWebSocket({
    [NotificationType.GENERAL]: (payload: any) => {
      // Auto-refresh when family deposit is received
      qc.invalidateQueries({ queryKey: ["family-profiles"] });

      // Auto-close the deposit panel if it was a family deposit
      if (payload?.title === "Family Deposit Received") {
        setDepositFamily(null);
        setDynamicAccount(null);
        setMoniepointLink("");
        setAmount("");
      }
    }
  });

  const [payMethod, setPayMethod] = useState("CASH");
  const [externalReference,setExternalReference]=useState("");
  const [moniepointLink, setMoniepointLink] = useState("");
  const [dynamicAccount, setDynamicAccount] = useState<{ bankName: string; accountName: string; accountNumber: string, transactionRef?: string } | null>(null);

  const { data: families = [], refetch } = useQuery<FamilyProfile[]>({
    queryKey: ["family-profiles"],
    queryFn: () => api.get("/family").then((r) => r.data),
  });

  const filteredFamilies = families.filter((f) => {
    const balance = Number(f.accountBalance);
    if (filter === "OWING" && !(balance < 0)) return false;
    if (filter === "DEFERRED" && !f.creditLimit) return false;
    if (filter === "DEPOSIT" && f.creditLimit) return false;

    if (!search.trim()) return true;
    const matchesFamily = matchesSearch(search, f.familyName, f.contactPhone, f.contactEmail);
    const matchesMember = f.patients?.some((p) => matchesSearch(search, p.firstName, p.lastName, p.hospitalNumber));
    return matchesFamily || matchesMember;
  });

  const openDeposit = (f: FamilyProfile) => {
    setDepositFamily(f);
    setExternalReference("");
    if(CLOUD) setPayMethod("CASH");
    setAmount("");
    setError("");
    setMoniepointLink("");
    setDynamicAccount(null);
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositFamily) return;
    setError("");
    setSaving(true);
    setMoniepointLink("");
    setDynamicAccount(null);

    try {
      if (payMethod === "CASH" || (CLOUD && ["POS","BANK_TRANSFER"].includes(payMethod))) {
        if(CLOUD&&payMethod!=="CASH"&&!externalReference.trim()){setError("Enter the independently verified transaction reference");return;}
        await api.post(`/family/${depositFamily.id}/deposit`, {
          amount: parseFloat(amount),
          method: CLOUD ? payMethod : "CASH",
          reference: CLOUD && payMethod!=="CASH" ? externalReference.trim() : `CASH-${Date.now()}`,
          notes: CLOUD && payMethod!=="CASH" ? "Verified external "+payMethod+" deposit" : "Cash Deposit",
        });
        toast.success(CLOUD ? "Deposit recorded successfully" : "Cash deposit recorded successfully");
        qc.invalidateQueries({ queryKey: ["family-profiles"] });
        setDepositFamily(null);
      } else if (payMethod === "POS") {
        await api.post("/payments/family-moniepoint-pos", {
          familyProfileId: depositFamily.id,
          amount: parseFloat(amount),
        });
        toast("Deposit request pushed to Moniepoint POS Terminal. Waiting for card insert...");

        // Wait and refetch
        setTimeout(() => {
          qc.invalidateQueries({ queryKey: ["family-profiles"] });
          setDepositFamily(null);
        }, 6000);
      } else if (payMethod === "BANK_TRANSFER") {
        const res = await api.post("/payments/family-moniepoint-transfer", {
          familyProfileId: depositFamily.id,
          amount: parseFloat(amount),
        });
        setDynamicAccount({
          bankName: res.data.bankName,
          accountName: res.data.accountName,
          accountNumber: res.data.accountNumber,
          transactionRef: res.data.transactionRef
        });
      } else if (payMethod === "PAYMENT_LINK") {
        const res = await api.post("/payments/family-moniepoint-link", {
          familyProfileId: depositFamily.id,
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

  const removeMember = async (familyId: string, patientId: string, patientName: string) => {
    if (!window.confirm(`Are you sure you want to remove ${patientName} from this family account? They will be reverted to Out of Pocket billing.`)) return;
    try {
      await api.delete(`/family/${familyId}/members/${patientId}`);
      qc.invalidateQueries({ queryKey: ["family-profiles"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to remove member");
    }
  };

  const deleteFamily = async (familyId: string, familyName: string) => {
    if (!window.confirm(`Are you sure you want to delete the Family Profile "${familyName}"? This action cannot be undone.`)) return;
    try {
      await api.delete(`/family/${familyId}`);
      qc.invalidateQueries({ queryKey: ["family-profiles"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete family");
    }
  };

  const depositModal = depositFamily && (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>💰 Deposit to {depositFamily.familyName} Account</h3>
          <button className="btn-icon" onClick={() => setDepositFamily(null)}>×</button>
        </div>
        <div style={{ padding: "20px 24px" }}>
          {error && (
            <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.85rem" }}>
              ⚠️ {error}
            </div>
          )}
          <form onSubmit={handleDeposit}>
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 16, marginBottom: 20 }}>
              <div>
                <label className="form-label">Deposit Amount (₦) *</label>
                <input type="number" step="0.01" className="form-control" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" required />
              </div>
              <div>
                <label className="form-label">Deposit Method</label>
                <SearchableSelect className="form-control" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="CASH">💵 Cash</option>
                  <option value="POS">{CLOUD ? "External POS (received)" : "💳 Moniepoint POS"}</option>
                  <option value="BANK_TRANSFER">{CLOUD ? "Bank transfer (received)" : "🏦 Moniepoint Bank Transfer"}</option>
                  {!CLOUD && <option value="PAYMENT_LINK">🔗 Moniepoint Payment Link</option>}
                </SearchableSelect>
                {CLOUD && payMethod!=="CASH" && <><label className="form-label">Verified transaction reference</label><input className="form-control" value={externalReference} onChange={e=>setExternalReference(e.target.value)} required maxLength={128}/></>}
              </div>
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
                {saving ? "Processing..." : CLOUD ? "Record verified deposit" : payMethod === "CASH" ? "💵 Record Cash Deposit" : payMethod === "POS" ? "💳 Push to POS Terminal" : payMethod === "BANK_TRANSFER" ? "🏦 Generate Transfer Account" : "🔗 Generate Payment Link"}
              </button>
              {!CLOUD && <button type="button" className="btn btn-primary" style={{ background: "var(--green-600)", borderColor: "var(--green-500)" }} onClick={async () => {
                if (!depositFamily?.contactPhone) {
                  toast("Family does not have a contact phone number registered.");
                  return;
                }
                if (!amount) {
                  toast.error("Please enter a deposit amount first.");
                  return;
                }
                setSaving(true);
                try {
                  await api.post("/payments/send-family-whatsapp-link", {
                    familyProfileId: depositFamily.id,
                    amount: parseFloat(amount),
                    phone: depositFamily.contactPhone
                  });
                  toast.success("Payment link sent successfully via WhatsApp!");
                } catch (e: any) {
                  toast.error("Failed to send WhatsApp link: " + (e.response?.data?.error || e.message));
                } finally {
                  setSaving(false);
                }
              }} disabled={saving || !amount}>
                {saving ? "Sending..." : "💬 Send Link via WhatsApp"}
              </button>}
              <button type="button" className="btn btn-secondary" onClick={() => setDepositFamily(null)}>Cancel</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <TopBar title="Family Accounts" subtitle="Manage deposits for family accounts" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div className="section-title">Family Accounts</div>
              <div className="section-subtitle">Current balances and deposits</div>
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                className="form-control"
                placeholder="Search family, member, phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 240 }}
              />
              <SearchableSelect className="form-control" value={filter} onChange={(e) => setFilter(e.target.value as AccountFilter)} style={{ minWidth: 170 }}>
                <option value="ALL">All Accounts</option>
                <option value="OWING">Owing Balance</option>
                <option value="DEFERRED">Deferred (Credit)</option>
                <option value="DEPOSIT">Prepaid (Deposit)</option>
              </SearchableSelect>
              <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
            </div>
          </div>
        </div>
        </div>
        <div className="table-scroll-container animate-fade-up">
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Family Name</th>
                  <th>Contact Info</th>
                  <th>Credit Limit</th>
                  <th>Amount Owed</th>
                  <th>Amount Remaining</th>
                  <th>Members</th>
                  {(user?.role === "CASHIER" || user?.role === "PROPRIETOR" || user?.role === "ACCOUNTANT") && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredFamilies.length === 0 && (
                  <tr>
                    <td colSpan={(user?.role === "CASHIER" || user?.role === "PROPRIETOR" || user?.role === "ACCOUNTANT") ? 7 : 6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      {families.length === 0 ? "No family profiles registered yet." : "No family profiles match your search/filter."}
                    </td>
                  </tr>
                )}
                {filteredFamilies.map((f) => {
                  const balance = Number(f.accountBalance);
                  const owed = balance < 0 ? Math.abs(balance) : 0;
                  const remaining = balance > 0 ? balance : 0;
                  const memberCount = f.patients?.length || 0;
                  const isExpanded = !!expandedMembers[f.id];
                  return (
                  <tr key={f.id}>
                    <td style={{ fontWeight: 600 }}>{f.familyName}</td>
                    <td style={{ fontFamily: "monospace", color: "var(--text-secondary)" }}>
                      {f.contactPhone || <span style={{ color: "var(--text-muted)" }}>—</span>}
                      {f.contactEmail && <div>{f.contactEmail}</div>}
                    </td>
                    <td style={{ color: f.creditLimit ? "var(--teal-400)" : "var(--text-muted)" }}>
                      {f.creditLimit ? `₦${f.creditLimit.toLocaleString()}` : "No Limit"}
                    </td>
                    <td style={{ fontWeight: 700, fontSize: "1.05rem", color: owed > 0 ? "var(--red-400)" : "var(--text-muted)" }}>
                      {owed > 0 ? `⚠️ ₦${owed.toLocaleString()}` : "₦0"}
                    </td>
                    <td style={{ fontWeight: 700, fontSize: "1.05rem", color: remaining > 0 ? "var(--green-400)" : "var(--text-muted)" }}>
                      {remaining > 0 ? `₦${remaining.toLocaleString()}` : "₦0"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: "0.8rem" }}
                        onClick={() => setExpandedMembers((p) => ({ ...p, [f.id]: !p[f.id] }))}
                      >
                        {memberCount} member{memberCount === 1 ? "" : "s"} {isExpanded ? "▲" : "▼"}
                      </button>
                      {isExpanded && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                          {memberCount === 0 && <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No members</span>}
                          {f.patients?.map(p => (
                            <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "rgba(255,255,255,0.03)", padding: "4px 8px", borderRadius: 4, fontSize: "0.85rem" }}>
                              <span>{p.firstName} {p.lastName} <span style={{ color: "var(--text-muted)" }}>({p.hospitalNumber})</span></span>
                              {user?.role === "PROPRIETOR" && (
                                <button className="btn btn-secondary btn-sm" style={{ padding: "2px 6px", fontSize: "0.7rem", color: "var(--red-400)", minWidth: 0 }} onClick={() => removeMember(f.id, p.id, `${p.firstName} ${p.lastName}`)}>✕</button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    {(user?.role === "CASHIER" || user?.role === "PROPRIETOR" || user?.role === "ACCOUNTANT") && (
                      <td>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {user?.role === "CASHIER" && (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => openDeposit(f)}>
                                Deposit Funds
                              </button>
                              <button className="btn btn-secondary btn-sm" onClick={() => router.push(`/cashier/family/${f.id}`)}>
                                View Details
                              </button>
                            </>
                          )}
                          {user?.role === "ACCOUNTANT" && (
                            <button className="btn btn-secondary btn-sm" onClick={() => router.push(`/accountant/family/${f.id}`)}>
                              View Details
                            </button>
                          )}
                          {user?.role === "PROPRIETOR" && (
                            <button className="btn btn-secondary btn-sm" style={{ borderColor: "rgba(239,68,68,0.3)", color: "var(--red-400)" }} onClick={() => deleteFamily(f.id, f.familyName)}>
                              Delete Family
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
        </div>
      </div>
      {mounted && depositModal && createPortal(depositModal, document.body)}
    </>
  );
}

