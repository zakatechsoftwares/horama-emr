const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

prisma.user.findMany().then(users => {
  console.log(users.map(u => ({ id: u.id, email: u.email, isActive: u.isActive, staffId: u.staffId })));
}).catch(console.error).finally(() => prisma.$disconnect());
