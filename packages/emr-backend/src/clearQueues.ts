import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Clearing all queues...");

  // 1. Clear Visits (Reception, Nurse Triage, Doctor Queues)
  const visits = await prisma.visit.updateMany({
    where: {
      status: { notIn: ["COMPLETED", "CANCELLED"] }
    },
    data: {
      status: "CANCELLED"
    }
  });
  console.log(`Cleared ${visits.count} visits.`);

  // 2. Clear Investigations (Lab & Radiology Queues)
  const investigations = await prisma.investigation.updateMany({
    where: {
      status: { in: ["PENDING", "IN_PROGRESS"] }
    },
    data: {
      status: "CANCELLED"
    }
  });
  console.log(`Cleared ${investigations.count} investigations.`);

  // 3. Clear Prescriptions (Pharmacy Queue)
  const prescriptions = await prisma.prescription.updateMany({
    where: {
      status: { in: ["PENDING", "PARTIAL"] }
    },
    data: {
      status: "CANCELLED"
    }
  });
  const rxLines = await prisma.prescriptionLine.updateMany({
    where: {
      status: "PENDING"
    },
    data: {
      status: "CANCELLED"
    }
  });
  console.log(`Cleared ${prescriptions.count} prescriptions (${rxLines.count} lines).`);

  console.log("All queues successfully cleared!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
