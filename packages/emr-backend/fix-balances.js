const { PrismaClient } = require("@prisma/client");
const { recalculateInsuranceInvoice } = require("./src/services/invoiceService");

const prisma = new PrismaClient();

async function run() {
  const invoices = await prisma.invoice.findMany({
    where: { paymentType: "INSURANCE" },
    select: { id: true }
  });
  console.log(`Recalculating ${invoices.length} insurance invoices...`);
  for (const inv of invoices) {
    try {
      await recalculateInsuranceInvoice(inv.id);
    } catch (e) {
      console.log(`Error recalculating ${inv.id}:`, e.message);
    }
  }
  console.log("Done");
  process.exit(0);
}

run();
