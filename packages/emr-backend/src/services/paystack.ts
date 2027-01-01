// Paystack TEST for the sample (demo) hospital: key storage, provider calls, and settlement.
//
// Settlement rules (review findings S1–S4):
// - Paystack is asked first, outside any database transaction.
// - Then ONE transaction locks the payment row and the bill, rereads both, splits the verified amount
//   in kobo (up to the current balance onto the bill, the rest into the patient's wallet), writes the
//   receipt, the bill credit, the wallet deposit, and marks the row PAID last. Either all of it
//   happens or none of it does, so a retry can always finish the job.
// - Clinical follow-up (queues, visit, admission, notifications) runs after commit under a short claim and
//   is marked done only when it has finished; an interrupted one is retried (see finishFollowUp).
// - A success that arrives after a link was cancelled or failed is still posted (usually all to the
//   wallet, because the bill was paid another way) and flagged for review as a possible double collection.
// - A cashier payment commits in one transaction under the bill's row lock (lockBillForCashierCredit), so it
//   and a settlement happen one after the other. The short lease (invoices.collectingUntil) only stops a
//   Paystack link being opened while a cashier is recording, and vice versa.
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prisma from "../lib/prisma";
import { saveRoleNotices } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { creditInvoiceInTx, runPaymentClinical } from "./providerInvoicePayment";
import { overpaymentMessageFor } from "./invoiceService";

export const PAYSTACK_API = "https://api.paystack.co";
export const MIN_NAIRA = 100, MAX_NAIRA = 1_000_000;
export const LEASE_SECONDS = 60;

/** kind: "input" = fix and retry; "refused" = Paystack said no; "unreachable" = outcome unknown. */
export class PaystackError extends Error {
  constructor(message: string, public kind: "input" | "refused" | "unreachable" | "auth" = "input") { super(message); }
}
export const fail = (m: string, kind: PaystackError["kind"] = "input"): never => { throw new PaystackError(m, kind); };

// ── Key storage (AES-256-GCM with PAYSTACK_ENCRYPTION_KEY, 64 hex characters) ──────────────
export function storageKey(): Buffer | null {
  const hex = process.env.PAYSTACK_ENCRYPTION_KEY || "";
  return /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, "hex") : null;
}
export function seal(plain: string): string {
  const key = storageKey(); if (!key) fail("Paystack is not switched on for this server.");
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key!, iv);
  c.setAAD(Buffer.from("paystack-test-key:v1"));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}
export function unseal(sealed: string): string {
  const key = storageKey(); if (!key) fail("Paystack is not switched on for this server.");
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1") fail("Saved Paystack key cannot be read. Connect Paystack again.");
  const d = crypto.createDecipheriv("aes-256-gcm", key!, Buffer.from(iv, "base64"));
  d.setAAD(Buffer.from("paystack-test-key:v1"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
}
// ── Key ring (fourth recheck, S3/S5) ───────────────────────────────────────────────────────────
// Paystack cannot close a hosted checkout page, so a link the cashier cancelled can still be paid, days later.
// Every key the EMR has saved is therefore kept (encrypted, in paystack_keys), each payment records which key
// made it (keyId), and checking a payment tries that key first, then the current key, then the other saved
// keys. A replaced or disconnected key is never used for NEW payments; it is only used to check old ones.
/** Stable, non-reversible name for a key (keyed with the storage key). */
export function keyIdOf(key: string) {
  const k = storageKey(); if (!k) fail("Paystack is not switched on for this server.");
  return crypto.createHmac("sha256", k!).update("paystack-key-id:" + key).digest("hex").slice(0, 32);
}
async function rememberKey(tx: Prisma.TransactionClient, key: string, retired: boolean) {
  const id = keyIdOf(key), retiredAt = retired ? new Date() : null;
  await tx.paystackKey.upsert({ where: { id }, create: { id, encryptedKey: seal(key), retiredAt }, update: { retiredAt } });
  return id;
}
/** Every key that may have made a payment: the saved one first, then the kept ones, newest first. */
export async function knownKeys(): Promise<string[]> {
  const out: string[] = [];
  const add = (k: string | null) => { if (k && !out.includes(k)) out.push(k); };
  add(await savedKey());
  for (const r of await prisma.paystackKey.findMany({ orderBy: { firstSavedAt: "desc" } })) { try { add(unseal(r.encryptedKey)); } catch { /* unreadable: skip */ } }
  return out;
}
/** Keys to check one payment with: the key that made it, then the rest. */
export async function keysFor(row: { keyId?: string | null }): Promise<string[]> {
  const all = await knownKeys();
  const own = row.keyId ? all.find(k => keyIdOf(k) === row.keyId) : undefined;
  return own ? [own, ...all.filter(k => k !== own)] : all;
}
/** Ask Paystack about a payment with each candidate key until one can see it. */
export async function verifyAnyKey(row: Row & { keyId?: string | null }): Promise<Verified> {
  const keys = await keysFor(row);
  if (!keys.length) fail("No Paystack key is saved that can check this payment. Connect Paystack in Settings.");
  let first: unknown = null;
  for (const key of keys) {
    try { return await verifyWithPaystack(key, row); }
    catch (e) { if (e instanceof PaystackError && e.kind === "unreachable") throw e; first ??= e; }
  }
  throw first; // the answer for the key that made the payment is the most useful one
}

export async function savedKey(): Promise<string | null> {
  const row = await prisma.paystackSettings.findUnique({ where: { id: "default" } });
  if (!row) return null;
  try { return unseal(row.encryptedKey); } catch { return null; }
}

/**
 * Review S5 (second recheck): inside a transaction, hold the saved key steady (FOR SHARE) and check it is the
 * key this request used. Key replacement and disconnection take FOR UPDATE on the same row, so a payment row
 * is either written before the change (and then blocks it while open) or refused after it.
 */
export async function lockSameKey(tx: Prisma.TransactionClient, key: string): Promise<string> {
  const [row] = await tx.$queryRaw<{ encryptedKey: string }[]>`SELECT "encryptedKey" FROM paystack_settings WHERE id = 'default' FOR SHARE`;
  let current: string | null = null;
  try { current = row ? unseal(row.encryptedKey) : null; } catch { current = null; }
  if (current !== key) throw new PaystackError("The Paystack key was changed or disconnected while this payment was being made. Nothing was saved; try again.", "refused");
  return rememberKey(tx, key, false); // the id to store on the payment
}
async function refuseIfOpen(tx: Prisma.TransactionClient, what: string) {
  const open = await tx.paystackTransaction.count({ where: { status: "PENDING" } });
  if (open) throw new PaystackError(`${open} Paystack payment${open === 1 ? " is" : "s are"} still open. Check or cancel ${open === 1 ? "it" : "them"} on the bill before you ${what}.`);
}
/**
 * Every change to the saved key runs here (review S5, third recheck). One transaction takes the settings lock
 * (an advisory lock, so it also covers "no key saved yet") and the key row FOR UPDATE, then reads the key that
 * is saved NOW. The caller's check (for a new key: asking Paystack) runs inside, so two changes can never
 * interleave and a slow check cannot undo a disconnection that was asked for after it started. Payments are
 * saved under FOR SHARE on the same row (lockSameKey), so they wait for a change in progress.
 */
export async function withKeyLock<T>(work: (tx: Prisma.TransactionClient, current: string | null) => Promise<T>): Promise<T> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('zakatech.paystack_settings'))`;
    const [row] = await tx.$queryRaw<{ encryptedKey: string }[]>`SELECT "encryptedKey" FROM paystack_settings WHERE id = 'default' FOR UPDATE`;
    let current: string | null = null;
    try { current = row ? unseal(row.encryptedKey) : null; } catch { current = null; }
    return work(tx, current);
  }, { timeout: 30_000, maxWait: 30_000 });
}
/** Save `key`; whenever it differs from the key saved NOW, refuse while any payment is open. */
export async function saveKeyLocked(key: string, check: () => Promise<void>, data: Record<string, unknown>) {
  return withKeyLock(async (tx, current) => {
    const changed = current !== key;
    if (changed) await refuseIfOpen(tx, "replace the key");
    await check(); // asks Paystack about this key while the lock is held
    const write = { ...data, encryptedKey: seal(key), keyHint: "sk_test_…" + key.slice(-4), ...(changed ? { terminalId: null, terminalName: null } : {}) };
    await tx.paystackSettings.upsert({ where: { id: "default" }, create: { id: "default", ...write } as any, update: write });
    if (changed && current) await rememberKey(tx, current, true); // kept only to check payments made with it
    await rememberKey(tx, key, false);
    return { changed, hadKey: !!current };
  });
}
/** Disconnect: refuse while any payment is open, else delete the key. */
export async function disconnectLocked() {
  await withKeyLock(async (tx, current) => {
    await refuseIfOpen(tx, "disconnect Paystack");
    await tx.paystackSettings.deleteMany({ where: { id: "default" } });
    // No new payments can be made, but a cancelled link may still be paid: keep the key to check it.
    if (current) await rememberKey(tx, current, true);
  });
}

/** Plain reasons for a key that cannot be right. Never echoes the key. */
export function keyShape(k: unknown): string {
  if (typeof k !== "string" || !k.trim()) fail("Enter the Paystack Test Secret Key.");
  const key = (k as string).trim();
  if (/\s/.test(key)) fail("The key contains a space or line break. Copy it again without extra spaces.");
  if (key.startsWith("pk_")) fail("That is the Public Key. Use the Test Secret Key, which starts with sk_test_.");
  if (key.startsWith("sk_live_")) fail("That is a Live Secret Key. Only the Test Secret Key (sk_test_…) is allowed here.");
  if (!key.startsWith("sk_test_")) fail("This is not a Paystack Test Secret Key. It should start with sk_test_.");
  if (!/^sk_test_[a-zA-Z0-9]{32,128}$/.test(key)) fail("The key looks incomplete. Copy the whole Test Secret Key from Paystack again.");
  return key;
}

export async function paystack(key: string, path: string, init: { method?: string; body?: unknown } = {}) {
  let r: Awaited<ReturnType<typeof fetch>>;
  try {
    r = await fetch(PAYSTACK_API + path, {
      method: init.method || "GET", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + key, Accept: "application/json", "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch { return fail("Could not reach Paystack. Try again in a few minutes.", "unreachable"); }
  if (r.status === 401 || r.status === 403) fail("Paystack did not accept the key. Check that the current Test Secret Key is saved.", "auth");
  const data: any = await r.json().catch(() => null);
  if (r.status >= 500) fail(`Paystack had a problem (error ${r.status}). Try again in a few minutes.`, "unreachable");
  if (!r.ok || data?.status !== true) fail("Paystack refused the request" + (typeof data?.message === "string" ? ": " + data.message.slice(0, 160) : ` (error ${r.status})`) + ".", "refused");
  return data.data;
}

export const terminalFeatureOn = () => process.env.PAYSTACK_TERMINAL_ENABLED === "on";
export const toKobo = (naira: unknown) => Math.round(Number(naira) * 100);
const naira = (kobo: number) => new Prisma.Decimal(kobo).div(100);

// ── Verification with Paystack (outside any transaction) ─────────────────────────────────────
type Verified = { outcome: "success" | "pending" | "failed"; amountKobo: number; paidAt: Date | null };
type Row = { id: string; reference: string; amount: Prisma.Decimal | string; channel: string | null; requestId: bigint | null; requestCode: string | null; offlineReference: string | null };

export async function verifyWithPaystack(key: string, row: Row): Promise<Verified> {
  const want = toKobo(row.amount);
  if (row.channel === "terminal") {
    // Terminal: verify by Paystack's payment-request CODE (GET /paymentrequest/verify/:code), and require
    // every identifier, TEST domain, NGN, the exact amount, and paid === true with a success status.
    if (!row.requestCode) fail("This terminal payment has no Paystack request code. Check it in Paystack before recording anything.");
    const pr = await paystack(key, "/paymentrequest/verify/" + encodeURIComponent(row.requestCode!));
    if (String(pr?.request_code) !== row.requestCode || String(pr?.id) !== String(row.requestId) || (row.offlineReference && String(pr?.offline_reference) !== row.offlineReference))
      fail("Paystack's answer did not match this terminal payment.");
    if (pr?.domain !== "test") fail("Paystack did not confirm this as a TEST payment. Nothing was recorded.");
    if (pr?.currency !== "NGN") fail("Paystack reports a currency other than naira. Nothing was recorded.");
    if (pr?.status === "failed") return { outcome: "failed", amountKobo: want, paidAt: null };
    if (!(pr?.paid === true && (pr?.status === "success" || pr?.status === "paid"))) return { outcome: "pending", amountKobo: want, paidAt: null };
    if (Number(pr?.amount) !== want) fail("Paystack reports a different amount from this terminal payment. Check it in Paystack before recording anything.");
    return { outcome: "success", amountKobo: want, paidAt: pr?.paid_at ? new Date(pr.paid_at) : new Date() };
  }
  const t = await paystack(key, "/transaction/verify/" + encodeURIComponent(row.reference));
  if (t?.reference !== row.reference) fail("Paystack's answer did not match this payment link.");
  if (t?.domain !== "test") fail("Paystack did not confirm this as a TEST payment. Nothing was recorded.");
  if (t?.currency !== "NGN") fail("Paystack reports a currency other than naira. Nothing was recorded.");
  if (t?.status === "failed" || t?.status === "reversed") return { outcome: "failed", amountKobo: want, paidAt: null };
  if (t?.status !== "success") return { outcome: "pending", amountKobo: want, paidAt: null };
  if (Number(t?.amount) !== want) fail("Paystack reports a different amount from this payment link. Check it in Paystack before recording anything.");
  return { outcome: "success", amountKobo: want, paidAt: t?.paid_at ? new Date(t.paid_at) : new Date() };
}

// ── Posting (one transaction) ────────────────────────────────────────────────────────────────
type Posted = { status: "PAID" | "PENDING" | "FAILED" | "CANCELLED"; newlyPosted: boolean; lateAfter?: string; billKobo?: number; walletKobo?: number };

/**
 * Post a verified success exactly once. Locks the payment row, then the bill, and derives the split
 * from the bill's balance at this moment. Receipt, bill credit, wallet deposit and PAID are one commit.
 */
export async function postVerifiedSuccess(reference: string, v: Verified, hooks: { afterBillLock?: () => Promise<void> } = {}): Promise<Posted> {
  return prisma.$transaction(async tx => {
    const [row] = await tx.$queryRaw<{ id: string; invoiceId: string; status: string; amount: string; channel: string | null }[]>`
      SELECT id, "invoiceId", status, amount::text, channel FROM paystack_transactions WHERE reference = ${reference} FOR UPDATE`;
    if (!row) throw new PaystackError("Unknown payment link.");
    if (row.status === "PAID") return { status: "PAID", newlyPosted: false } as Posted;
    const paidK = toKobo(row.amount);
    if (v.amountKobo !== paidK) throw new PaystackError("Paystack reports a different amount. Nothing was recorded.");
    const [inv] = await tx.$queryRaw<{ balanceDue: string; patientId: string; invoiceNo: string; paymentType: string }[]>`
      SELECT "balanceDue"::text, "patientId", "invoiceNo", "paymentType"::text FROM invoices WHERE id = ${row.invoiceId} FOR UPDATE`;
    if (!inv) throw new PaystackError("Bill not found.");
    if (hooks.afterBillLock) await hooks.afterBillLock();
    const dueK = inv.paymentType === "INSURANCE" ? 0 : Math.max(0, toKobo(inv.balanceDue));
    const billK = Math.min(paidK, dueK), walletK = paidK - billK;
    const method = row.channel === "card" || row.channel === "terminal" ? "POS" : row.channel === "bank_transfer" ? "BANK_TRANSFER" : "PAYMENT_LINK";
    const how = row.channel === "terminal" ? "card on the Paystack terminal" : row.channel === "card" ? "card" : row.channel === "bank_transfer" ? "bank transfer" : "online";
    let paymentId: string | null = null, walletTransactionId: string | null = null;
    if (billK > 0) paymentId = (await creditInvoiceInTx(tx, row.invoiceId, billK, method, reference, `Paid by ${how} via Paystack TEST (no real money)`)).payment.id;
    if (walletK > 0) {
      await tx.patient.update({ where: { id: inv.patientId }, data: { walletBalance: { increment: naira(walletK) } } });
      walletTransactionId = (await tx.patientWalletTransaction.create({ data: { patientId: inv.patientId, amount: naira(walletK), type: "DEPOSIT", reference,
        notes: billK > 0 ? `Paystack TEST: amount above bill ${inv.invoiceNo}` : `Paystack TEST: bill ${inv.invoiceNo} was already paid` } })).id;
    }
    const late = row.status === "CANCELLED" || row.status === "FAILED" ? row.status : undefined;
    await tx.paystackTransaction.update({ where: { id: row.id }, data: {
      status: "PAID", paidAt: v.paidAt ?? new Date(), billAmount: naira(billK), walletAmount: naira(walletK), paymentId, walletTransactionId,
      ...(late ? { needsReview: true, reviewNote: `Paystack confirmed this payment after the link was ${late.toLowerCase()}. Check for a double collection; ₦${(walletK / 100).toLocaleString()} went to the wallet.` } : {}),
    } });
    return { status: "PAID", newlyPosted: true, lateAfter: late, billKobo: billK, walletKobo: walletK } as Posted;
  }, { timeout: 20000 });
}

// ── Follow-up after a payment is posted (review S1, second recheck) ──────────────────────────
// The money is already committed. What follows (visit, queues, admission, notices) must finish even if the
// server stops half-way, and must not be done twice:
//   1. a caller CLAIMS the follow-up for FOLLOW_UP_LEASE_SECONDS (followUpClaimedUntil), so two callers never
//      run it at once; a claim left by a stopped server simply expires;
//   2. the clinical steps run; each acts only if the current state still needs it, so a retry is harmless;
//   3. the notice rows are saved together with followUpNoticesAt in one transaction, then pushed live;
//   4. followUpDoneAt is set only when everything above has finished.
// Anything interrupted is retried by the next webhook, "Check payment", or the sweep (startFollowUpSweep).
export const FOLLOW_UP_LEASE_SECONDS = Math.max(1, Number(process.env.PAYSTACK_FOLLOW_UP_LEASE_SECONDS ?? 120) || 120);
export type FollowUpHooks = { afterClinical?: () => Promise<void> | void; afterNotices?: () => Promise<void> | void };

/** Finish the follow-up for a PAID row if it is not done and nobody else is doing it. Safe to call again. */
export async function finishFollowUp(reference: string, hooks: FollowUpHooks = {}) {
  const now = new Date();
  const claimed = await prisma.paystackTransaction.updateMany({
    where: { reference, status: "PAID", followUpDoneAt: null, OR: [{ followUpClaimedUntil: null }, { followUpClaimedUntil: { lt: now } }] },
    data: { followUpClaimedUntil: new Date(now.getTime() + FOLLOW_UP_LEASE_SECONDS * 1000) },
  });
  if (claimed.count !== 1) return;
  const row = await prisma.paystackTransaction.findUnique({ where: { reference }, include: { invoice: { select: { invoiceNo: true, patientId: true } } } });
  try {
    const bill = Number(row!.billAmount ?? 0);
    if (bill > 0) await runPaymentClinical(row!.invoiceId, "Paystack TEST");
    await hooks.afterClinical?.();
    if (!row!.followUpNoticesAt) {
      // S1 (third recheck): the notice rows and the "sent" mark commit together or not at all. A crash before
      // the commit leaves neither (the retry sends them); after it, the retry sees the mark and sends nothing.
      // A notice that cannot be saved fails the whole step, so it is retried instead of silently lost.
      const pushes = await prisma.$transaction(async tx => {
        const mark = await tx.paystackTransaction.updateMany({ where: { id: row!.id, followUpNoticesAt: null }, data: { followUpNoticesAt: new Date() } });
        if (mark.count !== 1) return [] as (() => void)[];
        return followUpNotices(tx, row!);
      });
      for (const push of pushes) push(); // live pushes only after the rows are committed
    }
    await hooks.afterNotices?.();
    await prisma.paystackTransaction.update({ where: { id: row!.id }, data: { followUpDoneAt: new Date(), followUpClaimedUntil: null } });
  } catch (e) {
    // Give the follow-up back straight away so the next caller can retry it.
    await prisma.paystackTransaction.updateMany({ where: { id: row!.id, followUpDoneAt: null }, data: { followUpClaimedUntil: null } }).catch(() => undefined);
    throw e;
  }
}
async function followUpNotices(tx: Prisma.TransactionClient, row: { invoiceId: string; billAmount: Prisma.Decimal | null; walletAmount: Prisma.Decimal | null; channel: string | null; needsReview: boolean; reviewNote: string | null; invoice: { invoiceNo: string; patientId: string } }) {
  const bill = Number(row.billAmount ?? 0), wallet = Number(row.walletAmount ?? 0);
  const staff = [UserRole.CASHIER, UserRole.PROPRIETOR, UserRole.ACCOUNTANT];
  const pushes: (() => void)[] = [];
  if (bill > 0) {
    const method = row.channel === "bank_transfer" ? "BANK_TRANSFER" : row.channel ? "POS" : "PAYMENT_LINK";
    pushes.push(await saveRoleNotices(tx, staff, NotificationType.GENERAL, "Payment Received",
      `Invoice ${row.invoice.invoiceNo} received ₦${bill} via ${method}.`, { invoiceId: row.invoiceId }));
  }
  if (wallet > 0) pushes.push(await saveRoleNotices(tx, staff, NotificationType.GENERAL, "Patient Wallet Deposit Received",
    `₦${wallet.toLocaleString()} paid on Paystack TEST for bill ${row.invoice.invoiceNo} was added to the patient's wallet.`, { walletPatientId: row.invoice.patientId }));
  if (row.needsReview) pushes.push(await saveRoleNotices(tx, staff, NotificationType.GENERAL, "Check for a double payment",
    `${row.reviewNote} (bill ${row.invoice.invoiceNo}).`, { invoiceId: row.invoiceId }));
  return pushes;
}

/** Finish every follow-up that is unfinished and not claimed (a stopped server, a failed step). */
export async function sweepFollowUps(limit = 20): Promise<number> {
  const now = new Date();
  const rows = await prisma.paystackTransaction.findMany({
    where: { status: "PAID", followUpDoneAt: null, OR: [{ followUpClaimedUntil: null }, { followUpClaimedUntil: { lt: now } }] },
    select: { reference: true }, orderBy: { paidAt: "asc" }, take: limit,
  });
  let finished = 0;
  for (const r of rows) {
    try { await finishFollowUp(r.reference); finished++; }
    catch (e) { console.error("[paystack] follow-up still failing for one payment:", (e as Error).message); }
  }
  return finished;
}
let sweep: NodeJS.Timeout | null = null;
export function startFollowUpSweep(everyMs = 60_000) {
  if (sweep) return;
  const tick = () => { sweepFollowUps().catch(e => console.error("[paystack] follow-up sweep failed:", (e as Error).message)); };
  setTimeout(tick, 10_000).unref?.();
  sweep = setInterval(tick, everyMs);
  sweep.unref?.();
}

/**
 * Ask Paystack about one payment and record the result. Works on PENDING rows and also on CANCELLED or
 * FAILED rows (a late success is still money received). Returns the row's status afterwards.
 */
export async function settle(reference: string): Promise<{ status: string; lateAfter?: string }> {
  const row = await prisma.paystackTransaction.findUnique({ where: { reference } });
  if (!row) fail("Unknown payment link.");
  if (row!.status === "PAID") { await finishFollowUp(reference); return { status: "PAID" }; }
  const v = await verifyAnyKey(row as any); // the key that made it, even if it was replaced or disconnected
  if (v.outcome === "success") {
    const posted = await postVerifiedSuccess(reference, v);
    await finishFollowUp(reference);
    return { status: "PAID", lateAfter: posted.lateAfter };
  }
  if (v.outcome === "failed" && row!.status === "PENDING") {
    await prisma.paystackTransaction.updateMany({ where: { id: row!.id, status: "PENDING" }, data: { status: "FAILED" } });
    const now = await prisma.paystackTransaction.findUnique({ where: { id: row!.id }, select: { status: true } });
    return { status: now!.status };
  }
  return { status: row!.status };
}

// ── Collection lease: one collection at a time per bill ───────────────────────────────────────
/** Inside tx: lock the bill, refuse while a Paystack payment is open or another collection holds the lease. */
export async function lockBillForCollection(tx: Prisma.TransactionClient, invoiceId: string, opts: { takeLease: boolean }) {
  const [inv] = await tx.$queryRaw<{ id: string; collectingUntil: Date | null }[]>`
    SELECT id, "collectingUntil" FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  if (!inv) throw new PaystackError("Bill not found.");
  if (inv.collectingUntil && inv.collectingUntil.getTime() > Date.now())
    throw new PaystackError("Another payment for this bill is being recorded right now. Wait a moment and try again.");
  const open = await tx.paystackTransaction.findFirst({ where: { invoiceId, status: "PENDING" }, select: { id: true } });
  if (open) throw new PaystackError("A Paystack payment is open for this bill. Click \"Check payment\" or cancel it before taking payment another way.");
  if (opts.takeLease) await tx.invoice.update({ where: { id: invoiceId }, data: { collectingUntil: new Date(Date.now() + LEASE_SECONDS * 1000) } });
}
export class CashierRefusal extends Error { constructor(public status: number, message: string) { super(message); } }
/**
 * Inside the cashier's transaction (review S2, second recheck): lock the bill, refuse while a Paystack
 * payment is open, and check the amount against the LOCKED balance. Returns the locked figures in kobo.
 */
export async function lockBillForCashierCredit(tx: Prisma.TransactionClient, invoiceId: string, amount: number,
  patientPaymentType: string | null, familyProfileId: string | null) {
  const [inv] = await tx.$queryRaw<{ netAmount: string; paidAmount: string; balanceDue: string; totalAmount: string; discount: string; status: string }[]>`
    SELECT "netAmount"::text, "paidAmount"::text, "balanceDue"::text, "totalAmount"::text, discount::text, status::text
    FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  if (!inv) throw new CashierRefusal(404, "Invoice not found");
  const open = await tx.paystackTransaction.findFirst({ where: { invoiceId, status: "PENDING" }, select: { id: true } });
  if (open) throw new CashierRefusal(409, "A Paystack payment is open for this bill. Click \"Check payment\" or cancel it before taking payment another way.");
  const problem = overpaymentMessageFor({ ...inv, patient: { paymentType: patientPaymentType, familyProfileId } }, amount);
  if (problem) throw new CashierRefusal(400, problem);
  return { netK: Math.round(Number(inv.netAmount) * 100), paidK: Math.round(Number(inv.paidAmount) * 100), status: inv.status };
}
/** Cashier desk: take the lease before recording; release it afterwards (it also expires by itself). */
export async function beginCashierCollection(invoiceId: string) {
  await prisma.$transaction(tx => lockBillForCollection(tx, invoiceId, { takeLease: true }));
}
export async function endCashierCollection(invoiceId: string) {
  await prisma.invoice.updateMany({ where: { id: invoiceId }, data: { collectingUntil: null } }).catch(() => undefined);
}

/** Opaque, fictional customer address for Paystack TEST: no patient ID or name leaves the EMR. */
export function testCustomerEmail(patientId: string) {
  const base = process.env.PAYSTACK_FALLBACK_EMAIL || "paystack-test@zakatechsoftware.com.ng";
  const [local, domain] = base.split("@");
  const tag = crypto.createHmac("sha256", process.env.PAYSTACK_ENCRYPTION_KEY || "sample").update("customer:" + patientId).digest("hex").slice(0, 12);
  return `${local}+c${tag}@${domain}`;
}
