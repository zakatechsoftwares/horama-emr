import cron from "node-cron";
import { google } from "googleapis";
import { prisma } from "../lib/prisma";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole } from "@emr/shared";

export const startGmailListener = () => {
  if (
    !process.env.GMAIL_USER ||
    !process.env.GMAIL_CLIENT_ID ||
    !process.env.GMAIL_CLIENT_SECRET ||
    !process.env.GMAIL_REFRESH_TOKEN
  ) {
    console.log("[Gmail Listener] Credentials missing. Poller disabled.");
    return;
  }

  console.log("[Gmail Listener] Starting background cron job (every 2 minutes)...");

  // Run every 2 minutes
  cron.schedule("*/2 * * * *", async () => {
    try {
      // Check if we are actually expecting any replies
      const pendingInvoicesCount = await prisma.invoice.count({
        where: {
          status: { in: ["ISSUED", "PARTIAL"] },
          paymentType: "INSURANCE",
          emailLogs: {
            some: {
              type: "SENT"
            }
          }
        }
      });

      if (pendingInvoicesCount === 0) {
        // No pending HMO invoices with sent emails. Skip polling.
        return;
      }

      const oAuth2Client = new google.auth.OAuth2(
        process.env.GMAIL_CLIENT_ID,
        process.env.GMAIL_CLIENT_SECRET,
        "https://developers.google.com/oauthplayground"
      );

      oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });

      const gmail = google.gmail({ version: "v1", auth: oAuth2Client });
      const query = 'is:unread subject:"Authorization Request"';

      const res = await gmail.users.messages.list({
        userId: "me",
        q: query,
        maxResults: 10,
      });

      const messages = res.data.messages;
      if (!messages || messages.length === 0) {
        return;
      }

      console.log(`[Gmail Listener] Found ${messages.length} unread replies.`);

      for (const msg of messages) {
        if (!msg.id) continue;

        // Fetch full message
        const msgDetails = await gmail.users.messages.get({
          userId: "me",
          id: msg.id,
          format: "full",
        });

        const payload = msgDetails.data.payload;
        const headers = payload?.headers;
        if (!headers) continue;

        const subjectHeader = headers.find((h) => h.name?.toLowerCase() === "subject");
        const fromHeader = headers.find((h) => h.name?.toLowerCase() === "from");
        const subject = subjectHeader?.value || "No Subject";
        const from = fromHeader?.value || "Unknown Sender";

        // Extract [INV-XXXX]
        const invMatch = subject.match(/\[INV-([^\]]+)\]/);
        let invoiceNo = null;
        if (invMatch && invMatch[1]) {
          invoiceNo = invMatch[1];
        }

        // Get body (try parts or main body)
        let bodyStr = "";
        const parts = payload?.parts;
        if (parts && parts.length > 0) {
          const textPart = parts.find((p) => p.mimeType === "text/plain");
          if (textPart && textPart.body && textPart.body.data) {
            bodyStr = Buffer.from(textPart.body.data, "base64").toString("utf-8");
          }
        } else if (payload?.body?.data) {
          bodyStr = Buffer.from(payload.body.data, "base64").toString("utf-8");
        }

        if (!invoiceNo) {
          console.log("[Gmail Listener] Could not extract InvoiceNo from subject:", subject);
        } else {
          // Find the invoice in DB
          const invoice = await prisma.invoice.findUnique({
            where: { invoiceNo },
          });

          if (invoice) {
            // Check if we already logged this message ID (optional, but marking as read prevents it anyway)
            
            // Log to DB
            await prisma.hmoEmailLog.create({
              data: {
                invoiceId: invoice.id,
                type: "RECEIVED",
                subject,
                body: `From: ${from}\n\n${bodyStr}`,
              },
            });

            // Find all receptionists to create notifications
            const receptionists = await prisma.user.findMany({ where: { role: "RECEPTIONIST" } });
            
            if (receptionists.length > 0) {
              await prisma.notification.createMany({
                data: receptionists.map(r => ({
                  userId: r.id,
                  type: "GENERAL",
                  title: "HMO Reply Received",
                  message: `An HMO has replied to Authorization Request for Invoice #${invoiceNo}.`,
                  payload: { link: `/reception/hmo/invoices/${invoice.id}` },
                }))
              });
            }

            // Trigger Real-time WebSocket event
            wsManager.broadcast(NotificationType.GENERAL, {
              title: "HMO Reply Received",
              message: `An HMO has replied to Authorization Request for Invoice #${invoiceNo}.`,
              link: `/reception/hmo/invoices/${invoice.id}`
            }, [UserRole.RECEPTIONIST]);

            console.log(`[Gmail Listener] Processed reply for Invoice ${invoiceNo}`);
          } else {
            console.log(`[Gmail Listener] Invoice ${invoiceNo} not found in DB.`);
          }
        }

        // Mark as read so we don't process it again
        await gmail.users.messages.modify({
          userId: "me",
          id: msg.id,
          requestBody: {
            removeLabelIds: ["UNREAD"],
          },
        });
      }
    } catch (err: any) {
      console.error("[Gmail Listener] Error polling emails:", err.message || err);
    }
  });
};
