import prisma from "../lib/prisma";
import cron from "node-cron";

export async function runDraftCleanup() {
  console.log("⏰ Running 24h consultation draft cleanup...");
  
  const cutOff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  
  try {
    // 1. Find all draft encounters older than 24 hours that are still genuinely
    // disposable. A DRAFT encounter can already have real, paid line items on it —
    // "Order Now" (quick-order) commits an Investigation immediately (marked
    // committedEarly) and opens a real Invoice for it while the consultation note
    // itself is still being written. If the doctor never submits that note, this
    // cleanup used to delete the investigation and the encounter anyway, and
    // Invoice.encounterId's ON DELETE SET NULL silently orphaned the (already paid)
    // invoice — the patient's payment survived, but the actual lab order vanished,
    // with nothing left pointing back at it. Excluding any encounter that already
    // has an invoice or a committedEarly investigation protects every child record
    // below (investigations, prescriptions, admission), not just the ones checked
    // explicitly, since the encounter itself is never selected for deletion.
    const oldDraftEncounters = await prisma.encounter.findMany({
      where: {
        status: "DRAFT",
        createdAt: { lt: cutOff },
        invoice: null,
        investigations: { none: { OR: [{ committedEarly: true }, { fractureRecords: { some: {} } }] } },
        fractureRecords: { none: {} },
        physioSessions: { none: {} },
        orthoAssessment: null,
      },
      select: { id: true }
    });
    
    // Also keep any draft whose admission the ward has already started using
    // (vitals, consents, theatre cases, ... are recorded without checking the
    // consultation's status) or that has moved past PENDING_PAYMENT. Those child
    // tables RESTRICT on admissions, so a single such row used to make the
    // admission deleteMany below throw and abort the cleanup for every draft.
    const inUseAdmissions = await prisma.admission.findMany({
      where: {
        encounterId: { in: oldDraftEncounters.map(e => e.id) },
        OR: [
          { status: { not: "PENDING_PAYMENT" } },
          { inpatientVitals: { some: {} } },
          { progressNotes: { some: {} } },
          { operationNotes: { some: {} } },
          { labourRecords: { some: {} } },
          { procedureConsents: { some: {} } },
          { transfusionRequests: { some: {} } },
          { theaterCases: { some: {} } },
          { fractureRecords: { some: {} } },
          { physioSessions: { some: {} } },
          { neonatalObservations: { some: {} } },
        ],
      },
      select: { encounterId: true },
    });
    const keep = new Set(inUseAdmissions.map(a => a.encounterId));

    const encounterIds = oldDraftEncounters.map(e => e.id).filter(id => !keep.has(id));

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
