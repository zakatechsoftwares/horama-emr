import { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🦴 Seeding orthopaedic module data...");

  // ── Physiotherapist staff account ────────────────────────────────────────────
  const physioExists = await prisma.user.findFirst({ where: { role: UserRole.PHYSIOTHERAPIST } });
  if (!physioExists) {
    await prisma.user.create({
      data: {
        staffId: "PHY-001",
        email: "physio@emr.hospital",
        passwordHash: await bcrypt.hash("Physio@1234", 12),
        firstName: "Amina",
        lastName: "Bello",
        role: UserRole.PHYSIOTHERAPIST,
      },
    });
    console.log("✅ Physiotherapist user created: physio@emr.hospital / Physio@1234");
  } else {
    console.log("↷ Physiotherapist user already exists, skipping");
  }

  // ── Implant catalog + starting stock ─────────────────────────────────────────
  // One item (External Fixator) is deliberately seeded below its minimum stock
  // so the low-stock alert cron/UI has something to show during testing.
  const implants = [
    { name: "Dynamic Hip Screw (DHS)", category: "Hip Implant", manufacturer: "Synthes", unit: "piece", minimumStock: 5, sellingPrice: 85000, initialStock: 12 },
    { name: "Intramedullary Nail (Femoral)", category: "IM Nail", manufacturer: "Stryker", unit: "piece", minimumStock: 3, sellingPrice: 120000, initialStock: 6 },
    { name: "Locking Compression Plate & Screws Set", category: "Plate", manufacturer: "DePuy Synthes", unit: "set", minimumStock: 5, sellingPrice: 65000, initialStock: 8 },
    { name: "Cannulated Screws (Set of 3)", category: "Screw", manufacturer: "Stryker", unit: "set", minimumStock: 10, sellingPrice: 25000, initialStock: 15 },
    { name: "External Fixator", category: "Fixator", manufacturer: "Smith & Nephew", unit: "piece", minimumStock: 2, sellingPrice: 150000, initialStock: 1 },
    { name: "K-Wires (Pack of 5)", category: "Wire", manufacturer: "Zimmer Biomet", unit: "pack", minimumStock: 20, sellingPrice: 8000, initialStock: 25 },
  ];

  for (const item of implants) {
    const existing = await prisma.implantItem.findFirst({ where: { name: item.name } });
    if (existing) continue;

    const created = await prisma.implantItem.create({
      data: {
        name: item.name,
        category: item.category,
        manufacturer: item.manufacturer,
        unit: item.unit,
        minimumStock: item.minimumStock,
        sellingPrice: item.sellingPrice,
      },
    });
    await prisma.implantStock.create({ data: { implantItemId: created.id, quantity: item.initialStock } });
    await prisma.implantReceipt.create({
      data: {
        implantItemId: created.id,
        quantity: item.initialStock,
        supplier: item.manufacturer,
        notes: "Initial seed stock",
      },
    });
  }
  console.log(`✅ ${implants.length} implant catalog items seeded (with starting stock)`);

  console.log("\n🎉 Orthopaedic seed complete!");
}

main()
  .catch((e) => {
    console.error("❌ Ortho seeding error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
