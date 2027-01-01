// Paystack TEST payments for the sample (demo) hospital. Money rules live in services/paystack.ts.
// - An administrator saves the hospital's Paystack Test Secret Key (sk_test_ only), encrypted at rest.
// - A cashier makes a Paystack payment (link, card-only, bank transfer, or the card machine) for a bill.
// - Paystack's signed webhook or the cashier's "Check payment" re-verifies with Paystack and posts once.
import { Router, Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import {
  PaystackError, fail, storageKey, seal, savedKey, keyShape, paystack, settle, lockBillForCollection,
  terminalFeatureOn, testCustomerEmail, MIN_NAIRA, MAX_NAIRA, lockSameKey, changeKeyWhenIdle, unseal } from "../services/paystack";

const router = Router();

const send = (res: Response, e: unknown, what: string) => {
  if (e instanceof PaystackError) return res.status(e.message.startsWith("Another payment") || e.message.startsWith("A Paystack payment is open") ? 409 : 400).json({ error: e.message, kind: e.kind });
  console.error(`[Paystack TEST] ${what} failed`);
  return res.status(500).json({ error: `Could not ${what}. Try again.` });
};

// ── Webhook (no login; signed by Paystack with the Test Secret Key) ─────────────────────────
router.post("/webhook", async (req: Request, res: Response) => {
  const key = await savedKey().catch(() => null);
  const raw: Buffer | undefined = (req as any).rawBody;
  const sig = req.headers["x-paystack-signature"];
  if (!key || !raw || typeof sig !== "string") return res.sendStatus(401);
  const want = crypto.createHmac("sha512", key).update(raw).digest("hex");
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return res.sendStatus(401);
  const event = String(req.body?.event || ""), d = req.body?.data || {};
  if (event !== "charge.success" && event !== "paymentrequest.success") return res.sendStatus(200);
  try {
    const ors: any[] = [];
    if (typeof d.reference === "string") ors.push({ reference: d.reference });
    if (typeof d.request_code === "string") ors.push({ requestCode: d.request_code });
    if (typeof d.offline_reference === "string") ors.push({ offlineReference: d.offline_reference });
    if (event === "paymentrequest.success" && Number.isSafeInteger(Number(d.id))) ors.push({ requestId: BigInt(d.id) });
    const row = ors.length ? await prisma.paystackTransaction.findFirst({ where: { OR: ors } }) : null;
    if (!row) {
      // Keep identifiers only, for reconciliation. No card, customer or amount details are stored.
      await prisma.paystackEvent.create({ data: { event, reference: typeof d.reference === "string" ? d.reference.slice(0, 120) : null,
        requestCode: typeof d.request_code === "string" ? d.request_code.slice(0, 120) : null } });
      return res.sendStatus(200);
    }
    await settle(row.reference);
    return res.sendStatus(200);
  } catch {
    console.error("[Paystack TEST] webhook could not settle a payment");
    return res.sendStatus(500); // Paystack retries; settlement is all-or-nothing, so a retry can finish it
  }
});

router.use(authenticate);
const ADMINS = [UserRole.ADMIN, UserRole.PROPRIETOR];
const CASHIERS = [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN, UserRole.PROPRIETOR];

function webhookUrl(req: Request) {
  const base = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  return base + "/api/paystack/webhook";
}

// Is Paystack TEST ready? Any signed-in staff may ask (screens only).
router.get("/status", async (req: Request, res: Response) => {
  const row = await prisma.paystackSettings.findUnique({ where: { id: "default" } }).catch(() => null);
  const review = await prisma.paystackTransaction.count({ where: { needsReview: true } }).catch(() => 0);
  res.json({ available: !!storageKey(), connected: !!row, keyHint: row?.keyHint || null, verifiedAt: row?.verifiedAt || null, webhookUrl: webhookUrl(req),
    terminalFeature: terminalFeatureOn(), terminal: terminalFeatureOn() && row?.terminalId ? { id: row.terminalId, name: row.terminalName } : null, needsReview: review });
});

async function checkPassword(req: AuthRequest, password: unknown) {
  if (typeof password !== "string" || !password) fail("Enter your password.");
  const u = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { passwordHash: true } as any }) as any;
  if (!u?.passwordHash || !await bcrypt.compare(password as string, u.passwordHash)) fail("That password is not correct.");
}
// S5: a different account would no longer verify or accept webhooks for payments already open.
async function refuseWhileOpen(what: string) {
  const open = await prisma.paystackTransaction.count({ where: { status: "PENDING" } });
  if (open) fail(`${open} Paystack payment${open === 1 ? " is" : "s are"} still open. Check or cancel ${open === 1 ? "it" : "them"} on the bill before you ${what}.`);
}

router.post("/connect", authorize(...ADMINS), async (req: AuthRequest, res: Response) => {
  try {
    if (!storageKey()) fail("Paystack is not switched on for this server.");
    const key = keyShape(req.body?.secretKey);
    await checkPassword(req, req.body?.password);
    const before = await savedKey();
    if (before && before !== key) await refuseWhileOpen("replace the key"); // early answer; checked again under the lock
    const list = await paystack(key, "/transaction?perPage=1");
    if (!Array.isArray(list) || list.some((t: any) => t?.domain !== "test")) fail("This key lists live transactions. Use a Paystack Test Secret Key.");
    const result = { changed: false, hadKey: false };
    const write = async (tx: any) => {
      const row = await tx.paystackSettings.findUnique({ where: { id: "default" } });
      let current: string | null = null;
      try { current = row ? unseal(row.encryptedKey) : null; } catch { current = null; }
      const changed = !current || current !== key;
      result.changed = changed; result.hadKey = !!current;
      const data = { encryptedKey: seal(key), keyHint: "sk_test_…" + key.slice(-4), verifiedAt: new Date(), verifiedById: req.user!.id,
        ...(changed ? { terminalId: null, terminalName: null } : {}) };
      await tx.paystackSettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
    };
    // S5: a different key is saved only under the key row's lock with nothing open; the same key just refreshes.
    if (before === key) await prisma.$transaction(write); else await changeKeyWhenIdle("replace the key", write);
    const data = { keyHint: "sk_test_…" + key.slice(-4) };
    res.json({ connected: true, keyHint: data.keyHint, webhookUrl: webhookUrl(req), terminalCleared: result.changed && result.hadKey });
  } catch (e) { send(res, e, "connect Paystack"); }
});

router.post("/disconnect", authorize(...ADMINS), async (req: AuthRequest, res: Response) => {
  try {
    await checkPassword(req, req.body?.password);
    await changeKeyWhenIdle("disconnect Paystack", async tx => { await tx.paystackSettings.deleteMany({ where: { id: "default" } }); });
    res.json({ connected: false });
  } catch (e) { send(res, e, "disconnect Paystack"); }
});

// Open and recent Paystack payments for one bill.
router.get("/invoices/:invoiceId", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  const links = await prisma.paystackTransaction.findMany({ where: { invoiceId: String(req.params.invoiceId) }, orderBy: { createdAt: "desc" }, take: 5 });
  res.json(links.map(l => ({ reference: l.reference, amount: l.amount, status: l.status, channel: l.channel,
    url: l.status === "PENDING" && l.channel !== "terminal" ? l.authorizationUrl : null, createdAt: l.createdAt, paidAt: l.paidAt,
    billAmount: l.billAmount, walletAmount: l.walletAmount, needsReview: l.needsReview, reviewNote: l.reviewNote })));
});

function parseAmount(raw: unknown, balance: number) {
  const amount = raw === undefined || raw === "" || raw === null ? balance : Math.round(Number(raw) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) fail("Enter the amount the patient wants to pay.");
  if (amount < MIN_NAIRA || amount > MAX_NAIRA) fail(`Enter an amount from ₦${MIN_NAIRA.toLocaleString()} to ₦${MAX_NAIRA.toLocaleString()}.`);
  return amount;
}
async function loadBill(invoiceId: string) {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { patient: true } });
  if (!inv) fail("Bill not found.");
  if (inv!.paymentType === "INSURANCE") fail("Insurance bills are settled by the HMO, not through Paystack.");
  if (!(Number(inv!.balanceDue) > 0)) fail("This bill has nothing left to pay.");
  return inv!;
}
/** Reserve the bill for this collection (S2): under its row lock, nothing open and no cashier mid-payment. */
async function reserve(invoiceId: string) { await prisma.$transaction(tx => lockBillForCollection(tx, invoiceId, { takeLease: true })); }
async function release(invoiceId: string) { await prisma.invoice.updateMany({ where: { id: invoiceId }, data: { collectingUntil: null } }); }

// Make a Paystack checkout for any amount. channel: card (POS / ATM card) | bank_transfer | any.
router.post("/invoices/:invoiceId/link", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  const invoiceId = String(req.params.invoiceId);
  let reserved = false;
  try {
    const key = await savedKey(); if (!key) fail("Paystack is not connected. An administrator connects it in Settings → Paystack TEST.");
    const inv = await loadBill(invoiceId);
    const amount = parseAmount(req.body?.amount, Number(inv.balanceDue));
    const channel = req.body?.channel === "card" || req.body?.channel === "bank_transfer" ? req.body.channel as string : null;
    await reserve(invoiceId); reserved = true;
    const reference = "SPX-" + inv.invoiceNo.replace(/[^A-Za-z0-9]/g, "") + "-" + crypto.randomBytes(4).toString("hex");
    const webBase = (process.env.FRONTEND_URL || "").replace(/\/$/, "");
    const t = await paystack(key!, "/transaction/initialize", { method: "POST", body: {
      email: testCustomerEmail(inv.patientId), amount: Math.round(amount * 100), currency: "NGN", reference, ...(channel ? { channels: [channel] } : {}),
      ...(webBase ? { callback_url: `${webBase}/cashier/invoices/${inv.id}` } : {}),
      metadata: { source: "Zakatech EMR sample (TEST)" },
    } });
    if (typeof t?.authorization_url !== "string" || !t.authorization_url.startsWith("https://")) fail("Paystack did not return a payment page.");
    await prisma.$transaction(async tx => {
      await lockSameKey(tx, key!); // S5: refuse if the key changed while Paystack was asked; the page is never shown
      await tx.paystackTransaction.create({ data: { invoiceId, reference, amount, channel, authorizationUrl: t.authorization_url, createdById: req.user!.id } });
      await tx.invoice.update({ where: { id: invoiceId }, data: { collectingUntil: null } });
    });
    reserved = false;
    res.json({ reference, url: t.authorization_url, amount, channel });
  } catch (e: any) {
    if (e?.code === "P2002") return res.status(409).json({ error: "Another Paystack payment was just started for this bill. Refresh the page." });
    send(res, e, "make the payment link");
  } finally { if (reserved) await release(invoiceId).catch(() => undefined); }
});

// Ask Paystack now instead of waiting for the webhook.
router.post("/links/:reference/check", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  try {
    const r = await settle(String(req.params.reference));
    const message = r.status === "PAID" ? (r.lateAfter ? "Paystack received this payment after the link was closed. It was recorded (usually into the wallet) and flagged for review." : "Paid. The payment has been recorded.")
      : r.status === "PENDING" ? "Not paid yet. Paystack has no successful payment for this link."
      : r.status === "FAILED" ? "The payment failed on Paystack. Make a new link to try again." : "This link was cancelled and Paystack shows no payment on it.";
    res.json({ status: r.status, message });
  } catch (e) { send(res, e, "check the payment"); }
});

// Cancel (S3): ask Paystack first; a terminal request must be archived by Paystack before it is released.
router.post("/links/:reference/cancel", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  try {
    const reference = String(req.params.reference);
    const r = await settle(reference);
    if (r.status !== "PENDING") return res.json({ status: r.status, message: r.status === "PAID" ? "This payment was already made, so it was recorded instead of cancelled." : "This payment is already closed." });
    const row = await prisma.paystackTransaction.findUnique({ where: { reference } });
    if (row?.channel === "terminal" && row.requestCode) {
      const key = await savedKey(); if (!key) fail("Connect Paystack first.");
      try { await paystack(key!, "/paymentrequest/archive/" + encodeURIComponent(row.requestCode), { method: "POST" }); }
      catch { fail("Paystack did not confirm the terminal request was closed, so it stays open. Press cancel on the terminal, then click Check payment."); }
    }
    const done = await prisma.paystackTransaction.updateMany({ where: { reference, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (done.count !== 1) {
      const now = await prisma.paystackTransaction.findUnique({ where: { reference }, select: { status: true } });
      return res.json({ status: now?.status, message: now?.status === "PAID" ? "This payment was made while cancelling, so it was recorded." : "This payment is already closed." });
    }
    res.json({ status: "CANCELLED", message: row?.channel === "terminal"
      ? "Terminal payment cancelled. If Paystack later confirms a payment on it, the EMR records it and flags it for review."
      : "Link cancelled. If the patient still pays on it, the EMR records the money (into the wallet if the bill is paid) and flags it for review." });
  } catch (e) { send(res, e, "cancel the payment"); }
});

// Mark a flagged late payment as checked.
router.post("/links/:reference/reviewed", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  await prisma.paystackTransaction.updateMany({ where: { reference: String(req.params.reference), needsReview: true }, data: { needsReview: false } });
  res.json({ ok: true });
});

// ── Paystack Terminal (card machine) — off until Paystack confirms TEST support (S4) ─────────
function terminalOn() { if (!terminalFeatureOn()) fail("Card machine support is switched off until it has been tested with Paystack."); }

router.get("/terminals", authorize(...ADMINS), async (_req: AuthRequest, res: Response) => {
  try {
    terminalOn();
    const key = await savedKey(); if (!key) fail("Connect Paystack first.");
    const list = await paystack(key!, "/terminal");
    res.json((Array.isArray(list) ? list : []).map((t: any) => ({ id: String(t.terminal_id), name: String(t.name || t.serial_number || t.terminal_id), serial: t.serial_number || null, status: t.status || null })));
  } catch (e) { send(res, e, "list Paystack terminals"); }
});
router.post("/terminal", authorize(...ADMINS), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.body?.terminalId;
    if (id === null || id === "") {
      await prisma.paystackSettings.updateMany({ where: { id: "default" }, data: { terminalId: null, terminalName: null } });
      return res.json({ terminal: null });
    }
    terminalOn();
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{2,64}$/.test(id)) fail("Choose a terminal from the list.");
    const key = await savedKey(); if (!key) fail("Connect Paystack first.");
    const t = await paystack(key!, "/terminal/" + encodeURIComponent(id));
    const name = String(t?.name || t?.serial_number || id).slice(0, 80);
    await prisma.paystackSettings.update({ where: { id: "default" }, data: { terminalId: id, terminalName: name } });
    res.json({ terminal: { id, name } });
  } catch (e) { send(res, e, "choose the terminal"); }
});

// Cashier: send this bill's amount to the hospital's Paystack terminal.
router.post("/invoices/:invoiceId/terminal", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  const invoiceId = String(req.params.invoiceId);
  let reserved = false;
  try {
    terminalOn();
    const settings = await prisma.paystackSettings.findUnique({ where: { id: "default" } });
    const key = await savedKey();
    if (!key || !settings) fail("Paystack is not connected. An administrator connects it in Settings → Paystack TEST.");
    if (!settings!.terminalId) fail("No Paystack terminal is chosen. An administrator chooses it in Settings → Paystack TEST.");
    const inv = await loadBill(invoiceId);
    const amount = parseAmount(req.body?.amount, Number(inv.balanceDue));
    await reserve(invoiceId); reserved = true;

    const tid = encodeURIComponent(settings!.terminalId!);
    const presence = await paystack(key!, `/terminal/${tid}/presence`);
    if (presence?.online !== true) fail(`The Paystack terminal (${settings!.terminalName}) is offline. Switch it on and connect it to the internet.`);
    if (presence?.available !== true) fail(`The Paystack terminal (${settings!.terminalName}) is busy with another payment. Finish or cancel that first.`);

    const customer = await paystack(key!, "/customer", { method: "POST", body: { email: testCustomerEmail(inv.patientId) } });
    const pr = await paystack(key!, "/paymentrequest", { method: "POST", body: {
      customer: customer?.customer_code, amount: Math.round(amount * 100), currency: "NGN", description: "Zakatech EMR sample (TEST)", send_notification: false,
    } });
    if (!Number.isSafeInteger(Number(pr?.id)) || typeof pr?.offline_reference !== "string" || typeof pr?.request_code !== "string") fail("Paystack did not create the terminal payment.", "refused");
    const reference = "PR-" + pr.offline_reference;
    try { await prisma.$transaction(async tx => { await lockSameKey(tx, key!); }); }
    catch (keyChanged) {
      // Nothing was pushed to the terminal yet, so nothing can be charged; close the request with the old key.
      await paystack(key!, "/paymentrequest/archive/" + encodeURIComponent(pr.request_code), { method: "POST" }).catch(() => undefined);
      throw keyChanged;
    }
    await prisma.$transaction(async tx => {
      await lockSameKey(tx, key!);
      await tx.paystackTransaction.create({ data: { invoiceId, reference, amount, channel: "terminal", requestId: BigInt(pr.id), requestCode: pr.request_code,
        offlineReference: pr.offline_reference, authorizationUrl: "https://paystack.com/terminal", createdById: req.user!.id } });
      await tx.invoice.update({ where: { id: invoiceId }, data: { collectingUntil: null } });
    });
    reserved = false;
    try {
      await paystack(key!, `/terminal/${tid}/event`, { method: "POST", body: { type: "invoice", action: "process", data: { id: Number(pr.id), reference: pr.offline_reference } } });
    } catch (pushError) {
      // Only an explicit refusal, followed by Paystack confirming the archive, frees the bill. A timeout stays open (S3).
      if (pushError instanceof PaystackError && pushError.kind === "refused") {
        let archived = false;
        try { await paystack(key!, "/paymentrequest/archive/" + encodeURIComponent(pr.request_code), { method: "POST" }); archived = true; } catch { /* stays open */ }
        if (archived) await prisma.paystackTransaction.updateMany({ where: { reference, status: "PENDING" }, data: { status: "CANCELLED" } });
        fail(archived ? "The terminal refused the payment, so nothing was charged. Try again." : "The terminal refused the payment and Paystack did not confirm it was closed. It stays open: click Check payment.", "refused");
      }
      return res.status(202).json({ reference, amount, terminal: settings!.terminalName, uncertain: true,
        message: "Paystack did not confirm the terminal received the amount. It stays open: look at the terminal, then click Check payment or Cancel." });
    }
    res.json({ reference, amount, terminal: settings!.terminalName });
  } catch (e: any) {
    if (e?.code === "P2002") return res.status(409).json({ error: "Another Paystack payment was just started for this bill. Refresh the page." });
    send(res, e, "send the amount to the terminal");
  } finally { if (reserved) await release(invoiceId).catch(() => undefined); }
});

export default router;
