import prisma from "../lib/prisma";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import cron from "node-cron";

export const NEAR_EXPIRY_DAYS = 30;
const SLOW_MOVING_DAYS = 60;

export async function runStockAlerts() {
  console.log("⏰ Running stock alert check...");

  const drugs = await prisma.drugItem.findMany({
    where: { isActive: true },
    include: {
      shopStock: true,
      storeStock: true,
    },
  });

  const now = new Date();

  for (const drug of drugs) {
    const shopQty = drug.shopStock?.quantity ?? 0;
    const storeQty = drug.storeStock?.quantity ?? 0;
    const totalQty = shopQty + storeQty;

    // Auto-deactivate zero stock items
    if (totalQty <= 0) {
      await prisma.drugItem.update({ where: { id: drug.id }, data: { isActive: false } });
    }

    // Critically low
    if (totalQty <= drug.minimumStock) {
      const existing = await prisma.stockAlert.findFirst({
        where: { drugItemId: drug.id, alertType: "CRITICALLY_LOW", resolvedAt: null },
      });

      const message = `${drug.genericName} (${drug.strength || ""}) is critically low. Total stock: ${totalQty} units (min: ${drug.minimumStock})`;
      if (existing) {
        await prisma.stockAlert.update({
          where: { id: existing.id },
          data: { message, isRead: false },
        });
      } else {
        await prisma.stockAlert.create({
          data: { drugItemId: drug.id, alertType: "CRITICALLY_LOW", message },
        });
        // Only ping on first detection — this cron runs daily, and re-broadcasting
        // (and re-persisting) the same unresolved alert on every run would spam
        // pharmacy with an identical notification every morning it stays unresolved.
        await notifyRoles(
          [UserRole.PHARMACIST, UserRole.DOCTOR, UserRole.ADMIN],
          NotificationType.STOCK_ALERT,
          "Critically Low Stock",
          message,
          { type: "CRITICALLY_LOW", drugItemId: drug.id, drugName: drug.genericName, quantity: totalQty }
        );
      }
    }
  }

  // Near-expiry / expired drugs check via store batches. Split into two buckets per drug
  // (expiring soon vs. already past expiryDate) so a batch that actually expires gets its
  // own EXPIRED alert instead of silently falling out of the NEAR_EXPIRY window — and so
  // alerts auto-resolve once disposal (or the batch simply being used up) removes the
  // last qualifying batch, rather than lingering forever as "unresolved".
  const expiryThreshold = new Date(now);
  expiryThreshold.setDate(expiryThreshold.getDate() + NEAR_EXPIRY_DAYS);

  const allBatches = await prisma.stockReceipt.findMany({
    where: { expiryDate: { not: null }, quantity: { gt: 0 } },
  });

  const expiredByDrug = new Map<string, typeof allBatches>();
  const nearExpiryByDrug = new Map<string, typeof allBatches>();
  for (const batch of allBatches) {
    if (!batch.expiryDate) continue;
    if (batch.expiryDate < now) {
      if (!expiredByDrug.has(batch.drugItemId)) expiredByDrug.set(batch.drugItemId, []);
      expiredByDrug.get(batch.drugItemId)!.push(batch);
    } else if (batch.expiryDate <= expiryThreshold) {
      if (!nearExpiryByDrug.has(batch.drugItemId)) nearExpiryByDrug.set(batch.drugItemId, []);
      nearExpiryByDrug.get(batch.drugItemId)!.push(batch);
    }
  }

  // Also revisit any drug with a still-open NEAR_EXPIRY/EXPIRED alert, even if it has no
  // qualifying batch anymore, purely so that stale alert gets resolved below.
  const drugIdsToCheck = new Set([...expiredByDrug.keys(), ...nearExpiryByDrug.keys()]);
  const openExpiryAlerts = await prisma.stockAlert.findMany({
    where: { alertType: { in: ["NEAR_EXPIRY", "EXPIRED"] }, resolvedAt: null },
  });
  for (const alert of openExpiryAlerts) drugIdsToCheck.add(alert.drugItemId);

  let expiredCount = 0;
  let nearExpiryCount = 0;

  for (const drugId of drugIdsToCheck) {
    const drug = await prisma.drugItem.findUnique({ where: { id: drugId } });
    if (!drug) continue;

    const expiredBatches = expiredByDrug.get(drugId) || [];
    const nearBatches = nearExpiryByDrug.get(drugId) || [];

    const existingNear = openExpiryAlerts.find((a) => a.drugItemId === drugId && a.alertType === "NEAR_EXPIRY");
    const existingExpired = openExpiryAlerts.find((a) => a.drugItemId === drugId && a.alertType === "EXPIRED");

    if (expiredBatches.length > 0) {
      expiredCount++;
      const batch = expiredBatches[0];
      const totalExpiredQty = expiredBatches.reduce((s, b) => s + b.quantity, 0);
      const message = `${drug.genericName} (batch ${batch.batchNumber || "—"}) expired on ${batch.expiryDate?.toLocaleDateString()} — ${totalExpiredQty} unit(s) still in store`;

      if (existingExpired) {
        await prisma.stockAlert.update({ where: { id: existingExpired.id }, data: { message, isRead: false } });
      } else {
        await prisma.stockAlert.create({ data: { drugItemId: drugId, alertType: "EXPIRED", message } });
        await notifyRoles(
          [UserRole.PHARMACIST, UserRole.ADMIN],
          NotificationType.STOCK_ALERT,
          "Drug Expired",
          message,
          { type: "EXPIRED", drugItemId: drugId, drugName: drug.genericName }
        );
      }
      // Superseded by the EXPIRED alert above.
      if (existingNear) {
        await prisma.stockAlert.update({ where: { id: existingNear.id }, data: { resolvedAt: now } });
      }
    } else {
      if (nearBatches.length > 0) {
        nearExpiryCount++;
        const batch = nearBatches[0];
        const message = `${drug.genericName} (batch ${batch.batchNumber || "—"}) expires on ${batch.expiryDate?.toLocaleDateString()}`;
        if (existingNear) {
          await prisma.stockAlert.update({ where: { id: existingNear.id }, data: { message, isRead: false } });
        } else {
          await prisma.stockAlert.create({ data: { drugItemId: drugId, alertType: "NEAR_EXPIRY", message } });
        }
      } else if (existingNear) {
        await prisma.stockAlert.update({ where: { id: existingNear.id }, data: { resolvedAt: now } });
      }

      if (existingExpired) {
        await prisma.stockAlert.update({ where: { id: existingExpired.id }, data: { resolvedAt: now } });
      }
    }
  }

  // Fast-moving check: dispensed > 50 units in last 7 days
  const fastMovingThreshold = new Date(now);
  fastMovingThreshold.setDate(fastMovingThreshold.getDate() - 7);

  const recentDispenses = await prisma.dispense.groupBy({
    by: ["prescriptionLineId"],
    where: { dispensedAt: { gte: fastMovingThreshold } },
    _sum: { quantity: true },
    having: { quantity: { _sum: { gt: 50 } } },
  });

  console.log(
    `✅ Stock alert check done. ${expiredCount} expired, ${nearExpiryCount} near-expiry, ${recentDispenses.length} fast-moving drugs flagged.`
  );
}

export function startStockAlertCron() {
  // Run daily at 6:00 AM
  cron.schedule("0 6 * * *", () => {
    runStockAlerts().catch(console.error);
  });

  // Only run on startup in production — in development, nodemon restarts
  // the server on every file change, causing a noisy flood of DB queries.
  if (process.env.NODE_ENV === "production") {
    setTimeout(() => runStockAlerts().catch(console.error), 10_000);
  }

  console.log("⏰ Stock alert cron scheduled (daily at 06:00)");
}
