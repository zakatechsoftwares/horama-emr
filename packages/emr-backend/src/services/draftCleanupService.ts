import prisma from "../lib/prisma";
import cron from "node-cron";

export async function runDraftCleanup() {
  console.log("⏰ Running 24h consultation draft cleanup...");
  
  const cutOff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  
  try {
    // 1. Find all draft encounters older than 24 hours
    const oldDraftEncounters = await prisma.encounter.findMany({
      where: {
        status: "DRAFT",
        createdAt: { lt: cutOff }
      },
      select: { id: true }
    });
    
    const encounterIds = oldDraftEncounters.map(e => e.id);
    
    if (encounterIds.length > 0) {
      console.log(`🧹 Found ${encounterIds.length} expired draft encounters. Deleting associated records...`);
      
      // Delete in dependency order to satisfy foreign key constraints
      await prisma.medicationAdministration.deleteMany({
        where: { prescriptionLine: { prescription: { encounterId: { in: encounterIds } } } }
      });
      
      await prisma.dispense.deleteMany({
        where: { prescriptionLine: { prescription: { encounterId: { in: encounterIds } } } }
      });
      
      await prisma.prescriptionLine.deleteMany({
        where: { prescription: { encounterId: { in: encounterIds } } }
      });
      
      await prisma.prescription.deleteMany({
        where: { encounterId: { in: encounterIds } }
      });
      
      await prisma.investigation.deleteMany({
        where: { encounterId: { in: encounterIds } }
      });
      
      await prisma.admission.deleteMany({
        where: { encounterId: { in: encounterIds } }
      });
      

      const deletedEncounters = await prisma.encounter.deleteMany({
        where: { id: { in: encounterIds } }
      });
      
      console.log(`✅ Deleted ${deletedEncounters.count} draft encounters.`);
    }

  } catch (error) {
    console.error("❌ Error running draft cleanup:", error);
  }
}

export function startDraftCleanupCron() {
  // Run every hour
  cron.schedule("0 * * * *", () => {
    runDraftCleanup().catch(console.error);
  });

  // Run once on startup after 15 seconds
  setTimeout(() => {
    runDraftCleanup().catch(console.error);
  }, 15_000);

  console.log("⏰ 24-Hour Draft Cleanup cron scheduled (hourly)");
}
