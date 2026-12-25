'use strict';
const { randomBytes, randomInt, createHash, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');

const minute = 60000;
const id = () => randomBytes(24).toString('hex');
const digest = value => createHash('sha256').update(value).digest();

// With `db` (the operator's provisioning client, migration 128) limits and pending challenges live in
// PostgreSQL: they survive restarts and are shared by replicas. Without it (unit tests, or before
// migration 128 is installed) they are kept in memory, which suits a single replica only.
function signupVerification({ env = process.env, send, now = Date.now, log = console, db = null, renderForm } = {}) {
  const pending = new Map();
  const windows = new Map();
  function prune() {
    const time = now();
    for (const [key, v] of pending) if (v.until <= time) pending.delete(key);
    for (const [key, v] of windows) if (v.until <= time) windows.delete(key);
  }
  const timer = setInterval(prune, minute);
  timer.unref();

  let durable = db ? null : false; // null: not yet known
  const missing = e => /does not exist|42883/.test(String(e?.message || '') + String(e?.meta?.code || e?.code || ''));
  async function store(sql, fallback) {
    if (durable === false) return fallback();
    try { const out = await sql(); durable = true; return out; }
    catch (e) {
      if (!missing(e)) throw e;
      if (durable !== false) log.warn?.('[hospital-signup] migration 128 not installed; keeping limits in memory');
      durable = false;
      return fallback();
    }
  }
  const one = async q => { const [row] = await q; return row ? Object.values(row)[0] : null; };
  function allow(key, count, duration) {
    return store(() => one(db.$queryRaw`SELECT cloud_core.signup_allow(${key}, ${count}::int, ${Math.round(duration / 1000)}::int) AS ok`),
      () => allowMemory(key, count, duration));
  }
  function put(key, kind, fields, hash) {
    return store(async () => { await db.$queryRaw`SELECT cloud_core.signup_challenge_put(${key}, ${kind}, ${JSON.stringify(fields)}::jsonb, ${hash ? hash.toString('hex') : null}, 600)::text AS stored`; },
      () => { pending.set(key, kind === 'REVIEW' ? { fields, until: now() + 10 * minute, review: true } : { fields, hash, left: 5, until: now() + 10 * minute }); });
  }
  // Returns { fields } once, { incorrect: true } while attempts remain, or { invalid: true }.
  function take(key, kind, hash) {
    return store(() => one(db.$queryRaw`SELECT cloud_core.signup_challenge_take(${key}, ${kind}, ${hash ? hash.toString('hex') : null}) AS r`),
      () => {
        const entry = pending.get(key);
        if (!entry || entry.until <= now() || !!entry.review !== (kind === 'REVIEW')) return { invalid: true };
        if (kind === 'CODE' && !timingSafeEqual(entry.hash, hash)) {
          if (--entry.left <= 0) { pending.delete(key); return { invalid: true }; }
          return { incorrect: true };
        }
        pending.delete(key);
        return { fields: entry.fields };
      });
  }
  function allowMemory(key, count, duration) {
    const time = now();
    let bucket = windows.get(key);
    if (!bucket || bucket.until <= time) {
      if (windows.size >= 4096 && !bucket) return false;
      bucket = { until: time + duration, used: 0 };
      windows.set(key, bucket);
    }
    if (bucket.used >= count) return false;
    bucket.used++;
    return true;
  }
  async function mail(email, code) {
    if (!env.RESEND_API_KEY || !env.CLOUD_INVITE_FROM) throw Error('Email unavailable');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.CLOUD_INVITE_FROM, to: [email],
        subject: 'Verify your email for Zakatech EMR Cloud',
        text: 'Enter ' + code + ' on the registration page you opened. The code expires in 10 minutes. Do not share it. If you did not request a hospital registration, ignore this email.' })
    });
    if (!response.ok) throw Error('Delivery failed');
  }
  function finish(event, result) {
    log.info?.('[hospital-signup] ' + event);
    return result;
  }
  function prompt(key, retry) {
    return '<h1>Verify your administrator email</h1><p>' +
      (retry ? 'Incorrect code. Try again.' : 'Check your inbox for an eight-digit code. It expires in 10 minutes.') +
      '</p><form method="post" action="/apply"><input type="hidden" name="challenge" value="' + key +
      '"><label>Email code<input required name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8"></label>' +
      '<button>Verify and continue</button></form><a href="/apply">Start again</a>';
  }
  // Bind both verification and the optional duplicate review to server-held details.
  async function review(fields) {
    const key = id();
    await put(key, 'REVIEW', fields, null);
    return '<input type="hidden" name="review" value="' + key + '">';
  }
  async function verify(req, form, page) {
    prune();
    const error = (message, status) => ({ response: page('<p>' + message + '</p><a href="/apply">Start again</a>', status) });
    const limited = () => finish('limited', error('Too many requests. Please try again later.', 429));
    const invalid = () => finish('invalid', error('This request is invalid or expired. Start a new registration.', 400));
    // Ordinary field mistakes are not expired verification challenges. Keep the form and report
    // only the field category to logs, never the submitted values, addresses, tokens or codes.
    const fieldError = (field, message, fields = {}) => finish('invalid-form:' + field,
      renderForm ? { response: page(renderForm(fields, message), 400) } : error(message, 400));
    // Railway edge sends X-Real-IP. Never use the first value of a forwarded chain.
    const ip = req.headers.get('x-real-ip') || '';
    const family = isIP(ip);
    const source = family === 6 ? new URL('http://[' + ip + ']').hostname : family === 4 ? ip : 'unknown';
    const address = digest(source).toString('hex');
    if (!await allow('post:' + address, 40, 10 * minute)) return limited();
    if (form.has('challenge') || form.has('review')) {
      const isReview = form.has('review');
      const key = form.get(isReview ? 'review' : 'challenge');
      if (typeof key !== 'string' || !/^[0-9a-f]{48}$/.test(key)) return invalid();
      const code = isReview ? null : String(form.get('code') || '').trim();
      const outcome = await take(key, isReview ? 'REVIEW' : 'CODE', isReview ? null : digest(key + ':' + code));
      if (outcome?.incorrect) return finish('incorrect', { response: page(prompt(key, true), 400) });
      if (!outcome?.fields) return invalid();
      return finish(isReview ? 'review-requested' : 'verified', { fields: outcome.fields, different: isReview });
    }
    if (form.has('different') || form.has('code')) return invalid();
    const fields = {};
    for (const k of ['name','slug','first','last','email','plan']) {
      if (form.getAll(k).length !== 1 || typeof form.get(k) !== 'string')
        return fieldError('structure', 'Please complete each registration field once and submit again.');
      fields[k] = form.get(k).trim();
    }
    fields.email = fields.email.toLowerCase();
    // Case and whitespace are formatting differences, not distinct hospital identities.
    // Keep the existing canonical ASCII route and database validation; do not strip other punctuation.
    fields.slug = fields.slug.toLowerCase().replace(/\s+/g, '-');
    if (fields.name.length < 3 || fields.name.length > 120)
      return fieldError('name', 'Hospital name must contain 3–120 characters.', fields);
    if (!/^[a-z][a-z0-9-]{2,39}$/.test(fields.slug))
      return fieldError('slug', 'Hospital code must start with a letter and contain 3–40 letters, numbers or hyphens. Example: unity-hospital.', fields);
    if (!fields.first || fields.first.length > 80)
      return fieldError('first', 'Enter the administrator’s first name (1–80 characters).', fields);
    if (!fields.last || fields.last.length > 80)
      return fieldError('last', 'Enter the administrator’s last name (1–80 characters).', fields);
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(fields.email) || fields.email.length > 200)
      return fieldError('email', 'Enter a valid administrator email address, for example admin@example.com.', fields);
    if (!['BASIC_V1','STANDARD_V1','PREMIUM_V1'].includes(fields.plan))
      return fieldError('plan', 'Choose Basic, Standard or Premium.', fields);
    const mailbox = digest(fields.email).toString('hex');
    if (!await allow('source:' + address, 10, 60 * minute) ||
        !await allow('cooldown:' + mailbox, 1, minute) ||
        !await allow('email:' + mailbox, 3, 60 * minute) ||
        !await allow('mail', 60, 60 * minute)) return limited();
    const key = id(), code = String(randomInt(100000000)).padStart(8, '0');
    try { await (send || mail)(fields.email, code); }
    catch { return finish('mail-failed', error('We could not send your code. Please try again in a minute.', 503)); }
    await put(key, 'CODE', fields, digest(key + ':' + code));
    return finish('code-sent', { response: page(prompt(key, false)) });
  }
  return { verify, review };
}
module.exports = { signupVerification };
