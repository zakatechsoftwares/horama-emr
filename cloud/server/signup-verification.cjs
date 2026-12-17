'use strict';
const { randomBytes, randomInt, createHash, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');

const minute = 60000;
const id = () => randomBytes(24).toString('hex');
const digest = value => createHash('sha256').update(value).digest();

// The operator runs as a single replica. Restarting invalidates pending challenges.
function signupVerification({ env = process.env, send, now = Date.now, log = console } = {}) {
  const pending = new Map();
  const windows = new Map();
  function prune() {
    const time = now();
    for (const [key, v] of pending) if (v.until <= time) pending.delete(key);
    for (const [key, v] of windows) if (v.until <= time) windows.delete(key);
  }
  const timer = setInterval(prune, minute);
  timer.unref();

  function allow(key, count, duration) {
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
  function review(fields) {
    const key = id();
    pending.set(key, { fields, until: now() + 10 * minute, review: true });
    return '<input type="hidden" name="review" value="' + key + '">';
  }
  async function verify(req, form, page) {
    prune();
    const error = (message, status) => ({ response: page('<p>' + message + '</p><a href="/apply">Start again</a>', status) });
    const limited = () => finish('limited', error('Too many requests. Please try again later.', 429));
    const invalid = () => finish('invalid', error('This request is invalid or expired. Start a new registration.', 400));
    // Railway edge sends X-Real-IP. Never use the first value of a forwarded chain.
    const ip = req.headers.get('x-real-ip') || '';
    const family = isIP(ip);
    const source = family === 6 ? new URL('http://[' + ip + ']').hostname : family === 4 ? ip : 'unknown';
    const address = digest(source).toString('hex');
    if (!allow('post:' + address, 40, 10 * minute)) return limited();
    if (form.has('challenge') || form.has('review')) {
      const isReview = form.has('review');
      const key = form.get(isReview ? 'review' : 'challenge');
      const entry = pending.get(key);
      if (!entry || !!entry.review !== isReview) return invalid();
      if (!isReview) {
        const code = String(form.get('code') || '').trim();
        if (!timingSafeEqual(entry.hash, digest(key + ':' + code))) {
          if (--entry.left <= 0) { pending.delete(key); return invalid(); }
          return finish('incorrect', { response: page(prompt(key, true), 400) });
        }
      }
      pending.delete(key);
      return finish(isReview ? 'review-requested' : 'verified', { fields: entry.fields, different: isReview });
    }
    if (form.has('different') || form.has('code')) return invalid();
    const fields = {};
    for (const k of ['name','slug','first','last','email','plan']) {
      if (form.getAll(k).length !== 1 || typeof form.get(k) !== 'string') return invalid();
      fields[k] = form.get(k).trim();
    }
    fields.email = fields.email.toLowerCase();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(fields.email) || fields.email.length > 200 ||
        !/^[a-z][a-z0-9-]{2,39}$/.test(fields.slug) || fields.name.length < 3 || fields.name.length > 120 ||
        !fields.first || !fields.last || fields.first.length > 80 || fields.last.length > 80 ||
        !['DEMO_MONTHLY_V1','DEMO_PLUS_V1'].includes(fields.plan)) return invalid();
    const mailbox = digest(fields.email).toString('hex');
    if (!allow('source:' + address, 10, 60 * minute) ||
        !allow('cooldown:' + mailbox, 1, minute) ||
        !allow('email:' + mailbox, 3, 60 * minute) ||
        !allow('mail', 60, 60 * minute)) return limited();
    const key = id(), code = String(randomInt(100000000)).padStart(8, '0');
    try { await (send || mail)(fields.email, code); }
    catch { return finish('mail-failed', error('We could not send your code. Please try again in a minute.', 503)); }
    pending.set(key, { fields, hash: digest(key + ':' + code), left: 5, until: now() + 10 * minute });
    return finish('code-sent', { response: page(prompt(key, false)) });
  }
  return { verify, review };
}
module.exports = { signupVerification };
