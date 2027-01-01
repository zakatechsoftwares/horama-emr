import { adminClaim, validSession, forgetSession, PASSWORD_CHANGED } from "../lib/adminSession";
import { passwordProblem, sameAsCurrent } from "../lib/passwordPolicy";
import { wsManager } from "../lib/wsManager";
import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";
import { authenticate, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { cloudMode, currentHospital } from "../lib/tenant";
import { durableLoginFailed as loginFailed, durableLoginPausedFor as loginPausedFor, durableLoginSucceeded as loginSucceeded } from "../lib/durableLoginThrottle";
import { createHash } from "crypto";

// Zakatech EMR Cloud stores only a SHA-256 fingerprint of each refresh token, so a copy of the database
// (e.g. a backup) cannot be used to resume sessions. Enterprise keeps its existing storage.
const storedToken = (token: string) => (cloudMode ? "sha256:" + createHash("sha256").update(token).digest("hex") : token);

// Cloud: tokens name the hospital they were issued for, so every later request runs in that hospital.
const hospitalClaim = () => (cloudMode ? { hid: currentHospital() } : {});

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";
const ACCESS_EXPIRES = process.env.ACCESS_TOKEN_EXPIRES_IN || "15m";
const REFRESH_EXPIRES = process.env.REFRESH_TOKEN_EXPIRES_IN || "7d";
const EXEMPT_ROLES = ["LAB_SCIENTIST", "LAB_TECHNICIAN", "PHARMACIST", "PHARMACY_TECHNICIAN", "RECEPTIONIST"];

function signAccess(user: { passwordHash: string; id: string; role: UserRole; email: string; firstName: string; lastName: string; canApproveFinance: boolean; isHeadOfCadre: boolean }) {
  return jwt.sign(
    { ...adminClaim(user), sub: user.id, role: user.role, email: user.email, firstName: user.firstName, lastName: user.lastName, canApproveFinance: user.canApproveFinance, isHeadOfCadre: user.isHeadOfCadre, ...hospitalClaim() },
    JWT_SECRET,
    { expiresIn: ACCESS_EXPIRES as any }
  );
}

function signRefresh(user: { id: string; passwordHash: string; role: string }) {
  return jwt.sign(
    { ...adminClaim(user), sub: user.id, salt: Math.random().toString(36).substring(2) + Date.now(), ...hospitalClaim() },
    REFRESH_SECRET,
    { expiresIn: REFRESH_EXPIRES as any }
  );
}


// POST /api/auth/login
router.post("/login", async (req: Request, res: Response) => {
  try {
    // "email" carries what the person typed: their email address or their staff ID.
    const { email, password } = req.body;
    if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password) {
      return res.status(400).json({ error: "Staff ID or email and password are required" });
    }
    if (cloudMode && !currentHospital()) {
      return res.status(400).json({ error: "Hospital code is required" });
    }

    const id = email.trim();
    const throttleKey = cloudMode ? String(currentHospital()) : "";
    if (cloudMode) {
      const wait = await loginPausedFor(throttleKey, id);
      if (wait > 0) {
        res.set("Retry-After", String(Math.ceil(wait / 1000)));
        return res.status(429).json({ error: `Too many sign-in attempts. Try again in ${Math.ceil(wait / 60000)} minute(s).` });
      }
    }
    // Staff IDs are unique within a hospital (on Cloud, the signed-in hospital's list is the only one visible).
    const user = id.includes("@")
      ? await prisma.user.findUnique({ where: { email: id.toLowerCase() } })
      : await prisma.user.findFirst({ where: { staffId: { equals: id, mode: "insensitive" } } });
    if (!user || !user.isActive) {
      if (cloudMode) await loginFailed(throttleKey, id);
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      if (cloudMode) await loginFailed(throttleKey, id);
      return res.status(401).json({ error: "Invalid credentials" });
    }
    if (cloudMode) await loginSucceeded(throttleKey, id);

    const accessToken = signAccess(user as any);
    const refreshToken = signRefresh(user);

    // Store refresh token (valid for 7 days)
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);
    await prisma.refreshToken.create({
      data: { token: storedToken(refreshToken), userId: user.id, expiresAt },
    });

    try {
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "USER_LOGIN",
          entity: "SESSION",
          ipAddress: req.ip || req.socket.remoteAddress,
          userAgent: req.headers["user-agent"],
        }
      });
    } catch (e) {
      console.error("Failed to log login", e);
    }

    return res.json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        staffId: user.staffId,
        canApproveFinance: user.canApproveFinance,
        isHeadOfCadre: user.isHeadOfCadre,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/auth/refresh
router.post("/refresh", async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: "Refresh token required" });
    if (cloudMode && !currentHospital()) return res.status(401).json({ error: "Invalid refresh token" });

    // Cloud: sessions issued before fingerprints were introduced are still found once, then rotated.
    const payload = jwt.verify(refreshToken, REFRESH_SECRET) as { sub: string; revision?: string; iat?: number };
    // Review P3 (second recheck): rotation runs in one transaction that first locks the user's row. A password
    // change, reset or recovery updates that row, so they run one after the other: a refresh that started first
    // finishes first (and the change then ends the new session too); one that starts after finds its token gone.
    // The token is spent conditionally, so it works once only.
    const issued = await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${payload.sub} FOR UPDATE`;
      if (!locked) return null;
      const candidates = cloudMode ? [storedToken(refreshToken), refreshToken] : [refreshToken];
      const spent = await tx.refreshToken.updateMany({ where: { token: { in: candidates }, userId: payload.sub, revoked: false, expiresAt: { gt: new Date() } }, data: { revoked: true } });
      if (spent.count !== 1) return null;
      const user = await tx.user.findUnique({ where: { id: payload.sub } });
      if (!user || !user.isActive) return null;
      if (cloudMode && !await validSession(user.id, user.role, payload.revision, payload.iat)) return null;
      const newRefresh = signRefresh(user);
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      await tx.refreshToken.create({ data: { token: storedToken(newRefresh), userId: user.id, expiresAt } });
      return { accessToken: signAccess(user as any), refreshToken: newRefresh };
    });
    if (!issued) return res.status(401).json({ error: "Invalid refresh token" });
    return res.json(issued);
  } catch {
    return res.status(401).json({ error: "Invalid refresh token" });
  }
});

// POST /api/auth/heartbeat
router.post("/heartbeat", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.json({ ok: true });
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.refreshToken.updateMany({
      where: { 
        userId: req.user.id, 
        revoked: false,
        expiresAt: { gt: new Date() }
      },
      data: { expiresAt }
    });

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: "Heartbeat failed" });
  }
});

// POST /api/auth/logout
router.post("/logout", authenticate, async (req: AuthRequest, res: Response) => {
  const { refreshToken } = req.body;
  if (refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { token: { in: [...new Set([storedToken(refreshToken), refreshToken])] }, userId: req.user!.id },
      data: { revoked: true },
    });
  }

  try {
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "USER_LOGOUT",
        entity: "SESSION",
        ipAddress: req.ip || req.socket.remoteAddress,
        userAgent: req.headers["user-agent"],
      }
    });
  } catch (e) {
    console.error("Failed to log logout", e);
  }

  return res.json({ ok: true });
});

// GET /api/auth/me
router.get("/me", authenticate, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, firstName: true, lastName: true, email: true, role: true, staffId: true, isActive: true, canApproveFinance: true, isHeadOfCadre: true },
  });
  return user ? res.json(user) : res.status(404).json({ error: "User not found" });
});

// POST /api/auth/change-password
router.post("/change-password", authenticate, async (req: AuthRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json({ error: problem });

  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) return res.status(404).json({ error: "User not found" });

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) return res.status(400).json({ error: "Incorrect current password" });
  // Compared against the stored hash, so a change bcrypt would ignore (after 72 bytes) is caught too.
  if (await sameAsCurrent(newPassword, user.passwordHash)) {
    return res.status(400).json({ error: "Choose a new password that is different from your current one." });
  }

  // New password and revocation of every refresh session commit together; the new hash also changes
  // the session revision, so access tokens from other devices stop working (review P3).
  const newHash = await bcrypt.hash(newPassword, 10);
  // Only if the password is still the one checked above (a reset elsewhere in between wins).
  const changed = await prisma.$transaction(async (tx) => {
    const done = await tx.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash: newHash } });
    if (done.count !== 1) return false;
    await tx.refreshToken.deleteMany({ where: { userId: user.id } });
    await tx.auditLog.create({ data: { userId: user.id, entity: "SESSION", action: PASSWORD_CHANGED } });
    return true;
  });
  if (!changed) return res.status(409).json({ error: "Your password was changed somewhere else a moment ago. Sign in again." });
  forgetSession(user.id);
  wsManager.disconnectUser(user.id);

  return res.json({ ok: true });
});

export default router;
