const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const claims = await prisma.insuranceClaim.findMany();
  console.log(JSON.stringify(claims, null, 2));
}
main();
