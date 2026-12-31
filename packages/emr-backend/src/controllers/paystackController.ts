// Paystack TEST payments for the sample (demo) hospital.
// - An administrator saves the hospital's Paystack Test Secret Key (sk_test_ only), encrypted at rest.
// - A cashier makes a Paystack payment link for a bill; the patient pays on Paystack's own page.
// - Paystack's webhook (signed with the key) or the cashier's "Check payment" posts the payment once,
//   after re-checking the transaction with Paystack. Live keys are refused, so no real money moves.
import { Router, Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { postProviderInvoicePayment } from "../services/providerInvoicePayment";
import { notifyRoles } from "../lib/notify";
import { NotificationType } from "@emr/shared";

const router = Router();
const PAYSTACK = "https://api.paystack.co";
const MIN_NAIRA = 100, MAX_NAIRA = 1_000_000;

class PaystackError extends Error {}
const fail = (m: string): never => { throw new PaystackError(m); };

// ── Key storage (AES-256-GCM with PAYSTACK_ENCRYPTION_KEY, 64 hex characters) ──────────────
function storageKey(): Buffer | null {
  const hex = process.env.PAYSTACK_ENCRYPTION_KEY || "";
  return /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, "hex") : null;
}
function seal(plain: string): string {
  const key = storageKey(); if (!key) fail("Paystack is not switched on for this server.");
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key!, iv);
  c.setAAD(Buffer.from("paystack-test-key:v1"));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}
function open(sealed: string): string {
  const key = storageKey(); if (!key) fail("Paystack is not switched on for this server.");
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1") fail("Saved Paystack key cannot be read. Connect Paystack again.");
  const d = crypto.createDecipheriv("aes-256-gcm", key!, Buffer.from(iv, "base64"));
  d.setAAD(Buffer.from("paystack-test-key:v1"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
}
async function savedKey(): Promise<string | null> {
  const row = await prisma.paystackSettings.findUnique({ where: { id: "default" } });
  if (!row) return null;
  try { return open(row.encryptedKey); } catch { return null; }
}

// Plain reasons for a key that cannot be right. Never echoes the key.
function keyShape(k: unknown): string {
  if (typeof k !== "string" || !k.trim()) fail("Enter the Paystack Test Secret Key.");
  const key = (k as string).trim();
  if (/\s/.test(key)) fail("The key contains a space or line break. Copy it again without extra spaces.");
  if (key.startsWith("pk_")) fail("That is the Public Key. Use the Test Secret Key, which starts with sk_test_.");
  if (key.startsWith("sk_live_")) fail("That is a Live Secret Key. Only the Test Secret Key (sk_test_…) is allowed here.");
  if (!key.startsWith("sk_test_")) fail("This is not a Paystack Test Secret Key. It should start with sk_test_.");
  if (!/^sk_test_[a-zA-Z0-9]{32,128}$/.test(key)) fail("The key looks incomplete. Copy the whole Test Secret Key from Paystack again.");
  return key;
}

async function paystack(key: string, path: string, init: { method?: string; body?: unknown } = {}) {
  let r: Awaited<ReturnType<typeof fetch>>;
  try {
    r = await fetch(PAYSTACK + path, {
      method: init.method || "GET", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + key, Accept: "application/json", "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch { return fail("Could not reach Paystack. Try again in a few minutes."); }
  if (r.status === 401 || r.status === 403) fail("Paystack did not accept the key. Check that the current Test Secret Key is saved.");
  const data: any = await r.json().catch(() => null);
  if (!r.ok || data?.status !== true) fail("Paystack refused the request" + (typeof data?.message === "string" ? ": " + data.message.slice(0, 160) : ` (error ${r.status})`) + ".");
  return data.data;
}

const send = (res: Response, e: unknown, what: string) => {
  if (e instanceof PaystackError) return res.status(400).json({ error: e.message });
  console.error(`[Paystack TEST] ${what} failed`);
  return res.status(500).json({ error: `Could not ${what}. Try again.` });
};

// Re-check one transaction with Paystack and post it once. Returns the link's final status.
async function settle(reference: string): Promise<"PAID" | "PENDING" | "FAILED" | "CANCELLED"> {
  const row = await prisma.paystackTransaction.findUnique({ where: { reference } });
  if (!row) fail("Unknown payment link.");
  if (row!.status !== "PENDING") return row!.status as any;
  const key = await savedKey(); if (!key) fail("Connect Paystack in Settings first.");
  let t: any;
  if (row!.channel === "terminal" && row!.requestId) {
    // Card machine: ask Paystack about the payment request that was pushed to the terminal.
    const pr = await paystack(key!, "/paymentrequest/verify/" + row!.requestId.toString());
    if (pr?.domain === "live") fail("Paystack reports this terminal payment as live. Only test payments are allowed here.");
    const paid = pr?.paid === true || pr?.status === "success" || pr?.status === "paid";
    t = { reference, domain: "test", currency: pr?.currency || "NGN", amount: pr?.amount,
      status: paid ? "success" : pr?.status === "failed" ? "failed" : "pending", paid_at: pr?.paid_at };
  } else {
    t = await paystack(key!, "/transaction/verify/" + encodeURIComponent(reference));
  }
  if (t?.reference !== reference || t?.domain !== "test" || t?.currency !== "NGN") fail("Paystack's answer did not match this payment link.");
  if (t.status === "failed") {
    await prisma.paystackTransaction.updateMany({ where: { id: row!.id, status: "PENDING" }, data: { status: "FAILED" } });
    return "FAILED";
  }
  if (t.status !== "success") return "PENDING";
  if (Number(t.amount) !== Math.round(Number(row!.amount) * 100)) fail("Paystack reports a different amount from this payment link. Check it in Paystack before recording anything.");
  // Claim the link exactly once, then post it like any other confirmed online payment.
  const claimed = await prisma.paystackTransaction.updateMany({ where: { id: row!.id, status: "PENDING" }, data: { status: "PAID", paidAt: new Date(t.paid_at || Date.now()) } });
  if (claimed.count !== 1) return "PAID";
  // The patient may pay any amount. Up to the bill's balance goes on the bill (a part payment if less);
  // anything above it goes into the patient's wallet as a deposit, as the cashier desk does.
  const paid = Number(row!.amount);
  const inv = await prisma.invoice.findUnique({ where: { id: row!.invoiceId }, select: { balanceDue: true, patientId: true, invoiceNo: true } });
  const toBill = Math.min(paid, Math.max(0, Number(inv?.balanceDue ?? 0)));
  const toWallet = Math.round((paid - toBill) * 100) / 100;
  const method = row!.channel === "card" || row!.channel === "terminal" ? "POS" : row!.channel === "bank_transfer" ? "BANK_TRANSFER" : "PAYMENT_LINK";
  const how = row!.channel === "terminal" ? "card on the Paystack terminal" : row!.channel === "card" ? "card" : row!.channel === "bank_transfer" ? "bank transfer" : "online";
  if (toBill > 0) await postProviderInvoicePayment(row!.invoiceId, toBill, method, reference, `Paid by ${how} via Paystack TEST (no real money)`, "Paystack TEST");
  if (toWallet > 0 && inv?.patientId) {
    await prisma.$transaction(async tx => {
      await tx.patient.update({ where: { id: inv.patientId }, data: { walletBalance: { increment: toWallet } } });
      await tx.patientWalletTransaction.create({ data: { patientId: inv.patientId, amount: toWallet, type: "DEPOSIT", reference,
        notes: `Paystack TEST: amount above bill ${inv.invoiceNo}`, processedById: null } });
    });
    await notifyRoles([UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.PROPRIETOR], NotificationType.GENERAL, "Patient Wallet Deposit Received",
      `₦${toWallet.toLocaleString()} paid above bill ${inv.invoiceNo} on Paystack TEST was added to the patient's wallet.`, { walletPatientId: inv.patientId });
  }
  return "PAID";
}

// ── Webhook (no login; signed by Paystack with the Test Secret Key) ─────────────────────────
router.post("/webhook", async (req: Request, res: Response) => {
  const key = await savedKey().catch(() => null);
  const raw: Buffer | undefined = (req as any).rawBody;
  const sig = req.headers["x-paystack-signature"];
  if (!key || !raw || typeof sig !== "string") return res.sendStatus(401);
  const want = crypto.createHmac("sha512", key).update(raw).digest("hex");
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return res.sendStatus(401);
  try {
    let ref: string | undefined;
    if (req.body?.event === "paymentrequest.success" && Number.isSafeInteger(Number(req.body?.data?.id))) {
      ref = (await prisma.paystackTransaction.findUnique({ where: { requestId: BigInt(req.body.data.id) } }))?.reference;
    } else if (req.body?.event === "charge.success" && typeof req.body?.data?.reference === "string") {
      ref = (await prisma.paystackTransaction.findUnique({ where: { reference: req.body.data.reference } }))?.reference;
    }
    if (!ref) return res.sendStatus(200);
    await settle(ref);
    return res.sendStatus(200);
  } catch {
    console.error("[Paystack TEST] webhook could not settle a payment");
    return res.sendStatus(500); // Paystack retries
  }
});

router.use(authenticate);
const ADMINS = [UserRole.ADMIN, UserRole.PROPRIETOR];

function webhookUrl(req: Request) {
  const base = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  return base + "/api/paystack/webhook";
}

// Is Paystack TEST ready? Any signed-in staff may ask (screens only).
router.get("/status", async (req: Request, res: Response) => {
  const row = await prisma.paystackSettings.findUnique({ where: { id: "default" } }).catch(() => null);
  res.json({ available: !!storageKey(), connected: !!row, keyHint: row?.keyHint || null, verifiedAt: row?.verifiedAt || null, webhookUrl: webhookUrl(req),
    terminal: row?.terminalId ? { id: row.terminalId, name: row.terminalName } : null });
});

async function checkPassword(req: AuthRequest, password: unknown) {
  if (typeof password !== "string" || !password) fail("Enter your password.");
  const u = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { passwordHash: true } as any }) as any;
  if (!u?.passwordHash || !await bcrypt.compare(password as string, u.passwordHash)) fail("That password is not correct.");
}

router.post("/connect", authorize(...ADMINS), async (req: AuthRequest, res: Response) => {
  try {
    if (!storageKey()) fail("Paystack is not switched on for this server.");
    const key = keyShape(req.body?.secretKey);
    await checkPassword(req, req.body?.password);
    const list = await paystack(key, "/transaction?perPage=1");
    if (!Array.isArray(list) || list.some((t: any) => t?.domain !== "test")) fail("This key lists live transactions. Use a Paystack Test Secret Key.");
    const data = { encryptedKey: seal(key), keyHint: "sk_test_…" + key.slice(-4), verifiedAt: new Date(), verifiedById: req.user!.id };
    await prisma.paystackSettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
    res.json({ connected: true, keyHint: data.keyHint, webhookUrl: webhookUrl(req) });
  } catch (e) { send(res, e, "connect Paystack"); }
});

router.post("/disconnect", authorize(...ADMINS), async (req: AuthRequest, res: Response) => {
  try {
    await checkPassword(req, req.body?.password);
    await prisma.paystackSettings.deleteMany({ where: { id: "default" } });
    res.json({ connected: false });
  } catch (e) { send(res, e, "disconnect Paystack"); }
});

const CASHIERS = [UserRole.CASHIER, UserRole.ACCOUNTANT, UserRole.ADMIN, UserRole.PROPRIETOR];

// Open and recent links for one bill.
router.get("/invoices/:invoiceId", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  const links = await prisma.paystackTransaction.findMany({ where: { invoiceId: String(req.params.invoiceId) }, orderBy: { createdAt: "desc" }, take: 5 });
  res.json(links.map(l => ({ reference: l.reference, amount: l.amount, status: l.status, channel: l.channel, url: l.status === "PENDING" ? l.authorizationUrl : null, createdAt: l.createdAt, paidAt: l.paidAt })));
});

// Make a payment link for the bill's balance (or reuse the open one if the amount still matches).
router.post("/invoices/:invoiceId/link", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  try {
    const key = await savedKey(); if (!key) fail("Paystack is not connected. An administrator connects it in Settings → Paystack TEST.");
    const inv = await prisma.invoice.findUnique({ where: { id: String(req.params.invoiceId) }, include: { patient: true } });
    if (!inv) fail("Bill not found.");
    if (inv!.paymentType === "INSURANCE") fail("Insurance bills are settled by the HMO, not by a payment link.");
    if (!(Number(inv!.balanceDue) > 0)) fail("This bill has nothing left to pay.");
    // Any amount the patient chooses: less than the balance is a part payment, more goes to their wallet.
    const raw = req.body?.amount;
    const balance = raw === undefined || raw === "" ? Number(inv!.balanceDue) : Math.round(Number(raw) * 100) / 100;
    if (!Number.isFinite(balance) || balance <= 0) fail("Enter the amount the patient wants to pay.");
    if (balance < MIN_NAIRA || balance > MAX_NAIRA) fail(`Enter an amount from ₦${MIN_NAIRA.toLocaleString()} to ₦${MAX_NAIRA.toLocaleString()}.`);
    // POS / ATM card → Paystack card checkout; bank transfer → Paystack's transfer account; otherwise every channel.
    const channel = req.body?.channel === "card" || req.body?.channel === "bank_transfer" ? req.body.channel as string : null;
    const open = await prisma.paystackTransaction.findFirst({ where: { invoiceId: inv!.id, status: "PENDING" } });
    if (open) {
      if (Number(open.amount) === balance && (open.channel ?? null) === channel) return res.json({ reference: open.reference, url: open.authorizationUrl, amount: open.amount, channel, reused: true });
      if (Number(open.amount) === balance) fail("A Paystack link for this amount but a different payment method is still open. Check or cancel it first.");
      fail(`A payment link for ₦${Number(open.amount).toLocaleString()} is still open. Check or cancel it first.`);
    }
    const reference = "SPX-" + inv!.invoiceNo.replace(/[^A-Za-z0-9]/g, "") + "-" + crypto.randomBytes(4).toString("hex");
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inv!.patient?.email || "") ? inv!.patient!.email! : (process.env.PAYSTACK_FALLBACK_EMAIL || "patient-payments@zakatechsoftware.com.ng");
    const webBase = (process.env.FRONTEND_URL || "").replace(/\/$/, "");
    const t = await paystack(key!, "/transaction/initialize", { method: "POST", body: {
      email, amount: Math.round(balance * 100), currency: "NGN", reference, ...(channel ? { channels: [channel] } : {}),
      ...(webBase ? { callback_url: `${webBase}/cashier/invoices/${inv!.id}` } : {}),
      metadata: { invoiceNo: inv!.invoiceNo, source: "Zakatech EMR sample (TEST)" },
    } });
    if (typeof t?.authorization_url !== "string" || !t.authorization_url.startsWith("https://")) fail("Paystack did not return a payment page.");
    await prisma.paystackTransaction.create({ data: { invoiceId: inv!.id, reference, amount: balance, channel, authorizationUrl: t.authorization_url, createdById: req.user!.id } });
    res.json({ reference, url: t.authorization_url, amount: balance, channel, reused: false });
  } catch (e: any) {
    if (e?.code === "P2002") return res.status(409).json({ error: "Another payment link was just made for this bill. Refresh the page." });
    send(res, e, "make the payment link");
  }
});

// Ask Paystack now instead of waiting for the webhook.
router.post("/links/:reference/check", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  try {
    const status = await settle(String(req.params.reference));
    const message = status === "PAID" ? "Paid. The payment has been recorded on the bill."
      : status === "PENDING" ? "Not paid yet. Paystack has no successful payment for this link."
      : status === "FAILED" ? "The payment failed on Paystack. Make a new link to try again." : "This link was cancelled.";
    res.json({ status, message });
  } catch (e) { send(res, e, "check the payment"); }
});

router.post("/links/:reference/cancel", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  try {
    // A link that was actually paid must be posted, never cancelled.
    const status = await settle(String(req.params.reference));
    if (status !== "PENDING") return res.json({ status, message: status === "PAID" ? "This link was already paid, so it was recorded instead of cancelled." : "This link is already closed." });
    const row = await prisma.paystackTransaction.findUnique({ where: { reference: String(req.params.reference) } });
    if (row?.channel === "terminal" && row.requestId) {
      const key = await savedKey();
      if (key) await paystack(key, "/paymentrequest/archive/" + row.requestId.toString(), { method: "POST" }).catch(() => null);
    }
    await prisma.paystackTransaction.updateMany({ where: { reference: String(req.params.reference), status: "PENDING" }, data: { status: "CANCELLED" } });
    res.json({ status: "CANCELLED", message: row?.channel === "terminal" ? "Terminal payment cancelled. Press cancel on the terminal too if it still shows the amount." : "Link cancelled. You can now take payment another way." });
  } catch (e) { send(res, e, "cancel the link"); }
});

// ── Paystack Terminal (card machine) ─────────────────────────────────────────────────────────
// Administrator: list the account's terminals and choose the one the cashier uses.
router.get("/terminals", authorize(...ADMINS), async (_req: AuthRequest, res: Response) => {
  try {
    const key = await savedKey(); if (!key) fail("Connect Paystack first.");
    const list = await paystack(key!, "/terminal?per_page=50");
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
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{2,64}$/.test(id)) fail("Choose a terminal from the list.");
    const key = await savedKey(); if (!key) fail("Connect Paystack first.");
    const t = await paystack(key!, "/terminal/" + encodeURIComponent(id));
    const name = String(t?.name || t?.serial_number || id).slice(0, 80);
    await prisma.paystackSettings.update({ where: { id: "default" }, data: { terminalId: id, terminalName: name } });
    res.json({ terminal: { id, name } });
  } catch (e) { send(res, e, "choose the terminal"); }
});

// Cashier: send this bill's amount to the hospital's Paystack terminal. The patient taps or inserts a card there.
router.post("/invoices/:invoiceId/terminal", authorize(...CASHIERS), async (req: AuthRequest, res: Response) => {
  try {
    const settings = await prisma.paystackSettings.findUnique({ where: { id: "default" } });
    const key = await savedKey();
    if (!key || !settings) fail("Paystack is not connected. An administrator connects it in Settings → Paystack TEST.");
    if (!settings!.terminalId) fail("No Paystack terminal is chosen. An administrator chooses it in Settings → Paystack TEST.");
    const inv = await prisma.invoice.findUnique({ where: { id: String(req.params.invoiceId) }, include: { patient: true } });
    if (!inv) fail("Bill not found.");
    if (inv!.paymentType === "INSURANCE") fail("Insurance bills are settled by the HMO, not on the terminal.");
    if (!(Number(inv!.balanceDue) > 0)) fail("This bill has nothing left to pay.");
    const raw = req.body?.amount;
    const amount = raw === undefined || raw === "" ? Number(inv!.balanceDue) : Math.round(Number(raw) * 100) / 100;
    if (!Number.isFinite(amount) || amount < MIN_NAIRA || amount > MAX_NAIRA) fail(`Enter an amount from ₦${MIN_NAIRA.toLocaleString()} to ₦${MAX_NAIRA.toLocaleString()}.`);
    if (await prisma.paystackTransaction.findFirst({ where: { invoiceId: inv!.id, status: "PENDING" } })) fail("A Paystack payment is already open for this bill. Check or cancel it first.");

    const tid = encodeURIComponent(settings!.terminalId!);
    const presence = await paystack(key!, `/terminal/${tid}/presence`);
    if (presence?.online !== true) fail(`The Paystack terminal (${settings!.terminalName}) is offline. Switch it on and connect it to the internet.`);
    if (presence?.available !== true) fail(`The Paystack terminal (${settings!.terminalName}) is busy with another payment. Finish or cancel that first.`);

    // Paystack payment requests need a Paystack customer. Patients without an email get a private placeholder address.
    const p = inv!.patient!;
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email || "") ? p.email! : `patient-${p.id}@zakatechsoftware.com.ng`;
    const customer = await paystack(key!, "/customer", { method: "POST", body: { email, first_name: p.firstName, last_name: p.lastName } });
    const pr = await paystack(key!, "/paymentrequest", { method: "POST", body: {
      customer: customer?.customer_code, amount: Math.round(amount * 100), currency: "NGN",
      description: `Bill ${inv!.invoiceNo} (Zakatech EMR sample, TEST)`, send_notification: false,
    } });
    if (!Number.isSafeInteger(Number(pr?.id)) || typeof pr?.offline_reference !== "string") fail("Paystack did not create the terminal payment.");
    const reference = "PR-" + pr.offline_reference;
    await prisma.paystackTransaction.create({ data: { invoiceId: inv!.id, reference, amount, channel: "terminal", requestId: BigInt(pr.id),
      authorizationUrl: "https://paystack.com/terminal", createdById: req.user!.id } });
    try {
      await paystack(key!, `/terminal/${tid}/event`, { method: "POST", body: { type: "invoice", action: "process", data: { id: Number(pr.id), reference: pr.offline_reference } } });
    } catch (pushError) {
      // Nothing reached the terminal: close the request so the bill is free again.
      await prisma.paystackTransaction.updateMany({ where: { reference, status: "PENDING" }, data: { status: "CANCELLED" } });
      await paystack(key!, "/paymentrequest/archive/" + pr.id, { method: "POST" }).catch(() => null);
      throw pushError;
    }
    res.json({ reference, amount, terminal: settings!.terminalName });
  } catch (e: any) {
    if (e?.code === "P2002") return res.status(409).json({ error: "Another payment was just started for this bill. Refresh the page." });
    send(res, e, "send the amount to the terminal");
  }
});

export default router;
