import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany();
  for (const u of users) {
    console.log(`User: ${u.email}, Role: ${u.role}, Active: ${u.isActive}, Hash: ${u.passwordHash.substring(0, 15)}...`);
    const adminOk = await bcrypt.compare('Admin@1234', u.passwordHash);
    const ownerOk = await bcrypt.compare('Owner@1234', u.passwordHash);
    console.log(`  Admin@1234: ${adminOk}, Owner@1234: ${ownerOk}`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
