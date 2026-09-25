"use client";
import { useDebtors } from "@/hooks/useDebtors";

const naira = (n: number) => `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

// Compact red flag for lists/queues next to a patient's name. Renders nothing for
// patients who owe nothing.
export function DebtBadge({ patientId }: { patientId?: string | null }) {
  const { getDebt } = useDebtors();
  const debt = getDebt(patientId);
  if (!debt) return null;
  return (
    <span
      className="badge badge-red"
      style={{ marginLeft: 8, whiteSpace: "nowrap" }}
      title={`Owes ${naira(debt.amount)} across ${debt.invoiceCount} unpaid invoice${debt.invoiceCount === 1 ? "" : "s"} (oldest ${new Date(debt.since).toLocaleDateString("en-GB")})`}
    >
      ⚠ Owes {naira(debt.amount)}
    </span>
  );
}

// Full-width warning for patient profile / working screens.
export function DebtBanner({ patientId }: { patientId?: string | null }) {
  const { getDebt } = useDebtors();
  const debt = getDebt(patientId);
  if (!debt) return null;
  return (
    <div
      role="alert"
      style={{
        padding: "12px 16px", marginBottom: 16, borderRadius: "var(--radius-md)",
        background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.35)",
        color: "var(--red-400)", fontSize: "0.9rem", fontWeight: 600,
      }}
    >
      ⚠ OUTSTANDING DEBT — this patient owes the hospital {naira(debt.amount)} across {debt.invoiceCount} unpaid
      invoice{debt.invoiceCount === 1 ? "" : "s"} (oldest {new Date(debt.since).toLocaleDateString("en-GB")}). Please refer
      them to the cashier to settle before further services.
    </div>
  );
}
