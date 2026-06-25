const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  console.log("1. Clearing prescription queue...");
  // Find all prescriptions that are PENDING or PARTIAL
  const pendingRxs = await prisma.prescription.findMany({
    where: { status: { in: ["PENDING", "PARTIAL"] } },
    select: { id: true, encounterId: true }
  });

  const rxIds = pendingRxs.map(rx => rx.id);
  if (rxIds.length > 0) {
    // Delete dispenses linked to these lines first (if any)
    await prisma.dispense.deleteMany({
      where: { prescriptionLine: { prescriptionId: { in: rxIds } } }
    });
    // Delete lines
    await prisma.prescriptionLine.deleteMany({
      where: { prescriptionId: { in: rxIds } }
    });
    // Delete prescriptions
    await prisma.prescription.deleteMany({
      where: { id: { in: rxIds } }
    });
    console.log(`Cleared ${rxIds.length} pending prescriptions.`);
  } else {
    console.log("No pending prescriptions found.");
  }

  console.log("2. Syncing drug active status with store availability...");
  const drugs = await prisma.drugItem.findMany({
    include: { shopStock: true, storeStock: true }
  });

  let inactivated = 0;
  let activated = 0;

  for (const drug of drugs) {
    const total = (drug.shopStock?.quantity || 0) + (drug.storeStock?.quantity || 0);
    if (total <= 0 && drug.isActive) {
      await prisma.drugItem.update({ where: { id: drug.id }, data: { isActive: false } });
      inactivated++;
    } else if (total > 0 && !drug.isActive) {
      await prisma.drugItem.update({ where: { id: drug.id }, data: { isActive: true } });
      activated++;
    }

    // Auto-resolve CRITICALLY_LOW or OUT_OF_STOCK alerts if total > minStock
    if (total > drug.minimumStock) {
      await prisma.stockAlert.updateMany({
        where: { drugItemId: drug.id, alertType: "CRITICALLY_LOW", resolvedAt: null },
        data: { resolvedAt: new Date() }
      });
    }
  }

  console.log(`Inactivated ${inactivated} out-of-stock drugs.`);
  console.log(`Activated ${activated} restocked drugs.`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
