import prisma from "../lib/prisma";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole } from "@emr/shared";
import cron from "node-cron";

const NEAR_EXPIRY_DAYS = 30;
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

      if (existing) {
        await prisma.stockAlert.update({
          where: { id: existing.id },
          data: {
            message: `${drug.genericName} (${drug.strength || ""}) is critically low. Total stock: ${totalQty} units (min: ${drug.minimumStock})`,
            isRead: false,
          },
        });
      } else {
        await prisma.stockAlert.create({
          data: {
            drugItemId: drug.id,
            alertType: "CRITICALLY_LOW",
            message: `${drug.genericName} (${drug.strength || ""}) is critically low. Total stock: ${totalQty} units (min: ${drug.minimumStock})`,
          },
        });
      }


      wsManager.broadcast(
        NotificationType.STOCK_ALERT,
        { type: "CRITICALLY_LOW", drugName: drug.genericName, quantity: totalQty },
        [UserRole.PHARMACIST, UserRole.DOCTOR, UserRole.ADMIN]
      );
    }
  }

  // Near-expiry drugs check via recent receipts
  const expiryThreshold = new Date(now);
  expiryThreshold.setDate(expiryThreshold.getDate() + NEAR_EXPIRY_DAYS);

  const nearExpiry = await prisma.stockReceipt.findMany({
    where: {
      expiryDate: { lte: expiryThreshold, gte: now },
    },
    distinct: ["drugItemId"],
  });

  for (const receipt of nearExpiry) {
    const drug = await prisma.drugItem.findUnique({ where: { id: receipt.drugItemId } });
    if (!drug) continue;

    const message = `${drug.genericName} (batch ${receipt.batchNumber}) expires on ${receipt.expiryDate?.toLocaleDateString()}`;

    const existing = await prisma.stockAlert.findFirst({
      where: { drugItemId: drug.id, alertType: "NEAR_EXPIRY", resolvedAt: null },
    });

    if (existing) {
      await prisma.stockAlert.update({
        where: { id: existing.id },
        data: {
          message,
          isRead: false,
        },
      });
    } else {
      await prisma.stockAlert.create({
        data: {
          drugItemId: drug.id,
          alertType: "NEAR_EXPIRY",
          message,
        },
      });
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
    `✅ Stock alert check done. ${nearExpiry.length} near-expiry, ${recentDispenses.length} fast-moving drugs flagged.`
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
