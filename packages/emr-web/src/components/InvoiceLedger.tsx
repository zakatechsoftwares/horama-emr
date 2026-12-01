"use client";
/**
 * Shared by the account transaction-history tables (family accounts, patient wallets):
 * merges every DEDUCTION against the same invoice into one row, and shows that
 * invoice's items on demand.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface LedgerTransaction {
  id: string;
  amount: number;
  type: string;
  reference: string | null;
  notes: string | null;
  createdAt: string;
  processedBy?: { firstName: string; lastName: string } | null;
}

interface InvoiceLine {
  id: string;
  quantity: number;
  unitPrice: number | string;
  totalPrice: number | string;
  description?: string | null;
  service?: { name: string } | null;
  drugItem?: { genericName: string } | null;
}

const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

// One row of the Transaction History table. Deposits stay one row each; every
// DEDUCTION against the same invoice is merged into a single row (a deferred
// patient's invoice is deducted item by item as services are ordered, so one
// invoice can have many deductions — listing each one, all opening the same
// invoice breakdown, made the amounts look as if they didn't add up).
export interface LedgerRow<T extends LedgerTransaction = LedgerTransaction> {
  key: string;
  type: T["type"];
  amount: number;
  createdAt: string;
  notes: string | null;
  invoiceId: string | null;
  processedBy: string;
  parts: T[]; // the individual deductions, oldest first
}

const staffName = (t: LedgerTransaction) => (t.processedBy ? `${t.processedBy.firstName} ${t.processedBy.lastName}` : "System");

export function toLedgerRows<T extends LedgerTransaction>(transactions: T[]): LedgerRow<T>[] {
  const rows: LedgerRow<T>[] = [];
  const byInvoice = new Map<string, LedgerRow<T>>();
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
      const row: LedgerRow<T> = {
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

// A DEDUCTION transaction's reference is the invoiceId it paid down — fetch and show
// that invoice's actual line items on demand, so "how debt is incurred" isn't just a
// one-line note ("Payment for invoice INV-..."), it's the real service/drug breakdown.
export function InvoiceBreakdown({ invoiceId, parts = [] }: { invoiceId: string; parts?: LedgerTransaction[] }) {
  const { data: invoice, isLoading, isError } = useQuery<{ lines?: InvoiceLine[] }>({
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
        {(invoice.lines || []).map((l: InvoiceLine) => (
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
            <td style={{ textAlign: "right", fontWeight: 700 }}>{fmt((invoice.lines || []).reduce((s: number, l: InvoiceLine) => s + Number(l.totalPrice), 0))}</td>
          </tr>
        )}
        {parts.length > 1 && (
          <tr>
            <td colSpan={4} style={{ fontSize: "0.75rem", color: "var(--text-muted)", paddingTop: 10 }}>
              Deducted in {parts.length} parts:{" "}
              {parts.map((p) => `${new Date(p.createdAt).toLocaleString("en-GB")} — ${fmt(Number(p.amount))}`).join(" · ")}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

