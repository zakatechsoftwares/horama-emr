/**
 * One-off migration script to fix stale invoice calculations.
 *
 * Fixes invoices where:
 *   - netAmount does not equal (totalAmount - discount)
 *   - balanceDue does not equal (netAmount - paidAmount) for non-HMO invoices,
 *     or (netAmount - authorizedHMOTotal - paidAmount) for HMO invoices
 *
 * Run with: npx ts-node src/scripts/fixInvoiceBalances.ts
 */

import prisma from "../lib/prisma";

async function main() {
  console.log("🔧 Starting invoice balance fix...\n");

  const invoices = await prisma.invoice.findMany({
    where: {
      status: { in: ["ISSUED", "PARTIAL"] },
    },
    include: {
      lines: {
        include: { hmoAuthorization: true },
      },
      payments: true,
    },
  });

  console.log(`📋 Found ${invoices.length} active invoices to check.\n`);

  let fixed = 0;

  for (const invoice of invoices) {
    const totalAmount = Number(invoice.totalAmount);
    const discount = Number(invoice.discount || 0);
    const paidAmount = invoice.payments.reduce((s, p) => s + Number(p.amount), 0);

    // Correct netAmount = totalAmount - discount
    const correctNetAmount = Math.max(0, totalAmount - discount);

    // For HMO invoices, balance = netAmount - HMO authorized total - patient payments
    let correctBalanceDue: number;
    if (invoice.paymentType === "INSURANCE") {
      const authorizedTotal = invoice.lines
        .filter((l) => l.hmoAuthorization?.status === "AUTHORIZED")
        .reduce((s, l) => s + Number(l.totalPrice), 0);
      correctBalanceDue = Math.max(0, correctNetAmount - authorizedTotal - paidAmount);
    } else {
      // Non-HMO: balance = netAmount - paidAmount
      correctBalanceDue = Math.max(0, correctNetAmount - paidAmount);
    }

    const currentNetAmount = Number(invoice.netAmount);
    const currentBalanceDue = Number(invoice.balanceDue);

    const netAmountDrift = Math.abs(currentNetAmount - correctNetAmount) > 0.01;
    const balanceDrift = Math.abs(currentBalanceDue - correctBalanceDue) > 0.01;

    if (netAmountDrift || balanceDrift) {
      // Determine correct status
      let status = invoice.status;
      if (correctBalanceDue <= 0 && invoice.status !== "WAIVED") {
        status = "PAID";
      } else if (paidAmount > 0 || (invoice.paymentType === "INSURANCE")) {
        status = "PARTIAL";
      } else {
        status = "ISSUED";
      }

      await prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          netAmount: correctNetAmount,
          paidAmount,
          balanceDue: correctBalanceDue,
          status,
          paidAt: status === "PAID" ? invoice.paidAt ?? new Date() : null,
        },
      });

      console.log(
        `✅ Fixed invoice ${invoice.invoiceNo}:\n` +
          `   netAmount: ₦${currentNetAmount.toLocaleString()} → ₦${correctNetAmount.toLocaleString()}\n` +
          `   balanceDue: ₦${currentBalanceDue.toLocaleString()} → ₦${correctBalanceDue.toLocaleString()}\n` +
          `   status: ${invoice.status} → ${status}\n`
      );

      fixed++;
    }
  }

  console.log(`\n✅ Done. Fixed ${fixed} of ${invoices.length} invoices.`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  prisma.$disconnect();
  process.exit(1);
});
