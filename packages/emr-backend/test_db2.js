const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const lines = await prisma.invoiceLine.findMany({
    where: { approvalStatus: "APPROVED" },
    include: { invoice: { include: { patient: true } } }
  });
  console.log(JSON.stringify(lines.map(l => ({
    id: l.id,
    approvalStatus: l.approvalStatus,
    invoicePaymentType: l.invoice.paymentType,
    patientHmoCompanyId: l.invoice.patient.hmoCompanyId
  })), null, 2));
}
main();
