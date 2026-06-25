import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function check() {
  const admin = await prisma.user.findFirst({ where: { email: "admin@emr.hospital" } });
  console.log("Admin:", admin);
  
  if (admin) {
    const ok = await bcrypt.compare("Admin@1234", admin.passwordHash);
    console.log("Password matches Admin@1234:", ok);
  }
}

check().catch(console.error).finally(() => prisma.$disconnect());
