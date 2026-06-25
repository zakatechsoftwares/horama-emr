const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log(await prisma.ward.findMany());
  console.log(await prisma.service.findMany({ where: { category: 'WARD' } }));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
