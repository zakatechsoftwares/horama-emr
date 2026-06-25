import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Truncating transactional dummy data...");
  
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "patients" CASCADE;`);
  
  console.log("Done truncating transactional dummy data.");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
