import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Truncating catalog/reference dummy data...");
  
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "services" CASCADE;`);
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "drug_items" CASCADE;`);
  
  console.log("Done truncating catalog data. The system is completely blank except for User profiles.");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
