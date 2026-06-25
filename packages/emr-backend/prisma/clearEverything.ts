import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Truncating transactional dummy data...");

  // We want to clear: Invoices, Payments, Admissions, Encounters, Investigations, Prescriptions, Dispenses, Visits
  // We don't want to clear: Patients, Users, Services, Wards, DrugItems, ShopStock, StoreStock

  console.log("Clearing invoices...");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "invoices" CASCADE;`);
  
  console.log("Clearing payments...");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "payments" CASCADE;`);

  console.log("Clearing admissions...");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "admissions" CASCADE;`);

  console.log("Clearing encounters...");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "encounters" CASCADE;`);

  console.log("Clearing queue items (investigations & prescriptions)...");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "investigations" CASCADE;`);
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "prescriptions" CASCADE;`);
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "dispenses" CASCADE;`);

  console.log("Clearing visits...");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "visits" CASCADE;`);

  console.log("Done clearing transactional data!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
