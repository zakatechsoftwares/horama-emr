import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// One-off normalization of every account this session seeded (plus the
// pre-existing admin/proprietor) to a uniform rolename@emr.hospital / asdf
// convention for easy local testing. Matches by CURRENT email, since these are
// updates to already-created rows, not new inserts.
const RENAMES: { currentEmail: string; newEmail: string }[] = [
  { currentEmail: "admin@emr.hospital", newEmail: "admin@emr.hospital" },
  { currentEmail: "proprietor@emr.hospital", newEmail: "proprietor@emr.hospital" },
  { currentEmail: "physio@emr.hospital", newEmail: "physiotherapist@emr.hospital" },
  { currentEmail: "doctor.test@emr.hospital", newEmail: "doctor@emr.hospital" },
  { currentEmail: "nurse.test@emr.hospital", newEmail: "nurse@emr.hospital" },
  { currentEmail: "pharmacist.test@emr.hospital", newEmail: "pharmacist@emr.hospital" },
  { currentEmail: "pharmacytech.test@emr.hospital", newEmail: "pharmacytech@emr.hospital" },
  { currentEmail: "receptionist.test@emr.hospital", newEmail: "receptionist@emr.hospital" },
  { currentEmail: "cashier.test@emr.hospital", newEmail: "cashier@emr.hospital" },
  { currentEmail: "accountant.test@emr.hospital", newEmail: "accountant@emr.hospital" },
  { currentEmail: "labtech.test@emr.hospital", newEmail: "labtechnician@emr.hospital" },
  { currentEmail: "labscientist.test@emr.hospital", newEmail: "labscientist@emr.hospital" },
  { currentEmail: "radiologist.test@emr.hospital", newEmail: "radiologist@emr.hospital" },
];

const PASSWORD = "asdf";

async function main() {
  console.log("🔄 Normalizing test account emails/passwords...");
  const passwordHash = await bcrypt.hash(PASSWORD, 12);

  for (const { currentEmail, newEmail } of RENAMES) {
    const user = await prisma.user.findUnique({ where: { email: currentEmail } });
    if (!user) {
      console.log(`⚠ ${currentEmail} not found, skipping`);
      continue;
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { email: newEmail, passwordHash },
    });
    console.log(`✅ ${currentEmail} -> ${newEmail} / ${PASSWORD}`);
  }

  console.log("\n🎉 Done.");
}

main()
  .catch((e) => {
    console.error("❌ Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
