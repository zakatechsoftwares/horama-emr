import { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// One dedicated, known-password test account per role, distinct from any real
// staff accounts already in this dev DB (identified by a fixed test email, not
// by "does this role already have anyone" — real staff already exist for most
// of these roles, so a role-existence check would just skip them).
const TEST_ACCOUNTS: { role: UserRole; staffId: string; email: string; password: string; firstName: string; lastName: string }[] = [
  { role: UserRole.DOCTOR, staffId: "DOC-TEST", email: "doctor.test@emr.hospital", password: "Doctor@1234", firstName: "Test", lastName: "Doctor" },
  { role: UserRole.NURSE, staffId: "NRS-TEST", email: "nurse.test@emr.hospital", password: "Nurse@1234", firstName: "Test", lastName: "Nurse" },
  { role: UserRole.PHARMACIST, staffId: "PHA-TEST", email: "pharmacist.test@emr.hospital", password: "Pharmacist@1234", firstName: "Test", lastName: "Pharmacist" },
  { role: UserRole.PHARMACY_TECH, staffId: "PHT-TEST", email: "pharmacytech.test@emr.hospital", password: "PharmacyTech@1234", firstName: "Test", lastName: "PharmacyTech" },
  { role: UserRole.RECEPTIONIST, staffId: "REC-TEST", email: "receptionist.test@emr.hospital", password: "Receptionist@1234", firstName: "Test", lastName: "Receptionist" },
  { role: UserRole.CASHIER, staffId: "CSH-TEST", email: "cashier.test@emr.hospital", password: "Cashier@1234", firstName: "Test", lastName: "Cashier" },
  { role: UserRole.ACCOUNTANT, staffId: "ACC-TEST", email: "accountant.test@emr.hospital", password: "Accountant@1234", firstName: "Test", lastName: "Accountant" },
  { role: UserRole.LAB_TECHNICIAN, staffId: "LAB-TEST", email: "labtech.test@emr.hospital", password: "LabTech@1234", firstName: "Test", lastName: "LabTech" },
  { role: UserRole.LAB_SCIENTIST, staffId: "LBS-TEST", email: "labscientist.test@emr.hospital", password: "LabScientist@1234", firstName: "Test", lastName: "LabScientist" },
  { role: UserRole.RADIOLOGIST, staffId: "RAD-TEST", email: "radiologist.test@emr.hospital", password: "Radiologist@1234", firstName: "Test", lastName: "Radiologist" },
];

async function main() {
  console.log("👥 Seeding one test account per role...");

  for (const acct of TEST_ACCOUNTS) {
    const existing = await prisma.user.findUnique({ where: { email: acct.email } });
    if (existing) {
      console.log(`↷ ${acct.email} already exists, skipping`);
      continue;
    }
    await prisma.user.create({
      data: {
        staffId: acct.staffId,
        email: acct.email,
        passwordHash: await bcrypt.hash(acct.password, 12),
        firstName: acct.firstName,
        lastName: acct.lastName,
        role: acct.role,
      },
    });
    console.log(`✅ ${acct.role} test account created: ${acct.email} / ${acct.password}`);
  }

  console.log("\n🎉 Test account seeding complete!");
}

main()
  .catch((e) => {
    console.error("❌ Test account seeding error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
