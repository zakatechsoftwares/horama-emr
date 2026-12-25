import { legacyMatch, attachLegacy } from "../services/deliveryBilling";
import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, NotificationType } from "@emr/shared";
import { sendHmoAuthorizationRequest, simulateHmoReply } from "../services/whatsappService";
import { recalculateInsuranceInvoice, broadcastClearedServicesForEncounter, advanceVisitAfterPayment } from "../services/invoiceService";
import { generateInvoiceNumber } from "../services/numberService";
import { notifyRoles, notifyUser } from "../lib/notify";
import nodemailer from "nodemailer";

import fs from "fs";
import path from "path";
import { hospitalBrand } from "../lib/hospitalBrand";

const router = Router();

const logFilePath = path.join(__dirname, "../../webhook_debug.log");
const logToFile = (msg: string) => {
  const time = new Date().toISOString();
  fs.appendFileSync(logFilePath, `[${time}] ${msg}\n`, "utf8");
};

// GET /api/hmo/webhook (Meta verification endpoint)
router.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN || "emr-whatsapp-verify-token";

  logToFile(`[GET Webhook Verification] mode=${mode}, token=${token}, challenge=${challenge}, expectedToken=${verifyToken}`);

  if (mode === "subscribe" && token === verifyToken) {
    logToFile("[GET Webhook Verification] Verification SUCCESSFUL. Echoing challenge.");
    console.log("[WhatsApp Webhook] Webhook verified successfully.");
    return res.status(200).send(challenge);
  } else {
    logToFile(`[GET Webhook Verification] Verification FAILED. Token mismatch. Expected: "${verifyToken}", Received: "${token}"`);
    console.warn("[WhatsApp Webhook] Verification failed. Token mismatch.");
    return res.sendStatus(403);
  }
});

// POST /api/hmo/webhook (Real endpoint for receiving Evolution API callbacks)
router.post("/webhook", async (req, res) => {
  try {
    const body = req.body;
    logToFile(`[POST Webhook Payload] Received request: ${JSON.stringify(body)}`);

    let fromNumber = "";
    let textBody = "";

    // Evolution API format
    if (body.event === "messages.upsert") {
      const data = body.data;
      if (data && data.key && !data.key.fromMe) {
        fromNumber = data.key.remoteJid?.split('@')[0] || ""; // e.g. "2348065410021"
        const msg = data.message;
        textBody = msg?.conversation || 
                   msg?.extendedTextMessage?.text || 
                   msg?.imageMessage?.caption || 
                   msg?.documentMessage?.caption || 
                   msg?.videoMessage?.caption || 
                   msg?.buttonsResponseMessage?.selectedDisplayText || 
                   msg?.templateButtonReplyMessage?.selectedDisplayText || 
                   msg?.listResponseMessage?.title || 
                   "";
      }
    } 
    // Fallback: Meta Graph API format (if they revert back later)
    else if (body.object === "whatsapp_business_account") {
      const entry = body.entry?.[0];
      const change = entry?.changes?.[0];
      const message = change?.value?.messages?.[0];
      if (message && message.type === "text") {
        fromNumber = message.from;
        textBody = message.text.body;
      }
    }

    const contacts = body?.entry?.[0]?.changes?.[0]?.value?.contacts;
    const pushName = contacts?.[0]?.profile?.name || body?.data?.pushName || "";

    if (fromNumber && textBody) {
      logToFile(`[POST Webhook Message] Text message from "${fromNumber}": "${textBody}"`);
      console.log(`[WhatsApp Webhook] Received message from ${fromNumber}: "${textBody}"`);

      const companies = await prisma.hmoCompany.findMany();
      let matchingHmo = companies.find(c => {
        const formatted = (c.whatsappNumber || "").replace(/\D/g, "");
        return formatted === fromNumber || fromNumber.endsWith(formatted);
      });

      // Fallback 1: Match by pushName (WhatsApp Profile Name) if LID hides the phone number
      if (!matchingHmo && pushName) {
        matchingHmo = companies.find(c => c.name.toLowerCase().includes(pushName.toLowerCase()) || pushName.toLowerCase().includes(c.name.toLowerCase()));
      }

      if (matchingHmo) {
        logToFile(`[POST Webhook Message] Matched sender "${fromNumber}" (pushName: "${pushName}") to HMO: "${matchingHmo.name}"`);
        console.log(`[WhatsApp Webhook] Matched sender ${fromNumber} to HMO Company: ${matchingHmo.name}`);

        const pendingAuths = await prisma.hmoAuthorization.findMany({
          where: { hmoCompanyId: matchingHmo.id, status: "PENDING" },
          include: { patient: { select: { firstName: true, lastName: true } }, invoiceLines: { select: { invoiceId: true } } }
        });

        if (pendingAuths.length > 0) {
          await prisma.hmoAuthorization.updateMany({
            where: {
              id: { in: pendingAuths.map(a => a.id) }
            },
            data: {
              status: "REVIEW_REQUIRED",
              rawMessage: textBody
            }
          });
          logToFile(`[POST Webhook Message] Updated ${pendingAuths.length} PENDING authorizations to REVIEW_REQUIRED for HMO: "${matchingHmo.name}"`);
          console.log(`[WhatsApp Webhook] Updated ${pendingAuths.length} authorizations for ${matchingHmo.name}`);

          // Notify cashiers
          const uniquePatientsAndInvoices = Array.from(new Set(pendingAuths.map(a => {
            const invoiceId = a.invoiceLines[0]?.invoiceId;
            return JSON.stringify({ patientName: `${a.patient.firstName} ${a.patient.lastName}`, invoiceId });
          }))).map(s => JSON.parse(s));

          const cashiers = await prisma.user.findMany({ where: { role: { in: ["CASHIER", "ADMIN"] } } });
          for (const item of uniquePatientsAndInvoices) {
            if (!item.invoiceId) continue;
            for (const cashier of cashiers) {
              // Previously created the Notification row directly, then separately
              // called wsManager.broadcast with no targetRoles — which sent this
              // cashier-specific message to every connected socket regardless of
              // role, and (since no frontend handler listens for a bare GENERAL
              // push) accomplished nothing on top of the DB row. notifyUser both
              // persists and pushes correctly targeted to this one cashier.
              await notifyUser(
                cashier.id,
                NotificationType.GENERAL,
                "HMO Reply Received",
                `HMO (${matchingHmo.name}) has replied for Patient: ${item.patientName}. Click to review.`,
                { link: `/cashier/invoices/${item.invoiceId}` }
              );
            }
          }

        } else {
          logToFile(`[POST Webhook Message] No PENDING authorizations found for HMO: "${matchingHmo.name}"`);
        }
      } else {
        logToFile(`[POST Webhook Message] No matching HMO Company found for sender number: "${fromNumber}" or pushName: "${pushName}"`);
        
        // Fallback 2: For local testing, if an HMO replies but we can't map their hidden LID, just update ANY pending authorization.
        const anyPending = await prisma.hmoAuthorization.findMany({ 
          where: { status: "PENDING" },
          include: { patient: { select: { firstName: true, lastName: true } }, invoiceLines: { select: { invoiceId: true } }, hmoCompany: { select: { name: true } } }
        });
        if (anyPending.length > 0) {
          await prisma.hmoAuthorization.updateMany({
            where: { id: { in: anyPending.map(a => a.id) } },
            data: { status: "REVIEW_REQUIRED", rawMessage: textBody }
          });
          logToFile(`[POST Webhook Message] FALLBACK: Updated ${anyPending.length} generic PENDING authorizations to REVIEW_REQUIRED.`);
          console.log(`[WhatsApp Webhook] FALLBACK: Updated ${anyPending.length} pending authorizations.`);

          // Notify cashiers for fallback too
          const uniquePatientsAndInvoices = Array.from(new Set(anyPending.map(a => {
            const invoiceId = a.invoiceLines[0]?.invoiceId;
            return JSON.stringify({ patientName: `${a.patient.firstName} ${a.patient.lastName}`, invoiceId, hmoName: a.hmoCompany.name });
          }))).map(s => JSON.parse(s));

          const cashiers = await prisma.user.findMany({ where: { role: { in: ["CASHIER", "ADMIN"] } } });
          for (const item of uniquePatientsAndInvoices) {
            if (!item.invoiceId) continue;
            for (const cashier of cashiers) {
              await notifyUser(
                cashier.id,
                NotificationType.GENERAL,
                "HMO Reply Received",
                `HMO (${item.hmoName}) has replied for Patient: ${item.patientName}. Click to review.`,
                { link: `/cashier/invoices/${item.invoiceId}` }
              );
            }
          }
        }
      }
    } else {
      logToFile(`[POST Webhook Payload] Unrecognized payload structure or empty message body.`);
    }
    
    return res.status(200).send("EVENT_RECEIVED");
  } catch (error: any) {
    logToFile(`[POST Webhook Error] Error processing webhook: ${error.message} - ${error.stack}`);
    console.error("[WhatsApp Webhook] Error processing webhook:", error);
    return res.status(500).send("Internal Server Error");
  }
});

router.use(authenticate);

router.get("/invoices/:id/delivery-link",authorize(UserRole.RECEPTIONIST,UserRole.ADMIN),async(req,res,next)=>{
  try {
    const match=await prisma.$transaction(tx=>legacyMatch(tx,req.params.id as string));
    res.json({match});
  } catch(e){next(e)}
});

router.post("/invoices/:id/delivery-link",authorize(UserRole.RECEPTIONIST,UserRole.ADMIN),async(req:AuthRequest,res,next)=>{
  try {
    const linked=await prisma.$transaction(tx=>attachLegacy(tx,req.params.id as string,req.body?.admissionId,req.user!.id),
      {isolationLevel:"Serializable"});
    if(!linked){res.status(409).json({error:"No unique eligible match. Refresh the invoice."});return}
    res.json({linked:true});
  } catch(e){next(e)}
});

// GET /api/hmo/companies
router.get("/companies", async (_req: AuthRequest, res: Response) => {
  const companies = await prisma.hmoCompany.findMany({ orderBy: { name: "asc" } });
  return res.json(companies);
});

// POST /api/hmo/companies
router.post(
  "/companies",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, whatsappNumber, contactEmail } = req.body;
    if (!name) return res.status(400).json({ error: "Name is required" });
    const company = await prisma.hmoCompany.create({
      data: { name, whatsappNumber, contactEmail },
    });
    return res.status(201).json(company);
  }
);

// PATCH /api/hmo/companies/:id
router.patch(
  "/companies/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, whatsappNumber, contactEmail } = req.body;
    try {
      const company = await prisma.hmoCompany.update({
        where: { id: (req.params.id as string) },
        data: { name, whatsappNumber, contactEmail },
      });
      return res.json(company);
    } catch (err: any) {
      return res.status(400).json({ error: "Failed to update HMO company" });
    }
  }
);

// DELETE /api/hmo/companies/:id
router.delete(
  "/companies/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    try {
      await prisma.hmoCompany.delete({ where: { id: (req.params.id as string) } });
      return res.json({ ok: true });
    } catch (error: any) {
      if (error.code === "P2003") {
        return res.status(400).json({ error: "Cannot delete this HMO because there are patients registered under it. Please remove the HMO from those patients first." });
      }
      return res.status(500).json({ error: "Failed to delete HMO" });
    }
  }
);

// GET /api/hmo/authorizations
router.get("/authorizations", async (req: AuthRequest, res: Response) => {
  const { patientId, hmoCompanyId, status } = req.query as Record<string, string>;
  const where: any = {};
  if (patientId) where.patientId = patientId;
  if (hmoCompanyId) where.hmoCompanyId = hmoCompanyId;
  if (status) where.status = status;

  const auths = await prisma.hmoAuthorization.findMany({
    where,
    include: {
      patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
      hmoCompany: { select: { name: true } },
      invoiceLines: {
        include: {
          service: { select: { name: true } },
          drugItem: { select: { genericName: true } }
        }
      }
    },
    orderBy: { createdAt: "desc" },
  });
  return res.json(auths);
});

// POST /api/hmo/request-authorization
// Sends a single batch WhatsApp message to the HMO for all services on an invoice.
router.post(
  "/request-authorization",
  authorize(UserRole.CASHIER, UserRole.ADMIN, UserRole.RECEPTIONIST),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientId, hmoCompanyId, membershipNo, services, message } = req.body;
      // services: { invoiceLineId?: string, description: string }[]

    if (!patientId || !hmoCompanyId || !membershipNo || !services || !Array.isArray(services) || services.length === 0) {
      return res.status(400).json({ error: "Missing required fields or empty services array" });
    }

    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (!patient) return res.status(404).json({ error: "Patient not found" });

      const descriptions = services.map((s: any) => s.description);
      try {
        await sendHmoAuthorizationRequest(
          hmoCompanyId,
          membershipNo,
          `${patient.firstName} ${patient.lastName}`,
          descriptions,
          message,
          patient.insurancePolicyNo
        );
      } catch (err: any) {
        console.error("[HMO] Failed to send authorization request to WhatsApp API:", err.message);
        return res.status(500).json({ error: `WhatsApp API Error: ${err.message}` });
      }

    const createdAuths: any[] = [];

    // Create PENDING authorization records for each service
    for (const service of services) {
      const auth = await prisma.hmoAuthorization.create({
        data: {
          patientId,
          hmoCompanyId,
          membershipNo,
          serviceId: service.description,
          status: "PENDING",
        }
      });

      if (service.invoiceLineId) {
        await prisma.invoiceLine.update({
          where: { id: service.invoiceLineId },
          data: { hmoAuthorizationId: auth.id }
        });
      }
      createdAuths.push(auth);
    }

    // Recalculate invoice if any invoice line IDs were modified
    if (services.length > 0 && services[0].invoiceLineId) {
      const firstLine = await prisma.invoiceLine.findUnique({
        where: { id: services[0].invoiceLineId }
      });
      if (firstLine) {
        await recalculateInsuranceInvoice(firstLine.invoiceId);
      }
    }

    // SIMULATED: HMO replies asynchronously with a raw text message.
    // Only trigger simulation if keys are mock or not set.
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const isMock = !accessToken || accessToken === "mock_whatsapp_token_456" || accessToken === "simulated_token" || accessToken === "mock_whatsapp_key_456" || accessToken === "simulated_key";

    if (isMock) {
      setTimeout(async () => {
        try {
          const rawMessage = await simulateHmoReply(hmoCompanyId, membershipNo, descriptions);
          for (const auth of createdAuths) {
            await prisma.hmoAuthorization.update({
              where: { id: auth.id },
              data: {
                status: "REVIEW_REQUIRED",
                rawMessage, // Same raw message for all; cashier reads and assigns per-service codes
              }
            });
          }
          console.log(`[Webhook] HMO raw reply received. ${createdAuths.length} authorizations now in REVIEW_REQUIRED state.`);
        } catch (e) {
          console.error("HMO simulation failed", e);
        }
      }, 100);
    }

      return res.status(201).json(createdAuths);
    } catch (error: any) {
      console.error("[HMO Request Auth Error]", error);
      return res.status(500).json({ error: "Internal server error during authorization request" });
    }
  }
);

// PATCH /api/hmo/authorizations/batch-update
// Called by the Cashier after manually reviewing the HMO raw message.
// Accepts an array of { authId, verificationCode, status } objects.
router.patch(
  "/authorizations/batch-update",
  authorize(UserRole.CASHIER, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { updates } = req.body;
    // updates: { authId: string, verificationCode: string, status: "AUTHORIZED" | "DENIED" }[]

    if (!updates || !Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ error: "updates array is required" });
    }

    const results = [];
    const affectedInvoiceIds = new Set<string>();

    for (const update of updates) {
      const { authId, verificationCode, status } = update;
      if (!authId || !status) continue;

      const data: any = {
        status,
        verificationCode: verificationCode || null,
      };

      if (status === "AUTHORIZED") {
        data.authorizedAt = new Date();
        data.revokedAt = null;
      } else if (status === "DENIED") {
        data.verificationCode = null;
        data.authorizedAt = null;
        data.revokedAt = new Date();
      }

      const updated = await prisma.hmoAuthorization.update({
        where: { id: authId as string },
        data,
        include: {
          invoiceLines: true
        }
      });

      for (const line of updated.invoiceLines) {
        affectedInvoiceIds.add(line.invoiceId);
      }

      results.push(updated);
    }

    // Recalculate affected invoices
    for (const invoiceId of affectedInvoiceIds) {
      await recalculateInsuranceInvoice(invoiceId);
    }

    return res.json(results);
  }

);

// GET /api/hmo/invoices
router.get("/invoices", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const invoices = await prisma.invoice.findMany({
      where: {
        // CORPORATE_DEFERRED has its own desk/page (GET /api/corporate/invoices) —
        // this feed is insurer-specific (WhatsApp/email authorization, HMO claims).
        paymentType: "INSURANCE",
        status: { in: ["DRAFT", "ISSUED", "PAID"] }
      },
      include: {
        patient: { include: { hmoCompany: true } },
        lines: { include: { service: true, drugItem: true } },
        encounter: { select: { doctorId: true, type: true } }
      },
      orderBy: { createdAt: "desc" }
    });

    res.json(invoices);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/hmo/claims — insurance claims register for the HMO desk officer
// (receptionist), who sends a claim's details to the EMR Claims Extension to
// autofill the HMO's own web portal. Was previously only reachable via
// GET /reports/insurance, which is gated to PROPRIETOR/ACCOUNTANT/ADMIN — that
// route is left untouched for their financial reporting; this is the HMO desk's
// own read of the same InsuranceClaim data.
router.get("/claims", authenticate, authorize(UserRole.RECEPTIONIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to } = req.query as Record<string, string>;
    const start = from ? new Date(from) : new Date(new Date().setDate(1));
    const end = to ? new Date(to) : new Date();
    end.setHours(23, 59, 59, 999);

    const claims = await prisma.insuranceClaim.findMany({
      where: { createdAt: { gte: start, lte: end } },
      include: {
        invoice: {
          include: {
            patient: { select: { firstName: true, lastName: true, hospitalNumber: true, insurancePolicyNo: true } },
            lines: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ claims });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/hmo/invoices/:id/approve
router.post("/invoices/:id/approve", authenticate, authorize(UserRole.RECEPTIONIST), async (req: AuthRequest, res: Response) => {
  try {
    const invoiceId = req.params.id as string;
    const { approvedLineIds, approvedLines, rejectedLineIds } = req.body;
    
    console.log(`[HMO APPROVE] Starting review for invoice ${invoiceId}`);
    console.log(`[HMO APPROVE] Approved lines data:`, approvedLines);
    console.log(`[HMO APPROVE] Approved line IDs (legacy): ${JSON.stringify(approvedLineIds)}`);
    console.log(`[HMO APPROVE] Rejected line IDs: ${JSON.stringify(rejectedLineIds)}`);

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { lines: true }
    });

    if (!invoice) return res.status(404).json({ error: "Invoice not found" });

    console.log(`[HMO APPROVE] Invoice found: encounterId=${invoice.encounterId}, paymentType=${invoice.paymentType}, totalLines=${invoice.lines.length}`);

    const patientData = await prisma.patient.findUnique({ where: { id: invoice.patientId } });

    // 1. Mark Approved lines
    if (approvedLines && approvedLines.length > 0) {
      for (const line of approvedLines) {
        await prisma.invoiceLine.update({
          where: { id: line.id },
          data: { 
            approvalStatus: "APPROVED",
            authCode: line.authCode || null,
            authorizedDays: line.authorizedDays || null
          }
        });
      }
      console.log(`[HMO APPROVE] Marked ${approvedLines.length} lines as APPROVED with auth data`);
    } else if (approvedLineIds && approvedLineIds.length > 0) {
      await prisma.invoiceLine.updateMany({
        where: { id: { in: approvedLineIds as string[] } },
        data: { approvalStatus: "APPROVED" }
      });
      console.log(`[HMO APPROVE] Marked ${approvedLineIds.length} lines as APPROVED`);
    }

    // 2. Mark Rejected lines
    if (rejectedLineIds && rejectedLineIds.length > 0) {
      await prisma.invoiceLine.updateMany({
        where: { id: { in: rejectedLineIds as string[] } },
        data: { approvalStatus: "REJECTED" }
      });
    }

    // 3. Move rejected lines to a new OUT_OF_POCKET invoice
    if (rejectedLineIds && rejectedLineIds.length > 0) {
      const rejectedLines = invoice.lines.filter((l) => (rejectedLineIds as string[]).includes(l.id));
      const outOfPocketTotal = rejectedLines.reduce((acc: number, l: any) => acc + Number(l.totalPrice), 0);

      const invoiceNo = await generateInvoiceNumber();
      const newInvoice = await prisma.invoice.create({
        data: {
          invoiceNo,
          patientId: invoice.patientId,
          totalAmount: outOfPocketTotal,
          netAmount: outOfPocketTotal,
          balanceDue: outOfPocketTotal,
          paymentType: "OUT_OF_POCKET",
          status: "ISSUED",
          issuedAt: new Date(),
          // Store source encounter ID so payment processing can route items to queues after cashier clears
          notes: JSON.stringify({ source: "HMO_REJECTED", sourceEncounterId: invoice.encounterId })
        }
      });

      // Re-link lines to new invoice AND reset approvalStatus to PENDING
      // so the cashier sees them as normal billable items (not marked "REJECTED")
      await prisma.invoiceLine.updateMany({
        where: { id: { in: rejectedLineIds as string[] } },
        data: { invoiceId: newInvoice.id, approvalStatus: "PENDING" }
      });

      // Notify the cashier of the new out-of-pocket invoice
      const opPatientName = `${patientData?.firstName ?? ""} ${patientData?.lastName ?? ""}`.trim();
      await notifyRoles(
        [UserRole.CASHIER, UserRole.ACCOUNTANT],
        NotificationType.INVOICE_GENERATED,
        "Out-of-Pocket Invoice Generated",
        `Invoice ${newInvoice.invoiceNo} (₦${outOfPocketTotal}) generated for ${opPatientName} — HMO-rejected items.`,
        {
          invoiceId: newInvoice.id,
          invoiceNo: newInvoice.invoiceNo,
          patientName: opPatientName,
          amount: outOfPocketTotal,
        }
      );
    }

    // 4. Recalculate original insurance invoice
    const remainingLines = await prisma.invoiceLine.findMany({ where: { invoiceId: invoiceId } });
    const newTotal = remainingLines.reduce((acc: number, l: any) => acc + Number(l.totalPrice), 0);
    const allApproved = remainingLines.every((l: any) => l.approvalStatus === "APPROVED");
    
    console.log(`[HMO APPROVE] Remaining lines on original invoice: ${remainingLines.length}`);
    console.log(`[HMO APPROVE] Remaining line statuses: ${JSON.stringify(remainingLines.map(l => ({ id: l.id, desc: l.description, approvalStatus: l.approvalStatus })))}`);
    console.log(`[HMO APPROVE] All approved: ${allApproved}, new total: ${newTotal}`);

    await prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        totalAmount: newTotal,
        netAmount: newTotal,
        // Once every remaining line is approved, the patient owes nothing further on
        // this invoice — the employer/insurer settles it outside this system. Leaving
        // balanceDue at the full newTotal even when allApproved made a fully-cleared
        // invoice still look unpaid everywhere balanceDue is checked.
        balanceDue: allApproved ? 0 : newTotal,
        status: allApproved ? "PAID" : invoice.status,
        isClearedToQueue: allApproved,
        // INSURANCE and CORPORATE_DEFERRED never go through a cashier payment, so this
        // approve action is the only place their admission ever gets cleared — without
        // this, an admitted patient's invoice can be fully approved here and their
        // Admission still sits stuck at PENDING_PAYMENT forever (see the admission
        // advancement below, which depends on this flag the same way the ward-clearance-
        // request approve flow in billingController.ts does).
        isClearedForInpatient: allApproved ? true : invoice.isClearedForInpatient,
        clearedById: req.user!.id,
        clearedAt: new Date(),
      }
    });

    // Keep any MedicalReport riding on this invoice in sync — this is the only other
    // place (besides an actual cashier payment in paymentsController.ts) an invoice
    // can become fully cleared, and that cashier-only sync left a corporate/insurance
    // medical report stuck showing "Pending Payment" forever once approved here.
    if (allApproved) {
      // Moves on a Visit still in WAITING_PAYMENT on this invoice (a registration fee
      // or a direct-lab visit), covering INSURANCE and CORPORATE_DEFERRED patients the
      // same way a cashier payment covers OUT_OF_POCKET/FAMILY_ACCOUNT ones.
      await advanceVisitAfterPayment(invoiceId);
      try {
        await (prisma as any).medicalReport.updateMany({
          where: {
            OR: [
              { billId: invoiceId },
              { patientId: invoice.patientId, paymentStatus: "PENDING_PAYMENT" }
            ]
          },
          data: { paymentStatus: "PAID", status: "ISSUED" }
        });
      } catch (err) {
        console.error("Error clearing medical report payment (HMO/corporate approve):", err);
      }

      // Advance a stuck inpatient admission — this route is the only clearance step
      // INSURANCE/CORPORATE_DEFERRED admissions ever go through (no cashier payment).
      if (invoice.encounterId) {
        const pendingAdmission = await prisma.admission.findFirst({
          where: { encounterId: invoice.encounterId, status: "PENDING_PAYMENT" },
          include: { patient: true },
        });
        if (pendingAdmission) {
          await prisma.admission.update({
            where: { id: pendingAdmission.id },
            data: { status: "PENDING_BED_ASSIGNMENT" },
          });
          await notifyRoles(
            [UserRole.NURSE],
            NotificationType.GENERAL,
            "New Admission Ready",
            `Patient ${pendingAdmission.patient.firstName} ${pendingAdmission.patient.lastName} has been cleared and needs a bed assignment.`,
            { admissionId: pendingAdmission.id }
          );
        }
      }
    }

    console.log(`[HMO APPROVE] Invoice updated: status=${allApproved ? "PAID" : invoice.status}, isClearedToQueue=${allApproved}`);

    const hasApprovedLines = (approvedLineIds && approvedLineIds.length > 0) || (approvedLines && approvedLines.length > 0);
    if (hasApprovedLines && invoice.encounterId) {
      console.log(`[HMO APPROVE] Broadcasting cleared services for encounter ${invoice.encounterId}`);
      await broadcastClearedServicesForEncounter(invoice.encounterId, false);
    } else {
      console.log(`[HMO APPROVE] Skipping broadcast: approvedLines=${hasApprovedLines}, encounterId=${invoice.encounterId}`);
    }

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/hmo/invoices/:id/send-email
router.post("/invoices/:id/send-email", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const invoiceId = req.params.id as string;
    const { text, subject: emailSubject } = req.body;
    
    if (!text) return res.status(400).json({ error: "Email text is required" });

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { patient: { include: { hmoCompany: true } } }
    });

    if (!invoice) return res.status(404).json({ error: "Invoice not found" });

    const hmoEmail = invoice.patient.hmoCompany?.contactEmail;
    const targetEmail = hmoEmail && hmoEmail.includes("@") ? hmoEmail : process.env.HMO_TEST_EMAIL;

    // No target email available
    if (!targetEmail) {
      return res.status(400).json({ 
        error: "No email address configured for this HMO company. Please update the HMO company record with a valid Contact Email." 
      });
    }

    const mailSubject = emailSubject || 
      `Authorization Request: ${invoice.patient.firstName} ${invoice.patient.lastName} (${invoice.patient.hospitalNumber}) [INV-${invoice.invoiceNo}]`;

    // ── Gmail API (HTTPS, works on Railway) ─────────────────────────────────
    // Railway blocks all outbound SMTP ports (25, 465, 587).
    // The Gmail API uses HTTPS (port 443) which is always open.
    if (!process.env.GMAIL_USER || !process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.GMAIL_REFRESH_TOKEN) {
      console.log(`[HMO Email MOCK] To: ${targetEmail}\nSubject: ${mailSubject}\n\n${text}`);
      
      // Log mock to DB
      await prisma.hmoEmailLog.create({
        data: { invoiceId, type: "SENT", subject: mailSubject, body: text }
      });

      return res.json({ 
        success: true, 
        mocked: true, 
        message: "Email logged to server console (Gmail API credentials not fully configured)." 
      });
    }

    const { google } = await import("googleapis");

    const oAuth2Client = new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      "https://developers.google.com/oauthplayground"
    );

    oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });

    const gmail = google.gmail({ version: "v1", auth: oAuth2Client });
    const fromAddress = process.env.GMAIL_USER;

    // Construct raw email message (RFC 2822 format)
    const utf8Subject = `=?utf-8?B?${Buffer.from(mailSubject).toString("base64")}?=`;
    const messageParts = [
      `From: "${await hospitalBrand("Horama Specialist Hospital")}" <${fromAddress}>`,
      `To: ${targetEmail}`,
      `Subject: ${utf8Subject}`,
      "Content-Type: text/plain; charset=utf-8",
      "MIME-Version: 1.0",
      "",
      text
    ];
    const message = messageParts.join("\n");

    // Encode in base64url format
    const encodedMessage = Buffer.from(message)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const response = await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: encodedMessage,
      },
    });

    // Log the sent email to the database
    await prisma.hmoEmailLog.create({
      data: { invoiceId, type: "SENT", subject: mailSubject, body: text }
    });

    console.log(`[HMO Email] Sent to ${targetEmail} via Gmail API, Message ID: ${response.data.id}`);
    res.json({ success: true, sentTo: targetEmail, messageId: response.data.id });
  } catch (err: any) {
    // If it's a Google API error, it might be nested
    const detail = err.response?.data?.error?.message || err.message;
    console.error("[HMO Email] Send failed:", detail);
    res.status(502).json({ 
      error: `Email could not be sent: ${detail}` 
    });
  }
});

// GET /api/hmo/invoices/:id/email-logs
router.get("/invoices/:id/email-logs", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const invoiceId = req.params.id as string;
    const logs = await prisma.hmoEmailLog.findMany({
      where: { invoiceId },
      orderBy: { createdAt: "asc" }
    });
    res.json(logs);
  } catch (error) {
    console.error("[HMO Email] Fetch logs failed:", error);
    res.status(500).json({ error: "Failed to fetch email logs" });
  }
});

// GET /api/hmo/admissions
router.get("/admissions", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const admissions = await prisma.admission.findMany({
      where: {
        status: { not: "DISCHARGED" },
        patient: { hmoCompanyId: { not: null } }
      },
      include: {
        patient: { include: { hmoCompany: true } },
        ward: true,
        bed: true
      },
      orderBy: { admissionDate: "desc" }
    });

    const encounterIds = admissions.map(a => a.encounterId);
    const invoices = await prisma.invoice.findMany({
      where: { encounterId: { in: encounterIds } },
      include: {
        lines: {
          where: {
            description: { startsWith: "Admission Fee" },
            approvalStatus: "APPROVED"
          }
        }
      }
    });

    // Process admissions to calculate expiration
    const results = admissions.map(adm => {
      const invoice = invoices.find(inv => inv.encounterId === adm.encounterId);
      // Find the admission line with authorizedDays
      let authDays = 0;
      let authCode = null;
      if (invoice?.lines) {
        const line = invoice.lines.find((l: any) => l.authorizedDays);
        if (line) {
          authDays = line.authorizedDays || 0;
          authCode = line.authCode || null;
        }
      }

      const expirationDate = new Date(adm.admissionDate);
      if (authDays > 0) {
        expirationDate.setDate(expirationDate.getDate() + authDays);
      }

      return {
        id: adm.id,
        patientName: `${adm.patient.firstName} ${adm.patient.lastName}`,
        hospitalNumber: adm.patient.hospitalNumber,
        hmoCompany: adm.patient.hmoCompany?.name,
        admissionDate: adm.admissionDate,
        wardName: adm.ward?.name || "Unassigned",
        bedName: adm.bed?.bedNo || "Unassigned",
        authorizedDays: authDays,
        authCode,
        expirationDate: authDays > 0 ? expirationDate : null
      };
    });

    res.json(results);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/hmo/admissions/:id/request-extension
router.post("/admissions/:id/request-extension", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const admissionId = req.params.id as string;
    const { text, subject } = req.body;
    
    if (!text) return res.status(400).json({ error: "Email text is required" });

    const admission = await prisma.admission.findUnique({
      where: { id: admissionId },
      include: { patient: { include: { hmoCompany: true } } }
    });

    if (!admission) return res.status(404).json({ error: "Admission not found" });

    const invoice = await prisma.invoice.findFirst({
      where: { encounterId: admission.encounterId }
    });

    const hmoEmail = admission.patient.hmoCompany?.contactEmail;
    if (!hmoEmail) return res.status(400).json({ error: "Patient's HMO Company does not have a contact email configured" });

    const emailSubject = subject || `Extension of Admission Request - ${admission.patient.firstName} ${admission.patient.lastName} (${admission.patient.hospitalNumber})`;

    // Re-use logic from invoices endpoint or your mail service
    const { sendEmail } = require("@/services/mailService");
    await sendEmail({
      to: hmoEmail,
      subject: emailSubject,
      text: text,
      html: `<div style="font-family: sans-serif; font-size: 14px; color: #333; line-height: 1.6; white-space: pre-wrap;">${text}</div>`
    });

    // Log the communication
    if (invoice) {
      await prisma.hmoEmailLog.create({
        data: {
          invoiceId: invoice.id,
          type: "SENT",
          subject: emailSubject,
          body: text
        }
      });
    }

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
