import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Clearing all billing data (Invoices, Payments, Claims)...");

  // Order of deletion matters due to foreign keys:
  // 1. Payments (depends on Invoice)
  // 2. HMOClaimLine (depends on HMOClaim and InvoiceLine)
  // 3. HMOClaim (depends on Invoice)
  // 4. InvoiceLine (depends on Invoice)
  // 5. Invoice (depends on Encounter/Admission)

  const deletedWardClearance = await prisma.wardClearanceRequest.deleteMany({});
  console.log(`Deleted ${deletedWardClearance.count} ward clearance requests.`);

  const deletedPartPayments = await prisma.partPaymentRequest.deleteMany({});
  console.log(`Deleted ${deletedPartPayments.count} part payment requests.`);

  const deletedDiscounts = await prisma.discountRequest.deleteMany({});
  console.log(`Deleted ${deletedDiscounts.count} discount requests.`);

  const deletedPayments = await prisma.payment.deleteMany({});
  console.log(`Deleted ${deletedPayments.count} payments.`);

  const deletedClaims = await prisma.insuranceClaim.deleteMany({});
  console.log(`Deleted ${deletedClaims.count} insurance claims.`);

  const deletedInvoiceLines = await prisma.invoiceLine.deleteMany({});
  console.log(`Deleted ${deletedInvoiceLines.count} invoice lines.`);

  const deletedMoniepoint = await prisma.moniepointTransaction.deleteMany({});
  console.log(`Deleted ${deletedMoniepoint.count} moniepoint transactions.`);

  const deletedInvoices = await prisma.invoice.deleteMany({});
  console.log(`Deleted ${deletedInvoices.count} invoices.`);

  console.log("All billing and invoice data successfully cleared!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
