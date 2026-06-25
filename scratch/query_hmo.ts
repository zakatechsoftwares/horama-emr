const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const companies = await prisma.hmoCompany.findMany();
  console.log("HMO Companies:", companies);
  
  const pendingAuths = await prisma.hmoAuthorization.findMany({
    orderBy: { createdAt: "desc" },
    take: 5
  });
  console.log("Recent HMO Authorizations:", pendingAuths);
}

main()
  .catch(e => console.error(e))
  .finally(() => prisma.$disconnect());
