// Regression tests for review findings P1–P3 (sample): one byte-aware password rule, effective-reuse check,
// and sessions ending when the password changes. Needs a disposable PostgreSQL with migrations (DATABASE_URL).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-' + crypto.randomBytes(8).toString('hex');
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is required'); process.exit(1); }
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../dist/lib/prisma').default;
const { passwordProblem } = require('../dist/lib/passwordPolicy');
const { passwordVersion } = require('../dist/lib/sessionRevocation');

(async () => {
  // P1/P2: characters, bytes, spaces
  assert.match(passwordProblem('short7!'), /at least 8/);
  assert.equal(passwordProblem('eight888'), null);
  assert.equal(passwordProblem('a'.repeat(72)), null);
  assert.match(passwordProblem('a'.repeat(73)), /too long/);
  assert.match(passwordProblem('é'.repeat(37)), /too long/, '37 two-byte letters are 74 bytes');
  assert.equal(passwordProblem('é'.repeat(36)), null);
  assert.match(passwordProblem('        '), /only spaces/);
  console.log('PASS P1/P2: one byte-aware rule');

  const app = express(); app.use(express.json());
  app.use('/api/auth', require('../dist/controllers/authController').default);
  const server = app.listen(0); const base = 'http://127.0.0.1:' + server.address().port;
  const n = crypto.randomBytes(4).toString('hex');
  const oldPw = 'Old-password-' + 'x'.repeat(60); // 73+ chars: longer than bcrypt reads
  const user = await prisma.user.create({ data: { staffId: 'TEST-' + n, email: `test-${n}@example.test`, firstName: 'Test', lastName: 'User',
    role: 'CASHIER', passwordHash: await bcrypt.hash(oldPw.slice(0, 72), 10) } });
  const token = (hash) => jwt.sign({ sub: user.id, role: 'CASHIER', email: user.email, firstName: 'Test', lastName: 'User',
    pwv: passwordVersion(hash) }, process.env.JWT_SECRET, { expiresIn: '15m' });
  const call = (path, tok, body) => fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });

  const other = token(user.passwordHash); // a second device signed in earlier
  assert.equal((await call('/api/auth/me', other)).status, 200);
  await prisma.refreshToken.create({ data: { token: 'rt-' + n, userId: user.id, expiresAt: new Date(Date.now() + 86400000) } });

  // P1: a change that bcrypt would ignore (same first 72 bytes) is refused as the same password
  let r = await call('/api/auth/change-password', other, { currentPassword: oldPw.slice(0, 72), newPassword: oldPw.slice(0, 72) });
  assert.equal(r.status, 400); assert.match((await r.json()).error, /different/);
  console.log('PASS P1: effective reuse refused');

  // P3: after a real change the other device's token and refresh sessions stop working
  r = await call('/api/auth/change-password', other, { currentPassword: oldPw.slice(0, 72), newPassword: 'Brand-new-pass-1' });
  assert.equal(r.status, 200);
  r = await call('/api/auth/me', other);
  assert.equal(r.status, 401); assert.match((await r.json()).error, /session has ended|password was changed/);
  assert.equal(await prisma.refreshToken.count({ where: { userId: user.id } }), 0);
  const fresh = await prisma.user.findUnique({ where: { id: user.id } });
  assert.equal((await call('/api/auth/me', token(fresh.passwordHash))).status, 200, 'a session started after the change works');
  console.log('PASS P3: earlier sessions end when the password changes');

  // ── Second recheck ──────────────────────────────────────────────────────────────────────────
  const { spawn } = require('node:child_process');
  const WebSocket = require('ws');
  app.use('/api/users', require('../dist/controllers/usersController').default);
  const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret';
  const mkUser = async (role, pw) => prisma.user.create({ data: { staffId: role + '-' + crypto.randomBytes(3).toString('hex'), email: `${role.toLowerCase()}-${crypto.randomBytes(3).toString('hex')}@example.test`,
    firstName: 'Test', lastName: role, role, passwordHash: await bcrypt.hash(pw, 4) } });
  const tok = (u) => jwt.sign({ sub: u.id, role: u.role, email: u.email, firstName: 'Test', lastName: u.role, pwv: passwordVersion(u.passwordHash) }, process.env.JWT_SECRET, { expiresIn: '15m' });
  const refreshFor = async (u) => { const t = jwt.sign({ sub: u.id, salt: crypto.randomBytes(6).toString('hex') }, REFRESH_SECRET, { expiresIn: '7d' });
    await prisma.refreshToken.create({ data: { token: t, userId: u.id, expiresAt: new Date(Date.now() + 86400000) } }); return t; };
  const postAt = (b, path, t, body) => fetch(b + path, { method: 'POST', headers: { ...(t ? { Authorization: 'Bearer ' + t } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const admin = await mkUser('ADMIN', 'Admin-fictional-1');

  // P2: an administrator cannot "reset" a password to the one already in use (effective bcrypt comparison).
  const staffPw = 'Staff-fictional-' + 'y'.repeat(60);
  const staff = await mkUser('NURSE', staffPw.slice(0, 72));
  r = await postAt(base, `/api/users/${staff.id}/reset-password`, tok(admin), { newPassword: staffPw.slice(0, 72) });
  assert.equal(r.status, 400, 'reset to the password already in use was accepted');
  assert.match((await r.json()).error, /different/);
  r = await postAt(base, `/api/users/${staff.id}/reset-password`, tok(admin), { newPassword: 'é'.repeat(37) });
  assert.equal(r.status, 400, 'byte limit applies to resets');
  console.log('PASS P2 (recheck): admin reset refuses the current password and keeps the byte limit');

  // P3: a refresh that started before a reset cannot leave a working session after it.
  const victim = await mkUser('CASHIER', 'Victim-fictional-1');
  const rt = await refreshFor(victim);
  let refreshed;
  await prisma.$transaction(async (tx) => {
    // Hold the refresh session's row so the refresh (started first) and the reset (started second) overlap.
    await tx.$queryRaw`SELECT id FROM refresh_tokens WHERE token = ${rt} FOR UPDATE`;
    refreshed = postAt(base, '/api/auth/refresh', null, { refreshToken: rt });
    await new Promise((res) => setTimeout(res, 400));
    const reset = postAt(base, `/api/users/${victim.id}/reset-password`, tok(admin), { newPassword: 'Reset-fictional-2' });
    await new Promise((res) => setTimeout(res, 2000)); // long enough for the reset to hash and reach the database
    refreshed = [refreshed, reset];
  }, { timeout: 20000 });
  const [refRes, resetRes] = await Promise.all(refreshed);
  assert.equal(resetRes.status, 200, 'reset done');
  if (refRes.status === 200) {
    const pair = await refRes.json();
    assert.equal((await postAt(base, '/api/auth/refresh', null, { refreshToken: pair.refreshToken })).status, 401, 'the refresh session made during the reset still works');
    assert.equal((await call('/api/auth/me', pair.accessToken)).status, 401, 'the access token made during the reset still works');
  }
  assert.equal(await prisma.refreshToken.count({ where: { userId: victim.id, revoked: false } }), 0, 'a refresh session survived the reset');
  // The same refresh token cannot be spent twice at once.
  const twice = await refreshFor(admin);
  const both = await Promise.all([1, 2].map(() => postAt(base, '/api/auth/refresh', null, { refreshToken: twice })));
  assert.equal(both.filter((x) => x.status === 200).length, 1, 'one refresh token gave two sessions');
  console.log('PASS P3 (recheck): refresh racing a reset, and double-spent refresh tokens');

  // P3 (third recheck): a sign-in that checked the password just before a reset cannot start a session after it.
  const loginPw = 'Login-fictional-1';
  const signer = await mkUser('NURSE', loginPw);
  const realCompare = bcrypt.compare;
  let resetDone = null;
  bcrypt.compare = async (plain, hash) => {
    const ok = await realCompare(plain, hash);
    if (plain === loginPw && !resetDone) {
      bcrypt.compare = realCompare; // the reset's own check runs normally
      // The password was right a moment ago; an administrator resets it before the session is created.
      resetDone = await postAt(base, `/api/users/${signer.id}/reset-password`, tok(admin), { newPassword: 'Login-fictional-2' });
    }
    return ok;
  };
  const login = await postAt(base, '/api/auth/login', null, { email: signer.email, password: loginPw });
  bcrypt.compare = realCompare;
  assert.equal(resetDone && resetDone.status, 200, 'the reset ran during the sign-in');
  if (login.status === 200) {
    const pair = await login.json();
    assert.equal((await call('/api/auth/me', pair.accessToken)).status, 401, 'the access token from the overlapping sign-in works after the reset');
    assert.equal((await postAt(base, '/api/auth/refresh', null, { refreshToken: pair.refreshToken })).status, 401, 'the refresh session from the overlapping sign-in survived the reset');
  }
  assert.equal(await prisma.refreshToken.count({ where: { userId: signer.id, revoked: false } }), 0, 'a refresh session from before the reset is still live');
  // Many sign-ins racing many resets: no session may outlive the last reset.
  for (let i = 0; i < 5; i++) {
    const pw = 'Race-fictional-' + i;
    await prisma.user.update({ where: { id: signer.id }, data: { passwordHash: await bcrypt.hash(pw, 4) } });
    await prisma.refreshToken.deleteMany({ where: { userId: signer.id } });
    const results = await Promise.all([
      postAt(base, '/api/auth/login', null, { email: signer.email, password: pw }),
      postAt(base, `/api/users/${signer.id}/reset-password`, tok(admin), { newPassword: 'Race-fictional-new-' + i }),
      postAt(base, '/api/auth/login', null, { email: signer.email, password: pw }),
    ]);
    assert.equal(results[1].status, 200);
    const hashNow = (await prisma.user.findUnique({ where: { id: signer.id } })).passwordHash;
    for (const r of [results[0], results[2]]) if (r.status === 200) {
      const pair = await r.json();
      const live = (await postAt(base, '/api/auth/refresh', null, { refreshToken: pair.refreshToken })).status;
      const claims = jwt.decode(pair.accessToken);
      if (claims.pwv !== passwordVersion(hashNow)) assert.equal(live, 401, `round ${i}: a session from the old password survived`);
    }
  }
  console.log('PASS P3 (third): sign-in racing a password reset leaves no session from the old password');

  // P3 (third recheck): refresh tokens are bound to the password they were issued under.
  const bound = await mkUser('CASHIER', 'Bound-fictional-1');
  const boundLogin = await (await postAt(base, '/api/auth/login', null, { email: bound.email, password: 'Bound-fictional-1' })).json();
  assert.ok(jwt.decode(boundLogin.refreshToken).pwv, 'refresh token carries the password fingerprint');
  // Even if a refresh session row were somehow left behind, a token from the old password is refused.
  await prisma.user.update({ where: { id: bound.id }, data: { passwordHash: await bcrypt.hash('Bound-fictional-2', 4) } });
  assert.equal((await postAt(base, '/api/auth/refresh', null, { refreshToken: boundLogin.refreshToken })).status, 401, 'refresh token from the old password accepted');
  console.log('PASS P3 (third): refresh tokens are bound to the password');

  // P3: tokens from before fingerprints existed are refused (the app refreshes them).
  const legacy = jwt.sign({ sub: admin.id, role: 'ADMIN', email: admin.email }, process.env.JWT_SECRET, { expiresIn: '15m' });
  assert.equal((await call('/api/auth/me', legacy)).status, 401, 'legacy token without a fingerprint accepted');
  console.log('PASS P3 (recheck): legacy tokens refused');

  // P3: a second application instance refuses an old token at once and closes its sockets.
  const child = spawn(process.execPath, [require.resolve('./helpers/second-instance.cjs')], { env: { ...process.env, SOCKET_RECHECK_MS: '500' }, stdio: ['ignore', 'pipe', 'inherit'] });
  // The child prints log lines too; its port is the first line that is only digits.
  const port = await new Promise((res, rej) => { let buf = ''; child.stdout.on('data', (d) => { buf += d; const m = buf.match(/^(\d+)$/m); if (m) res(Number(m[1])); }); child.once('exit', rej); });
  const other2 = 'http://127.0.0.1:' + port;
  try {
    const person = await mkUser('DOCTOR', 'Person-fictional-1');
    const oldTok = tok(person);
    assert.equal((await fetch(other2 + '/api/auth/me', { headers: { Authorization: 'Bearer ' + oldTok } })).status, 200); // warms any cache there
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    const authed = new Promise((res) => ws.on('message', (m) => { if (JSON.parse(String(m)).type === 'AUTH_OK') res(); }));
    ws.send(JSON.stringify({ type: 'AUTH', token: oldTok }));
    await authed;
    const closed = new Promise((res) => ws.once('close', (code) => res(code)));
    r = await postAt(base, `/api/users/${person.id}/reset-password`, tok(admin), { newPassword: 'Person-fictional-2' });
    assert.equal(r.status, 200);
    assert.equal((await fetch(other2 + '/api/auth/me', { headers: { Authorization: 'Bearer ' + oldTok } })).status, 401, 'the other instance still accepted the old token');
    const code = await Promise.race([closed, new Promise((res) => setTimeout(() => res('still open'), 5000))]);
    assert.equal(code, 4001, 'the other instance kept the old socket open');
  } finally { child.kill(); }
  console.log('PASS P3 (recheck): another instance refuses old tokens at once and closes old sockets');

  server.close(); await prisma.$disconnect();
  console.log('All password regression tests passed');
})().catch(async (e) => { console.error(e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
