import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Truncating invoices and inpatient billing...");
  
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "invoices" CASCADE;`);
  console.log("Truncated invoices (and cascading to lines, payments, etc).");

  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "admissions" CASCADE;`);
  console.log("Truncated admissions.");

  // For safety, let's also delete all draft encounters or encounters that were purely for billing if we wanted to
  // but wiping admissions and invoices should be enough for the inpatient flows.
  // Wait, if an encounter already has an admission, the admission was deleted. But the encounter might still be there.
  // We can delete all encounters of type INPATIENT
  await prisma.encounter.deleteMany({
    where: { type: "INPATIENT" }
  });
  console.log("Deleted INPATIENT encounters.");

  console.log("Done!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
