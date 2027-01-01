// Regression tests for the Paystack TEST review findings S1–S4 (sample). Needs a disposable PostgreSQL
// database with every Prisma migration applied (DATABASE_URL). Paystack is simulated; no network calls,
// no real keys, fictional patients only.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
process.env.PAYSTACK_ENCRYPTION_KEY = process.env.PAYSTACK_ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-' + crypto.randomBytes(8).toString('hex');
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is required'); process.exit(1); }

// ── Simulated Paystack ───────────────────────────────────────────────────────────────────────
const fake = { tx: new Map(), pr: new Map(), archiveFails: false, calls: [] };
const realFetch = global.fetch;
global.fetch = async (url, init = {}) => {
  url = String(url);
  if (!url.startsWith('https://api.paystack.co')) return realFetch(url, init);
  const path = url.slice('https://api.paystack.co'.length), method = init.method || 'GET';
  fake.calls.push(method + ' ' + path);
  const ok = (data) => new Response(JSON.stringify({ status: true, message: 'ok', data }), { status: 200, headers: { 'content-type': 'application/json' } });
  const no = (code, message) => new Response(JSON.stringify({ status: false, message }), { status: code, headers: { 'content-type': 'application/json' } });
  let m;
  if (method === 'POST' && path === '/transaction/initialize') {
    const b = JSON.parse(init.body); fake.tx.set(b.reference, { reference: b.reference, amount: b.amount, status: 'abandoned', domain: 'test', currency: 'NGN' });
    return ok({ authorization_url: 'https://checkout.paystack.com/' + b.reference, reference: b.reference });
  }
  if ((m = path.match(/^\/transaction\/verify\/(.+)$/))) { const t = fake.tx.get(decodeURIComponent(m[1])); return t ? ok(t) : no(404, 'Transaction not found'); }
  if ((m = path.match(/^\/paymentrequest\/verify\/(.+)$/))) { const p = fake.pr.get(decodeURIComponent(m[1])); return p ? ok(p) : no(404, 'Payment request not found'); }
  if ((m = path.match(/^\/paymentrequest\/archive\/(.+)$/))) return fake.archiveFails ? no(400, 'Cannot archive') : ok({});
  return no(404, 'not simulated: ' + path);
};

const prisma = require('../dist/lib/prisma').default;
const svc = require('../dist/services/paystack');

let seq = 0;
async function bill(net) {
  const n = ++seq + '-' + crypto.randomBytes(3).toString('hex');
  const patient = await prisma.patient.create({ data: { hospitalNumber: 'TEST-PS-' + n, firstName: 'Test', lastName: 'Patient' + n } });
  const invoice = await prisma.invoice.create({ data: { invoiceNo: 'TEST-INV-' + n, patientId: patient.id, paymentType: 'OUT_OF_POCKET',
    status: 'ISSUED', netAmount: net, balanceDue: net, paidAmount: 0 } });
  return { patient, invoice };
}
async function link(invoiceId, naira, opts = {}) {
  const reference = 'SPX-TEST-' + crypto.randomBytes(5).toString('hex');
  await prisma.paystackTransaction.create({ data: { invoiceId, reference, amount: naira, authorizationUrl: 'https://checkout.paystack.com/' + reference, ...opts } });
  fake.tx.set(reference, { reference, amount: Math.round(naira * 100), status: 'abandoned', domain: 'test', currency: 'NGN' });
  return reference;
}
const paid = (ref) => { fake.tx.get(ref).status = 'success'; fake.tx.get(ref).paid_at = new Date().toISOString(); };
async function state(invoiceId, patientId, reference) {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
  const pat = await prisma.patient.findUnique({ where: { id: patientId } });
  const payments = await prisma.payment.findMany({ where: { invoiceId } });
  const walletTx = await prisma.patientWalletTransaction.findMany({ where: { patientId } });
  const row = reference ? await prisma.paystackTransaction.findUnique({ where: { reference } }) : null;
  return { paid: Number(inv.paidAmount), balance: Number(inv.balanceDue), wallet: Number(pat.walletBalance), payments, walletTx, row };
}
const kobo = (x) => Math.round(Number(x) * 100);

// Every test runs even if an earlier one fails, so one run shows each finding's result; the run fails at the end.
const failures = [];
async function run(name, fn) { try { await fn(); console.log('PASS', name); } catch (e) { console.error('FAIL', name, '\n ', e && e.message); failures.push(name); } }

(async () => {
  await prisma.paystackSettings.upsert({ where: { id: 'default' }, create: { id: 'default', encryptedKey: svc.seal('sk_test_' + 'a'.repeat(40)), keyHint: 'sk_test_…aaaa' },
    update: { encryptedKey: svc.seal('sk_test_' + 'a'.repeat(40)) } });
  const bcrypt = require('bcryptjs');
  // Staff exist before any notice is sent (notices are addressed to the staff in each role at that moment).
  const tag = crypto.randomBytes(4).toString('hex');
  const adminPassword = 'Fictional-admin-' + tag;
  const mk = async (role, hash) => prisma.user.create({ data: { staffId: role + '-' + tag, email: `${role.toLowerCase()}-${tag}@example.test`, firstName: 'Test', lastName: role,
    role, passwordHash: hash || await bcrypt.hash('unused-' + tag, 4) } });
  const cashier = await mk('CASHIER'), admin = await mk('ADMIN', await bcrypt.hash(adminPassword, 4));

  await run('S1: a failure after the bill lock leaves nothing half-posted, and a retry posts exactly once', async () => {
    const { patient, invoice } = await bill(5000);
    const ref = await link(invoice.id, 7000); paid(ref);
    const v = await svc.verifyWithPaystack(svc.savedKey ? await svc.savedKey() : '', await prisma.paystackTransaction.findUnique({ where: { reference: ref } }));
    await assert.rejects(svc.postVerifiedSuccess(ref, v, { afterBillLock: async () => { throw new Error('simulated crash'); } }));
    let s = await state(invoice.id, patient.id, ref);
    assert.equal(s.row.status, 'PENDING'); assert.equal(s.payments.length, 0); assert.equal(s.walletTx.length, 0); assert.equal(s.wallet, 0); assert.equal(s.paid, 0);
    const r = await svc.settle(ref);
    assert.equal(r.status, 'PAID');
    await svc.settle(ref); // a duplicate webhook or Check payment changes nothing
    s = await state(invoice.id, patient.id, ref);
    assert.equal(s.payments.length, 1); assert.equal(s.walletTx.length, 1);
    assert.equal(s.paid, 5000); assert.equal(s.balance, 0); assert.equal(s.wallet, 2000);
    assert.equal(kobo(s.row.billAmount) + kobo(s.row.walletAmount), 700000);
    assert.ok(s.row.followUpDoneAt, 'follow-up recorded');
  });

  await run('S1: simultaneous settlements of one payment post one receipt and one deposit', async () => {
    const { patient, invoice } = await bill(3000);
    const ref = await link(invoice.id, 4500); paid(ref);
    await Promise.all(Array.from({ length: 6 }, () => svc.settle(ref)));
    const s = await state(invoice.id, patient.id, ref);
    assert.equal(s.payments.length, 1); assert.equal(s.walletTx.length, 1);
    assert.equal(s.paid, 3000); assert.equal(s.wallet, 1500);
  });

  await run('S2: the split uses the balance at posting time, not when the link was made', async () => {
    const { patient, invoice } = await bill(5000);
    const ref = await link(invoice.id, 7000); paid(ref);
    // A cashier took ₦2,000 while the link was open (e.g. recorded before the guard existed).
    await prisma.$transaction((tx) => require('../dist/services/providerInvoicePayment').creditInvoiceInTx(tx, invoice.id, 200000, 'PAYMENT_LINK', 'CASH-TEST', 'cash'));
    await svc.settle(ref);
    const s = await state(invoice.id, patient.id, ref);
    assert.equal(s.paid, 5000); assert.equal(s.balance, 0);
    assert.equal(kobo(s.row.billAmount), 300000); assert.equal(kobo(s.row.walletAmount), 400000); assert.equal(s.wallet, 4000);
  });

  await run('S2: a cashier cannot start while a Paystack payment is open, and a link cannot open during a cashier payment', async () => {
    const { invoice } = await bill(5000);
    const ref = await link(invoice.id, 1000);
    await assert.rejects(svc.beginCashierCollection(invoice.id), /Paystack payment is open/);
    await prisma.paystackTransaction.update({ where: { reference: ref }, data: { status: 'CANCELLED' } });
    await svc.beginCashierCollection(invoice.id);
    await assert.rejects(prisma.$transaction((tx) => svc.lockBillForCollection(tx, invoice.id, { takeLease: true })), /being recorded right now/);
    await svc.endCashierCollection(invoice.id);
    await prisma.$transaction((tx) => svc.lockBillForCollection(tx, invoice.id, { takeLease: false }));
  });

  await run('S2: concurrent cashier credit and provider settlement keep every kobo', async () => {
    const { patient, invoice } = await bill(10000);
    const ref = await link(invoice.id, 8000); paid(ref);
    const cash = prisma.$transaction((tx) => require('../dist/services/providerInvoicePayment').creditInvoiceInTx(tx, invoice.id, 500000, 'PAYMENT_LINK', 'CASH-TEST2', 'cash'));
    await Promise.all([cash, svc.settle(ref)]);
    const s = await state(invoice.id, patient.id, ref);
    assert.equal(kobo(s.row.billAmount) + kobo(s.row.walletAmount), 800000, 'provider legs sum to the verified amount');
    assert.equal(s.paid * 100 + s.wallet * 100, 500000 + 800000, 'bill plus wallet equals money received');
    assert.ok(s.paid <= 10000, 'bill never credited above its total');
  });

  await run('S3: a success after the link was cancelled is still recorded and flagged for review', async () => {
    const { patient, invoice } = await bill(2000);
    const ref = await link(invoice.id, 2000);
    await prisma.paystackTransaction.update({ where: { reference: ref }, data: { status: 'CANCELLED' } });
    await prisma.$transaction((tx) => require('../dist/services/providerInvoicePayment').creditInvoiceInTx(tx, invoice.id, 200000, 'PAYMENT_LINK', 'CASH-TEST3', 'cash'));
    paid(ref);
    const r = await svc.settle(ref);
    assert.equal(r.status, 'PAID'); assert.equal(r.lateAfter, 'CANCELLED');
    const s = await state(invoice.id, patient.id, ref);
    assert.equal(s.paid, 2000); assert.equal(s.wallet, 2000, 'the late money went to the wallet, not lost');
    assert.equal(s.row.needsReview, true);
  });

  await run('S4: terminal payments verify by request code and need every identifier, TEST, NGN, amount and paid=true', async () => {
    const { patient, invoice } = await bill(4000);
    const reference = 'PR-TEST-' + crypto.randomBytes(4).toString('hex');
    const code = 'PRQ_' + crypto.randomBytes(6).toString('hex');
    await prisma.paystackTransaction.create({ data: { invoiceId: invoice.id, reference, amount: 4000, channel: 'terminal', requestId: 987654321n,
      requestCode: code, offlineReference: '1234567890', authorizationUrl: 'https://paystack.com/terminal' } });
    const base = { id: 987654321, request_code: code, offline_reference: '1234567890', domain: 'test', currency: 'NGN', amount: 400000 };
    fake.pr.set(code, { ...base, status: 'pending', paid: false });
    assert.equal((await svc.settle(reference)).status, 'PENDING');
    fake.pr.set(code, { ...base, status: 'success', paid: false });
    assert.equal((await svc.settle(reference)).status, 'PENDING', 'status alone is not enough');
    fake.pr.set(code, { ...base, id: 1, status: 'success', paid: true });
    await assert.rejects(svc.settle(reference), /did not match/);
    fake.pr.set(code, { ...base, domain: 'live', status: 'success', paid: true });
    await assert.rejects(svc.settle(reference), /TEST/);
    fake.pr.set(code, { ...base, amount: 100, status: 'success', paid: true });
    await assert.rejects(svc.settle(reference), /different amount/);
    fake.pr.set(code, { ...base, status: 'success', paid: true, paid_at: new Date().toISOString() });
    assert.equal((await svc.settle(reference)).status, 'PAID');
    assert.ok(fake.calls.some((c) => c === 'GET /paymentrequest/verify/' + code), 'verified by code');
    assert.ok(!fake.calls.some((c) => /\/paymentrequest\/verify\/\d+$/.test(c)), 'never by numeric id');
    const s = await state(invoice.id, patient.id, reference);
    assert.equal(s.paid, 4000); assert.equal(s.payments[0].method, 'POS');
  });

  await run('S4: a hosted link with a live or non-naira answer is never posted', async () => {
    const { invoice } = await bill(1000);
    const ref = await link(invoice.id, 1000);
    Object.assign(fake.tx.get(ref), { status: 'success', domain: 'live' });
    await assert.rejects(svc.settle(ref), /TEST/);
    Object.assign(fake.tx.get(ref), { domain: 'test', currency: 'USD' });
    await assert.rejects(svc.settle(ref), /naira/);
    assert.equal((await prisma.paystackTransaction.findUnique({ where: { reference: ref } })).status, 'PENDING');
  });

  // ── Second recheck: the real HTTP routes, with real cashier and admin sessions ─────────────────
  const express = require('express');
  const jwt = require('jsonwebtoken');
  const { spawnSync } = require('node:child_process');
  const { passwordVersion } = require('../dist/lib/sessionRevocation');
  const app = express(); app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } })); // as in src/index.ts
  app.use('/api/payments', require('../dist/controllers/paymentsController').default);
  app.use('/api/paystack', require('../dist/controllers/paystackController').default);
  const server = app.listen(0); const api = 'http://127.0.0.1:' + server.address().port;
  const tokenFor = (u) => jwt.sign({ sub: u.id, role: u.role, email: u.email, firstName: 'Test', lastName: u.role, pwv: passwordVersion(u.passwordHash) }, process.env.JWT_SECRET, { expiresIn: '15m' });
  const post = (path, user, body) => realFetch(api + path, { method: 'POST', headers: { Authorization: 'Bearer ' + tokenFor(user), 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
    .then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }));
  const cashPay = (invoiceId, amount) => post('/api/payments', cashier, { invoiceId, amount, method: 'CASH', reference: 'CASH-' + crypto.randomBytes(4).toString('hex') });
  // Every kobo once: money taken (cash receipts + verified Paystack amounts) equals bill credit plus wallet.
  async function ledger(invoiceId, patientId) {
    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    const pays = await prisma.payment.findMany({ where: { invoiceId } });
    const rows = await prisma.paystackTransaction.findMany({ where: { invoiceId, status: 'PAID' } });
    const pat = await prisma.patient.findUnique({ where: { id: patientId } });
    const cashK = pays.filter((p) => p.method === 'CASH').reduce((a, p) => a + kobo(p.amount), 0);
    const paystackK = rows.reduce((a, r) => a + kobo(r.amount), 0);
    return { inv, received: cashK + paystackK, creditedK: pays.reduce((a, p) => a + kobo(p.amount), 0), paidK: kobo(inv.paidAmount), netK: kobo(inv.netAmount), walletK: kobo(pat.walletBalance) };
  }

  await run('S1 (recheck): a server that dies during the clinical follow-up leaves it to be finished later, exactly once', async () => {
    const { patient, invoice } = await bill(2500);
    const visit = await prisma.visit.create({ data: { patientId: patient.id, queueNumber: 900 + seq, status: 'WAITING_PAYMENT' } });
    await prisma.invoice.update({ where: { id: invoice.id }, data: { visitId: visit.id } });
    const ref = await link(invoice.id, 2500); paid(ref);
    const v = await svc.verifyWithPaystack(await svc.savedKey(), await prisma.paystackTransaction.findUnique({ where: { reference: ref } }));
    await svc.postVerifiedSuccess(ref, v); // the money is posted; the follow-up has not run
    const child = spawnSync(process.execPath, [require.resolve('./helpers/followup-crash.cjs'), ref],
      { env: { ...process.env, PAYSTACK_FOLLOW_UP_LEASE_SECONDS: '1' }, encoding: 'utf8' });
    assert.equal(child.status, 7, 'the child stopped inside the follow-up: ' + child.stderr);
    assert.equal((await prisma.visit.findUnique({ where: { id: visit.id } })).status, 'WAITING_PAYMENT');
    await new Promise((r) => setTimeout(r, 1500)); // the stopped server's claim runs out
    await Promise.all([svc.settle(ref), svc.settle(ref)]); // "Check payment" twice, or a webhook retry
    if (svc.sweepFollowUps) await svc.sweepFollowUps();
    const row = await prisma.paystackTransaction.findUnique({ where: { reference: ref } });
    assert.ok(row.followUpDoneAt, 'follow-up finished');
    assert.equal((await prisma.visit.findUnique({ where: { id: visit.id } })).status, 'WAITING_TRIAGE', 'the patient joined the queue');
    const notes = await prisma.notification.count({ where: { userId: cashier.id, title: 'Payment Received', message: { contains: invoice.invoiceNo } } });
    assert.equal(notes, 1, 'the cashier was told once');
    assert.equal(await prisma.payment.count({ where: { invoiceId: invoice.id } }), 1, 'no second receipt');
  });

  // ── Third recheck: notices are durable and sent once ────────────────────────────────────────
  const noticeCount = (invoiceNo) => prisma.notification.count({ where: { userId: cashier.id, title: 'Payment Received', message: { contains: invoiceNo } } });
  async function postedPayment(amount) {
    const { invoice } = await bill(amount);
    const ref = await link(invoice.id, amount); paid(ref);
    const v = await svc.verifyWithPaystack(await svc.savedKey(), await prisma.paystackTransaction.findUnique({ where: { reference: ref } }));
    await svc.postVerifiedSuccess(ref, v); // money posted; the follow-up has not run
    return { invoice, ref };
  }
  await run('S1 (third): a server that stops while sending notices does not send them twice on retry', async () => {
    const { invoice, ref } = await postedPayment(1800);
    const child = spawnSync(process.execPath, [require.resolve('./helpers/notice-crash.cjs'), ref],
      { env: { ...process.env, PAYSTACK_FOLLOW_UP_LEASE_SECONDS: '1' }, encoding: 'utf8' });
    assert.equal(child.status, 7, 'the child stopped while delivering: ' + child.stderr);
    await new Promise((r) => setTimeout(r, 1500));
    await Promise.all([svc.settle(ref), svc.settle(ref)]);
    await svc.sweepFollowUps?.();
    assert.equal(await noticeCount(invoice.invoiceNo), 1, 'the cashier got the notice more than once (or not at all)');
    assert.ok((await prisma.paystackTransaction.findUnique({ where: { reference: ref } })).followUpDoneAt, 'follow-up finished');
  });
  await run('S1 (third): notices that could not be saved are not marked as sent, and arrive on retry', async () => {
    const { invoice, ref } = await postedPayment(1900);
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ci_refuse_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fictional notice outage'; END $$`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER ci_refuse_notice BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION ci_refuse_notice()`);
    try { await svc.settle(ref).catch(() => undefined); }
    finally { await prisma.$executeRawUnsafe(`DROP TRIGGER ci_refuse_notice ON notifications`); }
    const mid = await prisma.paystackTransaction.findUnique({ where: { reference: ref } });
    assert.equal(mid.followUpNoticesAt, null, 'notices were marked as sent although none was saved');
    assert.equal(mid.followUpDoneAt, null, 'follow-up marked done although the notices failed');
    assert.equal(mid.status, 'PAID', 'the money stays posted');
    await svc.settle(ref);
    assert.equal(await noticeCount(invoice.invoiceNo), 1, 'the notice never arrived after the outage');
    assert.ok((await prisma.paystackTransaction.findUnique({ where: { reference: ref } })).followUpDoneAt);
  });

  await run('S2 (recheck): a Paystack payment settled while the cashier route is recording cannot push the bill past its total', async () => {
    const { patient, invoice } = await bill(5000);
    // The cashier's lease has expired and a Paystack link was opened and paid in the meantime: it settles
    // after the cashier route checked the balance but before it credited the bill.
    const numbers = require('../dist/services/numberService');
    const original = numbers.generateReceiptNumber;
    let ref = null;
    numbers.generateReceiptNumber = async (...a) => {
      numbers.generateReceiptNumber = original;
      await prisma.invoice.update({ where: { id: invoice.id }, data: { collectingUntil: new Date(Date.now() - 1000) } });
      ref = await link(invoice.id, 5000); paid(ref);
      await svc.settle(ref);
      return original(...a);
    };
    const r = await cashPay(invoice.id, 5000);
    numbers.generateReceiptNumber = original;
    const l = await ledger(invoice.id, patient.id);
    assert.ok(l.paidK <= l.netK, `bill credited ${l.paidK} kobo on a ${l.netK} kobo bill (cashier answered ${r.status})`);
    assert.equal(l.received, l.paidK + l.walletK, 'every kobo received is on the bill or in the wallet, once');
    assert.notEqual(r.status, 201, 'the cashier was told the bill was already paid');
  });

  await run('S2 (recheck): cashier route and Paystack settlements racing on one bill keep every kobo exactly once', async () => {
    for (let round = 0; round < 8; round++) {
      const { patient, invoice } = await bill(6000);
      const refs = [await link(invoice.id, 4000)]; paid(refs[0]);
      await prisma.paystackTransaction.update({ where: { reference: refs[0] }, data: { status: 'CANCELLED' } }); // late success after cancel
      const results = await Promise.allSettled([cashPay(invoice.id, 3000), svc.settle(refs[0]), cashPay(invoice.id, 3000), svc.settle(refs[0])]);
      assert.ok(results.every((x) => x.status === 'fulfilled' || /Paystack|locked|could not/i.test(String(x.reason))), String(results.find((x) => x.status === 'rejected')?.reason));
      const l = await ledger(invoice.id, patient.id);
      assert.ok(l.paidK <= l.netK, `round ${round}: bill over-credited`);
      assert.equal(l.creditedK, l.paidK, `round ${round}: receipts equal the bill credit`);
      assert.equal(l.received, l.paidK + l.walletK, `round ${round}: every kobo once`);
    }
  });

  await run('S5 (recheck): a key replaced while a payment link is being made never leaves a payment the new key cannot check', async () => {
    // Earlier tests leave payments open on other bills; a key can only change when none is open anywhere.
    await prisma.paystackTransaction.updateMany({ where: { status: 'PENDING' }, data: { status: 'CANCELLED' } });
    const { invoice } = await bill(1500);
    const newKey = 'sk_test_' + 'b'.repeat(40);
    let connect = null;
    const before = global.fetch;
    global.fetch = async (url, init = {}) => {
      if (String(url).endsWith('/transaction/initialize') && !connect) {
        // An administrator replaces the key while Paystack is making the page.
        connect = await post('/api/paystack/connect', admin, { secretKey: newKey, password: adminPassword });
      }
      if (String(url).includes('/transaction?perPage=1')) return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
      return before(url, init);
    };
    const made = await post(`/api/paystack/invoices/${invoice.id}/link`, cashier, { amount: 1500 });
    global.fetch = before;
    const open = await prisma.paystackTransaction.count({ where: { invoiceId: invoice.id, status: 'PENDING' } });
    const keyNow = await svc.savedKey();
    assert.ok(connect, 'the key replacement ran while the link was being made');
    assert.equal(connect.status, 200, 'no payment was open yet, so the key replacement goes ahead: ' + JSON.stringify(connect.data));
    assert.equal(keyNow, newKey);
    assert.equal(open, 0, `a payment made with the old key was left open under the new key (link answered ${made.status})`);
    assert.notEqual(made.status, 200, 'the cashier was told the link was not made');
    await prisma.paystackSettings.update({ where: { id: 'default' }, data: { encryptedKey: svc.seal('sk_test_' + 'a'.repeat(40)) } });
  });

  await run('S5 (recheck): disconnecting is refused while a payment is open, so it can still be checked', async () => {
    const { invoice } = await bill(1000);
    const ref = await link(invoice.id, 1000);
    const r = await post('/api/paystack/disconnect', admin, { password: adminPassword });
    assert.equal(r.status >= 400, true); assert.match(r.data.error, /still open/);
    assert.ok(await svc.savedKey(), 'the key is still there to check the open payment');
    await prisma.paystackTransaction.update({ where: { reference: ref }, data: { status: 'CANCELLED' } });
  });

  // ── Third recheck: every key save is decided under the lock ────────────────────────────────
  const K1 = 'sk_test_' + 'a'.repeat(40), K2 = 'sk_test_' + 'c'.repeat(40);
  const keyOf = (init) => String((init && init.headers && (init.headers.Authorization || init.headers.authorization)) || '').replace('Bearer ', '');
  async function configHarness(onVerify) {
    await prisma.paystackTransaction.updateMany({ where: { status: 'PENDING' }, data: { status: 'CANCELLED' } });
    await prisma.paystackSettings.upsert({ where: { id: 'default' }, create: { id: 'default', encryptedKey: svc.seal(K1), keyHint: 'x' }, update: { encryptedKey: svc.seal(K1) } });
    const usedKey = new Map(); const before = global.fetch; let hooked = false; const side = [];
    global.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('/transaction?perPage=1')) {
        if (!hooked && keyOf(init) === K1) { hooked = true; await onVerify(side); }
        return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
      }
      if (u.endsWith('/transaction/initialize')) {
        const r = await before(url, init); const body = JSON.parse(init.body);
        usedKey.set(body.reference, keyOf(init)); return r;
      }
      return before(url, init);
    };
    return { usedKey, side, done: () => { global.fetch = before; } };
  }
  await run('S5 (third): re-saving the same key while another admin changes it cannot strand an open payment', async () => {
    const { invoice } = await bill(1200);
    const h = await configHarness(async (side) => {
      // While the first admin re-checks K1, a second admin saves K2 and a cashier opens a payment.
      side.push(post('/api/paystack/connect', admin, { secretKey: K2, password: adminPassword }));
      await new Promise((r) => setTimeout(r, 400));
      side.push(post(`/api/paystack/invoices/${invoice.id}/link`, cashier, { amount: 1200 }));
      await new Promise((r) => setTimeout(r, 400));
    });
    const first = await post('/api/paystack/connect', admin, { secretKey: K1, password: adminPassword });
    const others = await Promise.all(h.side); h.done();
    assert.equal(h.side.length, 2, 'the second admin and the cashier acted during the key check');
    assert.equal(first.status, 200, 'the re-save itself works: ' + JSON.stringify(first.data));
    const saved = await svc.savedKey();
    const open = await prisma.paystackTransaction.findMany({ where: { status: 'PENDING' }, select: { reference: true } });
    for (const o of open) assert.equal(h.usedKey.get(o.reference), saved, `an open payment was made with a key that is no longer saved (connects ${first.status}/${others[0].status}, link ${others[1].status})`);
  });
  await run('S5 (third): a slow key check cannot bring back a key that was disconnected meanwhile', async () => {
    let disconnect = null;
    const h = await configHarness(async (side) => {
      side.push(disconnect = post('/api/paystack/disconnect', admin, { password: adminPassword }));
      await new Promise((r) => setTimeout(r, 600));
    });
    const connect = await post('/api/paystack/connect', admin, { secretKey: K1, password: adminPassword });
    assert.ok(disconnect, 'the disconnect was asked for during the key check');
    assert.equal(connect.status, 200, 'the connect itself works: ' + JSON.stringify(connect.data));
    const d = await disconnect; h.done();
    const saved = await svc.savedKey();
    // The disconnect was asked for after the key check started; if it reported success, the key must be gone.
    if (d.status === 200) assert.equal(saved, null, `the disconnect reported success but the key came back (connect ${connect.status})`);
    else assert.ok(saved, 'both were refused');
  });
  await run('S5 (third): two admins saving different keys at once end with one key and nothing open under the other', async () => {
    const { invoice } = await bill(1300);
    const h = await configHarness(async () => undefined);
    const [a, b, l] = await Promise.all([
      post('/api/paystack/connect', admin, { secretKey: K2, password: adminPassword }),
      post(`/api/paystack/invoices/${invoice.id}/link`, cashier, { amount: 1300 }),
      post('/api/paystack/connect', admin, { secretKey: K1, password: adminPassword }),
    ]); h.done();
    const saved = await svc.savedKey();
    const open = await prisma.paystackTransaction.findMany({ where: { status: 'PENDING' }, select: { reference: true } });
    assert.ok(a.status === 200 || l.status === 200, 'at least one key save went through');
    for (const o of open) assert.equal(h.usedKey.get(o.reference), saved, `open payment under the other key (${a.status}/${b.status}/${l.status})`);
    await prisma.paystackTransaction.updateMany({ where: { status: 'PENDING' }, data: { status: 'CANCELLED' } });
    await prisma.paystackSettings.upsert({ where: { id: 'default' }, create: { id: 'default', encryptedKey: svc.seal(K1), keyHint: 'x' }, update: { encryptedKey: svc.seal(K1) } });
  });

  // ── Fourth recheck (S3/S5): a cancelled link stays checkable after the key changes or is removed ─────
  // Paystack cannot close a hosted checkout page, so a patient can still pay on a link the cashier cancelled.
  // Here each key belongs to its own fictional Paystack account: a key can only see its own account's payments.
  const KA = 'sk_test_' + 'd'.repeat(40), KB = 'sk_test_' + 'e'.repeat(40);
  const accountTx = new Map(); // reference -> key that made it
  const sign = (key, body) => crypto.createHmac('sha512', key).update(body).digest('hex');
  async function webhook(key, event, data) {
    const body = JSON.stringify({ event, data });
    return realFetch(api + '/api/paystack/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': sign(key, body) }, body }).then((r) => r.status);
  }
  function accounts(revoked = new Set(), sameAccount = false) {
    const base = global.fetch;
    global.fetch = async (url, init = {}) => {
      const u = String(url), k = keyOf(init);
      if (!u.startsWith('https://api.paystack.co')) return base(url, init);
      if (revoked.has(k)) return new Response(JSON.stringify({ status: false, message: 'Invalid key' }), { status: 401, headers: { 'content-type': 'application/json' } });
      if (u.includes('/transaction?perPage=1')) return new Response(JSON.stringify({ status: true, data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      if (u.endsWith('/transaction/initialize')) { const r = await base(url, init); accountTx.set(JSON.parse(init.body).reference, k); return r; }
      const m = u.match(/\/transaction\/verify\/(.+)$/);
      if (m && !sameAccount && accountTx.get(decodeURIComponent(m[1])) && accountTx.get(decodeURIComponent(m[1])) !== k)
        return new Response(JSON.stringify({ status: false, message: 'Transaction not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
      return base(url, init);
    };
    return () => { global.fetch = base; };
  }
  async function cancelledLink(amount, key) {
    await prisma.paystackTransaction.updateMany({ where: { status: 'PENDING' }, data: { status: 'CANCELLED' } });
    await prisma.paystackSettings.upsert({ where: { id: 'default' }, create: { id: 'default', encryptedKey: svc.seal(key), keyHint: 'x' }, update: { encryptedKey: svc.seal(key) } });
    // Save the key through the real route so it is recorded the way an administrator would save it.
    const saved = await post('/api/paystack/connect', admin, { secretKey: key, password: adminPassword });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const { patient, invoice } = await bill(amount);
    const made = await post(`/api/paystack/invoices/${invoice.id}/link`, cashier, { amount });
    assert.equal(made.status, 200, JSON.stringify(made.data));
    const row = await prisma.paystackTransaction.findFirst({ where: { invoiceId: invoice.id, status: 'PENDING' } });
    const c = await post(`/api/paystack/links/${row.reference}/cancel`, cashier, {});
    assert.equal(c.data.status, 'CANCELLED', JSON.stringify(c.data));
    return { patient, invoice, reference: row.reference };
  }
  const payOnPaystack = (reference) => { const t = fake.tx.get(reference); t.status = 'success'; t.paid_at = new Date().toISOString(); };

  await run('S3/S5 (fourth): cancelled link, key replaced with another account\'s key, then the patient pays: the webhook is accepted and the money recorded', async () => {
    const restore = accounts();
    try {
      const { invoice, reference } = await cancelledLink(1400, KA);
      const swap = await post('/api/paystack/connect', admin, { secretKey: KB, password: adminPassword });
      assert.equal(swap.status, 200, 'nothing is open, so the key can change: ' + JSON.stringify(swap.data));
      payOnPaystack(reference);
      // Paystack signs the event with the key of the account that took the payment (the old one).
      const status = await webhook(KA, 'charge.success', { reference });
      const row = await prisma.paystackTransaction.findUnique({ where: { reference } });
      assert.equal(row.status, 'PAID', `late payment on a cancelled link was not recorded after the key change (webhook answered ${status})`);
      assert.equal(row.needsReview, true, 'flagged for review');
      assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } })).paidAmount), 1400);
    } finally { restore(); }
  });
  await run('S3/S5 (fourth): cancelled link, key replaced, then "Check payment" finds the late payment with the key that made it', async () => {
    const restore = accounts();
    try {
      const { reference } = await cancelledLink(1500, KA);
      assert.equal((await post('/api/paystack/connect', admin, { secretKey: KB, password: adminPassword })).status, 200);
      payOnPaystack(reference);
      const check = await post(`/api/paystack/links/${reference}/check`, cashier, {});
      const row = await prisma.paystackTransaction.findUnique({ where: { reference } });
      assert.equal(row.status, 'PAID', `Check payment could not see the late payment (${check.status} ${JSON.stringify(check.data)})`);
    } finally { restore(); }
  });
  await run('S3/S5 (fourth): cancelled link, Paystack disconnected, then the patient pays: still recorded', async () => {
    const restore = accounts();
    try {
      const { reference } = await cancelledLink(1600, KA);
      const d = await post('/api/paystack/disconnect', admin, { password: adminPassword });
      assert.equal(d.status, 200, JSON.stringify(d.data));
      assert.equal(await svc.savedKey(), null, 'disconnected: no key for new payments');
      payOnPaystack(reference);
      const status = await webhook(KA, 'charge.success', { reference });
      const row = await prisma.paystackTransaction.findUnique({ where: { reference } });
      assert.equal(row.status, 'PAID', `late payment after disconnecting was not recorded (webhook answered ${status})`);
      const link = await post(`/api/paystack/invoices/${(await bill(1000)).invoice.id}/link`, cashier, { amount: 1000 });
      assert.notEqual(link.status, 200, 'a disconnected EMR must not make new payments with the old key');
    } finally { restore(); }
  });
  await run('S3/S5 (fourth): the key was rotated in the same Paystack account (old key revoked): the new key checks the late payment', async () => {
    const revoked = new Set();
    const restore = accounts(revoked, true);
    try {
      const { reference } = await cancelledLink(1700, KA);
      assert.equal((await post('/api/paystack/connect', admin, { secretKey: KB, password: adminPassword })).status, 200);
      revoked.add(KA);
      payOnPaystack(reference);
      assert.equal(await webhook(KB, 'charge.success', { reference }), 200);
      assert.equal((await prisma.paystackTransaction.findUnique({ where: { reference } })).status, 'PAID');
    } finally { restore(); }
  });
  await run('S3/S5 (fourth): a webhook signed with a key the EMR never saved is still refused', async () => {
    const restore = accounts();
    try {
      const { reference } = await cancelledLink(1800, KA);
      payOnPaystack(reference);
      assert.equal(await webhook('sk_test_' + 'f'.repeat(40), 'charge.success', { reference }), 401);
      assert.equal((await prisma.paystackTransaction.findUnique({ where: { reference } })).status, 'CANCELLED');
    } finally { restore(); }
  });
  await prisma.paystackSettings.upsert({ where: { id: 'default' }, create: { id: 'default', encryptedKey: svc.seal(K1), keyHint: 'x' }, update: { encryptedKey: svc.seal(K1) } });

  server.close();
  await prisma.$disconnect();
  if (failures.length) { console.error(failures.length + ' failed:\n- ' + failures.join('\n- ')); process.exit(1); }
  console.log('All Paystack settlement regression tests passed');
})().catch(async (e) => { console.error(e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
