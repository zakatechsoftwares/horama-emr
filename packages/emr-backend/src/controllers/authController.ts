import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";
import { authenticate, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { passwordProblem, sameAsCurrent } from "../lib/passwordPolicy";
import { notePasswordChanged, passwordVersion } from "../lib/sessionRevocation";
import { wsManager } from "../lib/wsManager";

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";
const ACCESS_EXPIRES = process.env.ACCESS_TOKEN_EXPIRES_IN || "15m";
const REFRESH_EXPIRES = process.env.REFRESH_TOKEN_EXPIRES_IN || "7d";
const EXEMPT_ROLES = ["LAB_SCIENTIST", "LAB_TECHNICIAN", "PHARMACIST", "PHARMACY_TECHNICIAN", "RECEPTIONIST"];

function signAccess(user: { id: string; role: UserRole; email: string; firstName: string; lastName: string; canApproveFinance: boolean; isHeadOfCadre: boolean; passwordHash: string }) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email, firstName: user.firstName, lastName: user.lastName, canApproveFinance: user.canApproveFinance, isHeadOfCadre: user.isHeadOfCadre,
      pwv: passwordVersion(user.passwordHash) },
    JWT_SECRET,
    { expiresIn: ACCESS_EXPIRES as any }
  );
}

// Refresh tokens carry the same password fingerprint as access tokens (review P3, third recheck).
function signRefresh(userId: string, passwordHash: string) {
  return jwt.sign(
    { sub: userId, pwv: passwordVersion(passwordHash), salt: Math.random().toString(36).substring(2) + Date.now() },
    REFRESH_SECRET,
    { expiresIn: REFRESH_EXPIRES as any }
  );
}

// POST /api/auth/login
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Review P3 (third recheck): the password was checked above, outside any lock (it is slow on purpose).
    // The session is created under the user's row lock, and only if the account is still active and the
    // password hash is still the one that was checked. A reset updates that row, so it either finishes first
    // (and this sign-in is refused) or waits for this sign-in and then ends the new session.
    const session = await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
      if (!locked) return null;
      const now = await tx.user.findUnique({ where: { id: user.id } });
      if (!now || !now.isActive || now.passwordHash !== user.passwordHash) return null;
      const refreshToken = signRefresh(now.id, now.passwordHash);
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      await tx.refreshToken.create({ data: { token: refreshToken, userId: now.id, expiresAt } });
      return { accessToken: signAccess(now as any), refreshToken };
    });
    if (!session) return res.status(401).json({ error: "Invalid credentials" });
    const { accessToken, refreshToken } = session;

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

    const payload = jwt.verify(refreshToken, REFRESH_SECRET) as { sub: string; pwv?: string };
    // Review P3 (second recheck): rotation runs in one transaction that first locks the user's row. A password
    // change or reset updates that row, so the two run one after the other: either the refresh finishes first
    // (and the change then deletes the new refresh session too), or the change finishes first (and this refresh
    // finds its token gone). The token is also spent conditionally, so it can be used once only.
    const issued = await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${payload.sub} FOR UPDATE`;
      if (!locked) return null;
      const spent = await tx.refreshToken.updateMany({ where: { token: refreshToken, userId: payload.sub, revoked: false, expiresAt: { gt: new Date() } }, data: { revoked: true } });
      if (spent.count !== 1) return null;
      const user = await tx.user.findUnique({ where: { id: payload.sub } });
      if (!user || !user.isActive) return null;
      // Bound to the password (third recheck). Tokens issued before the binding carry no fingerprint; they are
      // accepted only while their session row exists, and every password change deletes those rows.
      if (payload.pwv !== undefined && payload.pwv !== passwordVersion(user.passwordHash)) return null;
      const newRefresh = signRefresh(user.id, user.passwordHash);
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      await tx.refreshToken.create({ data: { token: newRefresh, userId: user.id, expiresAt } });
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
      where: { token: refreshToken, userId: req.user!.id },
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

  // New password, change time and revocation of every refresh session commit together (review P3).
  const newHash = await bcrypt.hash(newPassword, 10);
  // Only if the password is still the one checked above (a reset elsewhere in between wins).
  const changed = await prisma.$transaction(async (tx) => {
    const done = await tx.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash: newHash } });
    if (done.count !== 1) return false;
    await tx.refreshToken.deleteMany({ where: { userId: user.id } });
    return true;
  });
  if (!changed) return res.status(409).json({ error: "Your password was changed somewhere else a moment ago. Sign in again." });
  notePasswordChanged(user.id, newHash);
  wsManager.disconnectUser(user.id);

  return res.json({ ok: true });
});

export default router;
