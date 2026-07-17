// Auto-generated drug import script — run this from Railway shell
// Usage: node scripts/drug-import-runner.js
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const drugs = [];

async function run() {
  console.log("Starting import of " + drugs.length + " drugs...");
  let ok = 0, fail = 0;
  for (const d of drugs) {
    try {
      await prisma.drugItem.create({
        data: {
          genericName: d.genericName,
          brandName: d.brandName,
          form: d.form,
          unit: d.unit,
          sellingPrice: d.sellingPrice,
          minimumStock: 10,
          isActive: true,
        }
      });
      ok++;
    } catch(e) {
      if (fail < 3) console.error("Failed:", d.genericName, e.message);
      fail++;
    }
  }
  console.log("\n✅ Import complete! Added:", ok, "| Failed:", fail);
  await prisma.$disconnect();
}

run().catch(e => { console.error(e); process.exit(1); });
