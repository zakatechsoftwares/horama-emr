"use client";
import { Fragment, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

interface FamilyProfile {
  id: string;
  familyName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  creditLimit: number | null;
  accountBalance: number;
  createdAt: string;
  patients?: { id: string; firstName: string; lastName: string; hospitalNumber: string; paymentType: string; outstandingBalance: number }[];
}

interface FamilyTransaction {
  id: string;
  amount: number;
  type: "DEPOSIT" | "DEDUCTION";
  reference: string | null;
  notes: string | null;
  createdAt: string;
  processedBy?: { firstName: string; lastName: string } | null;
}

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

// A DEDUCTION transaction's reference is the invoiceId it paid down — fetch and show
// that invoice's actual line items on demand, so "how debt is incurred" isn't just a
// one-line note ("Payment for invoice INV-..."), it's the real service/drug breakdown.
function InvoiceBreakdown({ invoiceId }: { invoiceId: string }) {
  const { data: invoice, isLoading, isError } = useQuery({
    queryKey: ["invoice-breakdown", invoiceId],
    queryFn: () => api.get(`/billing/invoices/${invoiceId}`).then((r) => r.data),
  });

  if (isLoading) return <div style={{ padding: "12px 0", color: "var(--text-muted)", fontSize: "0.8rem" }}>Loading invoice details…</div>;
  if (isError || !invoice) return <div style={{ padding: "12px 0", color: "var(--text-muted)", fontSize: "0.8rem" }}>Could not load invoice details.</div>;

  return (
    <table className="emr-table" style={{ margin: "8px 0 12px" }}>
      <thead>
        <tr>
          <th>Item</th>
          <th style={{ textAlign: "right" }}>Qty</th>
          <th style={{ textAlign: "right" }}>Unit Price</th>
          <th style={{ textAlign: "right" }}>Total</th>
        </tr>
      </thead>
      <tbody>
        {(invoice.lines || []).map((l: any) => (
          <tr key={l.id}>
            <td>{l.service?.name || l.drugItem?.genericName || l.description || "—"}</td>
            <td style={{ textAlign: "right" }}>{l.quantity}</td>
            <td style={{ textAlign: "right" }}>{fmt(Number(l.unitPrice))}</td>
            <td style={{ textAlign: "right", fontWeight: 600 }}>{fmt(Number(l.totalPrice))}</td>
          </tr>
        ))}
        {(invoice.lines || []).length === 0 && (
          <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "12px 0" }}>No line items on this invoice.</td></tr>
        )}
      </tbody>
    </table>
  );
}

export default function FamilyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: families = [] } = useQuery<FamilyProfile[]>({
    queryKey: ["family-profiles"],
    queryFn: () => api.get("/family").then((r) => r.data),
  });
  const family = families.find((f) => f.id === id);

  const { data: transactions = [], isLoading } = useQuery<FamilyTransaction[]>({
    queryKey: ["family-transactions", id],
    queryFn: () => api.get(`/family/${id}/transactions`).then((r) => r.data),
    enabled: !!id,
  });

  const balance = Number(family?.accountBalance || 0);
  const owed = balance < 0 ? Math.abs(balance) : 0;
  const remaining = balance > 0 ? balance : 0;

  // Every family member's spending lands here as a DEDUCTION — FAMILY_DEFERRED members
  // included (see chargeDeferredAccount on the backend), not just prepaid FAMILY_ACCOUNT
  // ones, so this total and the ledger below already cover the whole family.
  const totalDeposited = transactions.filter((t) => t.type === "DEPOSIT").reduce((s, t) => s + Number(t.amount), 0);
  const totalSpent = transactions.filter((t) => t.type === "DEDUCTION").reduce((s, t) => s + Number(t.amount), 0);

  // FAMILY_DEFERRED members don't pay via the prepaid wallet above (no DEPOSIT/DEDUCTION
  // transactions) — each one runs their own Patient.outstandingBalance instead. Rolled up
  // here so a family's deferred members' spending isn't invisible on this page.
  const deferredMembers = (family?.patients || []).filter((p) => p.paymentType === "FAMILY_DEFERRED");
  const deferredBalance = deferredMembers.reduce((s, p) => s + Number(p.outstandingBalance), 0);

  // A DEDUCTION's reference is an invoiceId (see familyController/paymentsController) —
  // a DEPOSIT's reference is a payment gateway transactionRef, which isn't invoice-shaped.
  const isExpandable = (t: FamilyTransaction) => t.type === "DEDUCTION" && !!t.reference;

  return (
    <>
      <TopBar title={family ? family.familyName : "Family Account"} subtitle="Balance breakdown and full transaction history" />
      <div className="page-content">
        <button className="btn btn-secondary btn-sm" onClick={() => router.push("/admin/family")} style={{ marginBottom: 20 }}>
          ← Back to Family Accounts
        </button>

        {!family ? (
          <div style={{ textAlign: "center", padding: "80px 0", color: "var(--text-muted)" }}>Loading family account…</div>
        ) : (
          <>
            {/* Summary */}
            <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 24, justifyContent: "space-between", marginBottom: 20 }}>
                <div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 800 }}>{family.familyName}</div>
                  <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 4 }}>
                    {family.contactPhone || "No phone"} · {family.contactEmail || "No email"}
                  </div>
                  {family.patients && family.patients.length > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 6 }}>
                      Members: {family.patients.map((p) => `${p.firstName} ${p.lastName}`).join(", ")}
                    </div>
                  )}
                </div>
                {owed > 0 ? (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "0.72rem", textTransform: "uppercase", fontWeight: 700, color: "var(--red-400)" }}>⚠️ Amount Owed</div>
                    <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--red-400)" }}>{fmt(owed)}</div>
                  </div>
                ) : (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "0.72rem", textTransform: "uppercase", fontWeight: 700, color: "var(--green-400)" }}>Amount Remaining</div>
                    <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--green-400)" }}>{fmt(remaining)}</div>
                  </div>
                )}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}>
                <div className="glass stat-card">
                  <div style={{ fontSize: "0.7rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Credit Limit</div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 700, color: family.creditLimit ? "var(--teal-400)" : "var(--text-muted)" }}>
                    {family.creditLimit ? fmt(family.creditLimit) : "No Limit"}
                  </div>
                </div>
                <div className="glass stat-card">
                  <div style={{ fontSize: "0.7rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Total Deposited</div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--green-400)" }}>{fmt(totalDeposited)}</div>
                </div>
                <div className="glass stat-card">
                  <div style={{ fontSize: "0.7rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Total Spent</div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--red-400)" }}>{fmt(totalSpent)}</div>
                </div>
                <div className="glass stat-card">
                  <div style={{ fontSize: "0.7rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Members Owe (Deferred)</div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 700, color: deferredBalance > 0 ? "var(--red-400)" : "var(--text-muted)" }}>{fmt(deferredBalance)}</div>
                </div>
              </div>
            </div>

            {/* Family Members */}
            {family.patients && family.patients.length > 0 && (
              <div className="glass animate-fade-up" style={{ overflow: "hidden", marginBottom: 24 }}>
                <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
                  <div className="section-title">Family Members</div>
                  <div className="section-subtitle">Each member's payment type and, for deferred members, their individual running balance owed.</div>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table className="emr-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Hospital No.</th>
                        <th>Payment Type</th>
                        <th style={{ textAlign: "right" }}>Amount Owed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {family.patients.map((p) => {
                        const owedByMember = p.paymentType === "FAMILY_DEFERRED" ? Number(p.outstandingBalance) : null;
                        return (
                          <tr key={p.id}>
                            <td style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</td>
                            <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</td>
                            <td>
                              <span className={`badge ${p.paymentType === "FAMILY_DEFERRED" ? "badge-amber" : "badge-teal"}`}>
                                {p.paymentType.replace(/_/g, " ")}
                              </span>
                            </td>
                            <td style={{ textAlign: "right", fontWeight: 700, color: owedByMember && owedByMember > 0 ? "var(--red-400)" : "var(--text-muted)" }}>
                              {owedByMember === null ? "—" : fmt(owedByMember)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Transaction Ledger */}
            <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-title">Transaction History</div>
                <div className="section-subtitle">Every deposit and deduction on this account, in order — click a deduction to see what it paid for.</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th style={{ textAlign: "right" }}>Amount</th>
                      <th>Notes</th>
                      <th>Processed By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && (
                      <tr><td colSpan={5} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>Loading transactions…</td></tr>
                    )}
                    {!isLoading && transactions.length === 0 && (
                      <tr><td colSpan={5} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No transactions recorded for this account yet.</td></tr>
                    )}
                    {transactions.map((t) => {
                      const expandable = isExpandable(t);
                      const expanded = expandedId === t.id;
                      return (
                        <Fragment key={t.id}>
                          <tr
                            className={expandable ? "hover-bg" : undefined}
                            style={expandable ? { cursor: "pointer" } : undefined}
                            onClick={expandable ? () => setExpandedId(expanded ? null : t.id) : undefined}
                          >
                            <td style={{ whiteSpace: "nowrap" }}>{new Date(t.createdAt).toLocaleString("en-GB")}</td>
                            <td>
                              <span className={`badge ${t.type === "DEPOSIT" ? "badge-green" : "badge-red"}`}>{t.type === "DEPOSIT" ? "Deposit" : "Deduction"}</span>
                            </td>
                            <td style={{ textAlign: "right", fontWeight: 700, color: t.type === "DEPOSIT" ? "var(--green-400)" : "var(--red-400)" }}>
                              {t.type === "DEPOSIT" ? "+" : "−"}{fmt(Number(t.amount))}
                            </td>
                            <td>
                              {t.notes || "—"}
                              {expandable && <span style={{ marginLeft: 8, fontSize: "0.72rem", color: "var(--teal-400)" }}>{expanded ? "▲ hide breakdown" : "▼ view breakdown"}</span>}
                            </td>
                            <td style={{ color: "var(--text-muted)" }}>{t.processedBy ? `${t.processedBy.firstName} ${t.processedBy.lastName}` : "System"}</td>
                          </tr>
                          {expanded && expandable && (
                            <tr>
                              <td colSpan={5} style={{ background: "rgba(255,255,255,0.02)" }}>
                                <InvoiceBreakdown invoiceId={t.reference as string} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
