import cron from "node-cron";
import prisma from "./prisma";

// Fertility records close themselves when care moves on: when the woman is booked
// into the antenatal clinic, when her delivery is recorded, or after 12 months with
// no activity (no cycle, scan, semen analysis or edit). A doctor can still reopen.

export const FERTILITY_INACTIVE_MONTHS = 12;
const OPEN = ["ACTIVE", "PREGNANT"];

/** Closes the woman's open fertility records. Never throws: callers are other workflows. */
export async function closeFertilityRecordsFor(femalePatientId: string, reason: string): Promise<number> {
  try {
    const r = await prisma.fertilityCouple.updateMany({
      where: { femalePatientId, status: { in: OPEN } },
      data: { status: "CLOSED", closedAt: new Date(), closeReason: reason },
    });
    // Any cycle still open is ended with the record.
    if (r.count > 0) {
      await prisma.fertilityCycle.updateMany({
        where: { couple: { femalePatientId, closeReason: reason }, status: { in: ["ACTIVE", "TRIGGERED", "PROCEDURE_DONE"] } },
        data: { status: "COMPLETED", notes: `Closed with the fertility record: ${reason}` },
      });
    }
    return r.count;
  } catch (e) {
    console.error("Fertility auto-close failed:", e);
    return 0;
  }
}

/** Closes ACTIVE records with nothing recorded for FERTILITY_INACTIVE_MONTHS. */
export async function closeInactiveFertilityRecords(now = new Date()): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - FERTILITY_INACTIVE_MONTHS);
  const stale = await prisma.fertilityCouple.findMany({
    where: {
      status: "ACTIVE",
      updatedAt: { lt: cutoff },
      cycles: { none: { OR: [{ updatedAt: { gte: cutoff } }, { scans: { some: { scannedAt: { gte: cutoff } } } }] } },
      semenAnalyses: { none: { createdAt: { gte: cutoff } } },
    },
    select: { id: true },
  });
  if (!stale.length) return 0;
  const reason = `No activity for ${FERTILITY_INACTIVE_MONTHS} months`;
  const ids = stale.map((s) => s.id);
  await prisma.fertilityCycle.updateMany({
    where: { coupleId: { in: ids }, status: { in: ["ACTIVE", "TRIGGERED", "PROCEDURE_DONE"] } },
    data: { status: "COMPLETED", notes: `Closed with the fertility record: ${reason}` },
  });
  const r = await prisma.fertilityCouple.updateMany({ where: { id: { in: ids } }, data: { status: "CLOSED", closedAt: now, closeReason: reason } });
  return r.count;
}

export function startFertilityAutoCloseCron() {
  const run = () => closeInactiveFertilityRecords().then((n) => { if (n) console.log(`🌱 Closed ${n} inactive fertility record(s)`); }).catch(console.error);
  cron.schedule("30 2 * * *", run); // daily, 02:30
  setTimeout(run, 60_000);
}
