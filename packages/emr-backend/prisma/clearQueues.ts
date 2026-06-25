import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Clearing queues...");
  
  // Delete all pending investigations
  await prisma.investigation.deleteMany({
    where: { status: "PENDING" }
  });
  console.log("Cleared pending investigations.");

  // Delete all pending prescriptions (and lines via cascade if it exists, otherwise we delete lines first)
  const pendingPrescriptions = await prisma.prescription.findMany({
    where: { status: "PENDING" }
  });
  
  if (pendingPrescriptions.length > 0) {
    await prisma.prescriptionLine.deleteMany({
      where: { prescriptionId: { in: pendingPrescriptions.map((p: any) => p.id) } }
    });
    await prisma.prescription.deleteMany({
      where: { id: { in: pendingPrescriptions.map((p: any) => p.id) } }
    });
  }
  console.log("Cleared pending prescriptions.");
  
  console.log("Done!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
