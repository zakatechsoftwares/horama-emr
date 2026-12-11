import { getHospitalName } from "../lib/hospitalIdentity";
import cron from "node-cron";
import prisma from "../lib/prisma";
import { sendWhatsappMessage } from "./whatsappService";

export const startAppointmentRemindersCron = () => {
  // Run daily at 06:00 AM
  cron.schedule("0 6 * * *", async () => {
    console.log("[Cron] Running daily appointment reminders...");

    try {
      // Find appointments scheduled for the *next* day
      const today = new Date();
      const tomorrowStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 0, 0, 0);
      const tomorrowEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 23, 59, 59);

      const appointments = await prisma.appointment.findMany({
        where: {
          date: {
            gte: tomorrowStart,
            lte: tomorrowEnd,
          },
          status: "CONFIRMED",
        },
        include: {
          patient: {
            select: { firstName: true, lastName: true, phone: true }
          }
        }
      });

      console.log(`[Cron] Found ${appointments.length} upcoming appointments for tomorrow.`);

      for (const appt of appointments) {
        if (!appt.patient.phone) {
          console.log(`[Cron] Skipping appointment ${appt.id} - Patient has no phone number.`);
          continue;
        }

        const patientPhone = appt.patient.phone;
        const patientName = `${appt.patient.firstName} ${appt.patient.lastName}`;
        const timeStr = appt.date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
        
        const messageBody = `Hello ${patientName}, this is a friendly reminder for your upcoming appointment at ${await getHospitalName()} tomorrow at ${timeStr}. Reason: ${appt.reason}. We look forward to seeing you!`;

        try {
          await sendWhatsappMessage(patientPhone, messageBody);
          console.log(`[Cron] Sent reminder to ${patientPhone} for appointment ${appt.id}`);
        } catch (err) {
          console.error(`[Cron] Failed to send reminder to ${patientPhone}:`, err);
        }
      }

    } catch (err) {
      console.error("[Cron] Error running appointment reminders:", err);
    }
  });

  console.log("[Cron] Scheduled appointment reminders for 06:00 AM daily.");
};
