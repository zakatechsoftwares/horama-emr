import { InvoiceStatus } from "@prisma/client";

/**
 * The status an invoice should have after charges are added to (or recalculated
 * on) it.
 *
 * A ₦0 invoice that carries orders (e.g. ANC-bundled tests, a drug with no price)
 * is created already PAID so it never sits in the cashier's queue — see
 * generateInvoiceForEncounter. If a real charge later lands on it (a blood unit, a
 * pharmacy device, a second quick-ordered test, extra ward days), it must reopen:
 * the cashier queue only lists ISSUED/PARTIAL, so leaving it PAID with a balance
 * would hide money owed from the cashier entirely.
 */
export function statusAfterCharge(balanceDue: number, paidAmount: number, current: InvoiceStatus): InvoiceStatus {
  if (balanceDue <= 0) return "PAID";
  if (paidAmount > 0) return "PARTIAL";
  return current === "PAID" ? "ISSUED" : current;
}
