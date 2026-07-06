import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function migrate() {
  console.log("Starting migration of INVESTIGATION services...");
  const services = await prisma.service.findMany({
    where: { category: "INVESTIGATION" as any }
  });

  let labCount = 0;
  let radCount = 0;

  for (const s of services) {
    const isRadiology = /x-ray|scan|ultrasound|mri|ct\s|echocardiography|xray|radiograph|doppler/i.test(s.name);
    
    if (isRadiology) {
      await prisma.service.update({
        where: { id: s.id },
        data: { category: "RADIOLOGY" }
      });
      console.log(`[RADIOLOGY] Updated ${s.name}`);
      radCount++;
    } else {
      await prisma.service.update({
        where: { id: s.id },
        data: { category: "LABORATORY" as any }
      });
      console.log(`[LABORATORY] Updated ${s.name}`);
      labCount++;
    }
  }

  console.log(`Migration complete! Radiology: ${radCount}, Laboratory: ${labCount}`);
}

migrate()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
