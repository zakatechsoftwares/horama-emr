import prisma from "../lib/prisma";
import cron from "node-cron";

/** Notifications are short-lived alerts; anything older than this is deleted. */
export const NOTIFICATION_RETENTION_DAYS = 90;
const BATCH = 5_000;

/**
 * Deletes notifications older than the retention window, in small batches so
 * a large backlog (hundreds of thousands of rows on first run) never holds a
 * long lock or a big transaction on the database.
 */
export async function runNotificationCleanup() {
  const cutOff = new Date(Date.now() - NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let total = 0;
  try {
    for (;;) {
      const n = await prisma.$executeRaw`
        DELETE FROM notifications WHERE id IN (
          SELECT id FROM notifications WHERE "createdAt" < ${cutOff} LIMIT ${BATCH}
        )`;
      total += n;
      if (n < BATCH) break;
      await new Promise((r) => setTimeout(r, 200)); // let other queries through
    }
    if (total > 0) console.log(`🧹 Deleted ${total} notifications older than ${NOTIFICATION_RETENTION_DAYS} days`);
  } catch (error) {
    console.error("❌ Error running notification cleanup:", error);
  }
  return total;
}

export function startNotificationCleanupCron() {
  // Daily at 02:17 server time (quiet hours).
  cron.schedule("17 2 * * *", () => {
    runNotificationCleanup().catch(console.error);
  });
  // Once shortly after boot, so the existing backlog is cleared without waiting.
  setTimeout(() => runNotificationCleanup().catch(console.error), 60_000);
  console.log(`⏰ Notification cleanup scheduled (daily, keeps ${NOTIFICATION_RETENTION_DAYS} days)`);
}
