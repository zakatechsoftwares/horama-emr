import prisma from "../lib/prisma";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole } from "@emr/shared";
import cron from "node-cron";

export async function runImplantStockAlerts() {
  console.log("⏰ Running implant stock alert check...");

  const items = await prisma.implantItem.findMany({
    where: { isActive: true },
    include: { stock: true },
  });

  for (const item of items) {
    const qty = item.stock?.quantity ?? 0;

    if (qty <= item.minimumStock) {
      const existing = await prisma.implantStockAlert.findFirst({
        where: { implantItemId: item.id, alertType: "CRITICALLY_LOW", resolvedAt: null },
      });
      const message = `${item.name} is critically low. Current stock: ${qty} unit(s) (min: ${item.minimumStock})`;

      if (existing) {
        await prisma.implantStockAlert.update({ where: { id: existing.id }, data: { message, isRead: false } });
      } else {
        await prisma.implantStockAlert.create({ data: { implantItemId: item.id, alertType: "CRITICALLY_LOW", message } });
        wsManager.broadcast(
          NotificationType.STOCK_ALERT,
          { type: "IMPLANT_CRITICALLY_LOW", implantName: item.name, quantity: qty },
          [UserRole.ADMIN, UserRole.PROPRIETOR]
        );
      }
    } else {
      const existing = await prisma.implantStockAlert.findFirst({
        where: { implantItemId: item.id, alertType: "CRITICALLY_LOW", resolvedAt: null },
      });
      if (existing) {
        await prisma.implantStockAlert.update({ where: { id: existing.id }, data: { resolvedAt: new Date() } });
      }
    }
  }

  console.log("✅ Implant stock alert check done.");
}

export function startImplantStockAlertCron() {
  // Run daily at 6:15 AM, just after the drug stock alert cron
  cron.schedule("15 6 * * *", () => {
    runImplantStockAlerts().catch(console.error);
  });

  if (process.env.NODE_ENV === "production") {
    setTimeout(() => runImplantStockAlerts().catch(console.error), 10_000);
  }

  console.log("⏰ Implant stock alert cron scheduled (daily at 06:15)");
}
