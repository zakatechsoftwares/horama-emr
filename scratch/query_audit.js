const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const audit = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 20
  });
  console.log("Recent Audit Logs:", JSON.stringify(audit, null, 2));

  const auths = await prisma.hmoAuthorization.findMany({
    orderBy: { createdAt: "desc" },
    take: 10
  });
  console.log("Recent HMO Authorizations:", JSON.stringify(auths, null, 2));
}

main()
  .catch(e => console.error(e))
  .finally(() => prisma.$disconnect());
