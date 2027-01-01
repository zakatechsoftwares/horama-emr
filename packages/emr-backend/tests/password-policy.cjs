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
  assert.equal(r.status, 401); assert.match((await r.json()).error, /password was changed/);
  assert.equal(await prisma.refreshToken.count({ where: { userId: user.id } }), 0);
  const fresh = await prisma.user.findUnique({ where: { id: user.id } });
  assert.equal((await call('/api/auth/me', token(fresh.passwordHash))).status, 200, 'a session started after the change works');
  console.log('PASS P3: earlier sessions end when the password changes');

  server.close(); await prisma.$disconnect();
  console.log('All password regression tests passed');
})().catch(async (e) => { console.error(e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
