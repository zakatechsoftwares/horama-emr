"use client";
import { Fragment, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useReactToPrint } from "react-to-print";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { PrintableInvoice } from "@/components/print/PrintableInvoice";
import { PrintableFamilyReceipt } from "@/components/print/PrintableFamilyReceipt";

interface FamilyProfile {
  id: string;
  familyName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  creditLimit: number | null;
  accountBalance: number;
  createdAt: string;
  patients?: { id: string; firstName: string; lastName: string; hospitalNumber: string; paymentType: string }[];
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

// One row of the Transaction History table. Deposits stay one row each; every
// DEDUCTION against the same invoice is merged into a single row (a deferred
// patient's invoice is deducted item by item as services are ordered, so one
// invoice can have many deductions — listing each one, all opening the same
// invoice breakdown, made the amounts look as if they didn't add up).
interface LedgerRow {
  key: string;
  type: FamilyTransaction["type"];
  amount: number;
  createdAt: string;
  notes: string | null;
  invoiceId: string | null;
  processedBy: string;
  parts: FamilyTransaction[]; // the individual deductions, oldest first
}

const staffName = (t: FamilyTransaction) => (t.processedBy ? `${t.processedBy.firstName} ${t.processedBy.lastName}` : "System");

function toLedgerRows(transactions: FamilyTransaction[]): LedgerRow[] {
  const rows: LedgerRow[] = [];
  const byInvoice = new Map<string, LedgerRow>();
  // transactions arrive newest first, so each invoice's row takes the position
  // (and date) of its most recent deduction.
  for (const t of transactions) {
    if (t.type === "DEDUCTION" && t.reference) {
      const existing = byInvoice.get(t.reference);
      if (existing) {
        existing.amount += Number(t.amount);
        existing.parts.unshift(t);
        continue;
      }
      const invoiceNo = (t.notes || "").match(/INV-[\w-]+/)?.[0];
      const row: LedgerRow = {
        key: `inv-${t.reference}`,
        type: "DEDUCTION",
        amount: Number(t.amount),
        createdAt: t.createdAt,
        notes: invoiceNo ? `Invoice ${invoiceNo}` : t.notes,
        invoiceId: t.reference,
        processedBy: "",
        parts: [t],
      };
      byInvoice.set(t.reference, row);
      rows.push(row);
      continue;
    }
    rows.push({ key: t.id, type: t.type, amount: Number(t.amount), createdAt: t.createdAt, notes: t.notes, invoiceId: null, processedBy: staffName(t), parts: [t] });
  }
  for (const row of byInvoice.values()) {
    const names = Array.from(new Set(row.parts.map(staffName)));
    row.processedBy = names.join(", ");
  }
  return rows;
}

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

// A DEDUCTION transaction's reference is the invoiceId it paid down — fetch and show
// that invoice's actual line items on demand, so "how debt is incurred" isn't just a
// one-line note ("Payment for invoice INV-..."), it's the real service/drug breakdown.
function InvoiceBreakdown({ invoiceId, parts = [] }: { invoiceId: string; parts?: FamilyTransaction[] }) {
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
        {(invoice.lines || []).length > 0 && (
          <tr>
            <td colSpan={3} style={{ textAlign: "right", fontWeight: 700 }}>Invoice total</td>
            <td style={{ textAlign: "right", fontWeight: 700 }}>{fmt((invoice.lines || []).reduce((s: number, l: any) => s + Number(l.totalPrice), 0))}</td>
          </tr>
        )}
        {parts.length > 1 && (
          <tr>
            <td colSpan={4} style={{ fontSize: "0.75rem", color: "var(--text-muted)", paddingTop: 10 }}>
              Deducted in {parts.length} parts as the items were ordered:{" "}
              {parts.map((p) => `${new Date(p.createdAt).toLocaleString("en-GB")} — ${fmt(Number(p.amount))}`).join(" · ")}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

// Prints a DEDUCTION transaction's underlying invoice — shares InvoiceBreakdown's
// query cache (same queryKey) so expanding the row first doesn't trigger a second fetch.
function PrintInvoiceButton({ invoiceId }: { invoiceId: string }) {
  const { data: invoice } = useQuery({
    queryKey: ["invoice-breakdown", invoiceId],
    queryFn: () => api.get(`/billing/invoices/${invoiceId}`).then((r) => r.data),
  });
  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Invoice-${invoice?.invoiceNo || invoiceId}`,
  });

  return (
    <>
      <button
        className="btn btn-secondary btn-sm"
        style={{ padding: "2px 8px", fontSize: "0.72rem" }}
        onClick={(e) => { e.stopPropagation(); handlePrint(); }}
        disabled={!invoice}
      >
        🖨️ Print
      </button>
      {invoice && (
        <div style={{ display: "none" }}>
          <PrintableInvoice ref={printRef} inv={invoice} />
        </div>
      )}
    </>
  );
}

// Prints a DEPOSIT transaction's receipt — unlike PrintInvoiceButton, needs no fetch:
// the transaction and family objects are already loaded on this page.
function PrintDepositReceiptButton({ transaction, family }: { transaction: FamilyTransaction; family: FamilyProfile }) {
  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Deposit-Receipt-${family.familyName}-${new Date(transaction.createdAt).toISOString().slice(0, 10)}`,
  });

  return (
    <>
      <button
        className="btn btn-secondary btn-sm"
        style={{ padding: "2px 8px", fontSize: "0.72rem" }}
        onClick={(e) => { e.stopPropagation(); handlePrint(); }}
      >
        🖨️ Print
      </button>
      <div style={{ display: "none" }}>
        <PrintableFamilyReceipt ref={printRef} transaction={transaction} family={family} />
      </div>
    </>
  );
}

// Shared by every role that can view a family account's balance breakdown and full
// transaction ledger (admin/family/[id], accountant/family/[id], ...) — read-only,
// no mutation actions live here (editing/depositing/deleting stay on each role's own
// list page), so there's nothing role-gated to strip between consumers; only the
// "Back to Family Accounts" destination differs.
export function FamilyDetailPage({ backHref }: { backHref: string }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"OVERVIEW" | "MEMBERS" | "TRANSACTIONS">("OVERVIEW");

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

  // A DEDUCTION's reference is an invoiceId (see familyController/paymentsController) —
  // a DEPOSIT's reference is a payment gateway transactionRef, which isn't invoice-shaped.
  const ledger = toLedgerRows(transactions);

  return (
    <>
      <TopBar title={family ? family.familyName : "Family Account"} subtitle="Balance breakdown and full transaction history" />
      <div className="page-content">
        <button className="btn btn-secondary btn-sm" onClick={() => router.push(backHref)} style={{ marginBottom: 20 }}>
          ← Back to Family Accounts
        </button>

        {!family ? (
          <div style={{ textAlign: "center", padding: "80px 0", color: "var(--text-muted)" }}>Loading family account…</div>
        ) : (
          <>
            {/* Header — name, contact, and the headline balance figure stay visible
                regardless of tab; everything else below is tabbed. */}
            <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20, display: "flex", flexWrap: "wrap", gap: 24, justifyContent: "space-between" }}>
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

            <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
              {/* Navigation Tabs */}
              <div style={{ display: "flex", borderBottom: "1px solid var(--border-color)", padding: "0 24px", background: "rgba(255,255,255,0.01)" }}>
                {[
                  { id: "OVERVIEW", label: "📊 Overview" },
                  { id: "MEMBERS", label: "👨‍👩‍👧‍👦 Family Members", count: family.patients?.length ?? 0 },
                  { id: "TRANSACTIONS", label: "📜 Transaction History", count: ledger.length },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    style={{
                      background: "transparent",
                      border: "none",
                      padding: "16px 20px",
                      color: activeTab === tab.id ? "var(--teal-400)" : "var(--text-muted)",
                      fontWeight: activeTab === tab.id ? 700 : 400,
                      borderBottom: activeTab === tab.id ? "3px solid var(--teal-400)" : "3px solid transparent",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span className="badge badge-slate" style={{ fontSize: "0.75rem" }}>{tab.count}</span>
                    )}
                  </button>
                ))}
              </div>

              {/* OVERVIEW TAB */}
              {activeTab === "OVERVIEW" && (
                <div style={{ padding: 24 }}>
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
                  </div>
                </div>
              )}

              {/* FAMILY MEMBERS TAB */}
              {activeTab === "MEMBERS" && (
                <div style={{ overflowX: "auto" }}>
                  <table className="emr-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Hospital No.</th>
                        <th>Payment Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(!family.patients || family.patients.length === 0) && (
                        <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No members linked to this family account.</td></tr>
                      )}
                      {family.patients?.map((p) => (
                        <tr key={p.id}>
                          <td style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</td>
                          <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</td>
                          <td>
                            <span className={`badge ${p.paymentType === "FAMILY_DEFERRED" ? "badge-amber" : "badge-teal"}`}>
                              {p.paymentType.replace(/_/g, " ")}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TRANSACTION HISTORY TAB */}
              {activeTab === "TRANSACTIONS" && (
                <div style={{ overflowX: "auto" }}>
                  <table className="emr-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th style={{ textAlign: "right" }}>Amount</th>
                        <th>Notes</th>
                        <th>Processed By</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isLoading && (
                        <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>Loading transactions…</td></tr>
                      )}
                      {!isLoading && ledger.length === 0 && (
                        <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No transactions recorded for this account yet.</td></tr>
                      )}
                      {ledger.map((t) => {
                        // A deduction row's invoiceId is the invoice it was spent on (see
                        // toLedgerRows); a DEPOSIT's reference is a payment ref, not an invoice.
                        const expandable = !!t.invoiceId;
                        const expanded = expandedId === t.key;
                        return (
                          <Fragment key={t.key}>
                            <tr
                              className={expandable ? "hover-bg" : undefined}
                              style={expandable ? { cursor: "pointer" } : undefined}
                              onClick={expandable ? () => setExpandedId(expanded ? null : t.key) : undefined}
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
                              <td style={{ color: "var(--text-muted)" }}>{t.processedBy}</td>
                              <td>
                                {expandable && <PrintInvoiceButton invoiceId={t.invoiceId as string} />}
                                {t.type === "DEPOSIT" && family && <PrintDepositReceiptButton transaction={t.parts[0]} family={family} />}
                              </td>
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
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
