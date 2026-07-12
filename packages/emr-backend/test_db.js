const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const lines = await prisma.invoiceLine.findMany({
    include: {
      invoice: {
        include: { patient: true }
      }
    }
  });
  console.log(JSON.stringify(lines, null, 2));
}
main();
