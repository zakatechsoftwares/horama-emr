import { Router, Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "crypto";
import prisma from "../lib/prisma";
import { currentHospital } from "../lib/tenant";
import { hospitalBrand } from "../lib/hospitalBrand";
import { sendEmail } from "../services/emailService";

/**
 * Zakatech EMR Cloud only: a new hospital's first administrator sets a password.
 *
 * Zakatech links the first administrator when onboarding a hospital; that staff account starts without a
 * password (cloud/sql/068). From the sign-in page the administrator asks for a one-time link, which goes to the
 * email on the account and works once within 24 hours. Every other account is managed in Staff Users.
 * Replies never reveal whether an email belongs to the hospital.
 */
const router = Router();
const NO_PASSWORD = "DISABLED-NOT-A-PASSWORD-HASH";
const LINK_HOURS = 24;
const MAX_LINKS_PER_DAY = 5;
const NEUTRAL = {
  ok: true,
  message:
    "If this email belongs to the hospital's administrator and no password has been set yet, a set-up link has been sent to it.",
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const isEmail = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

function requireHospital(_req: Request, res: Response, next: NextFunction) {
  if (!currentHospital())
    return res.status(400).json({ error: "Hospital code is required" });
  next();
}

async function deliver(to: string, link: string, hospitalName: string) {
  const subject = "Set up your Zakatech EMR administrator account";
  const text = `${hospitalName} is ready on Zakatech EMR Cloud.

Open this link to set your administrator password: ${link}

The link works once and expires within ${LINK_HOURS} hours. After that, sign in with this email address and your new password. The page you finish on shows your hospital's own sign-in link: share it with your staff, then add them under Staff Users.

If you were not expecting this email, you can ignore it.`;
  // Gmail (the same Gmail API set-up as Horama's other emails) when configured, else Resend.
  if (process.env.GMAIL_USER && process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN) {
    await sendEmail(to, subject, text);
    return;
  }
  const key = process.env.RESEND_API_KEY;
  const from = process.env.CLOUD_INVITE_FROM;
  if (key && from) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "horama-admin-" + sha256(link),
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (r.ok) return;
    throw new Error(`Email provider refused the message (${r.status})`);
  }
  // Staging without an email provider: the link appears only in the server log, for the operator.
  if (process.env.CLOUD_SETUP_LINK_LOG === "on") {
    console.warn(
      `[admin-setup] No email provider configured. Set-up link for ${to}: ${link}`,
    );
    return;
  }
  throw new Error(
    "No email provider configured for administrator set-up links",
  );
}

router.post(
  "/request",
  requireHospital,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const email =
        typeof req.body?.email === "string"
          ? req.body.email.trim().toLowerCase()
          : "";
      if (!isEmail(email))
        return res.status(400).json({ error: "Enter a valid email address" });

      const user = await prisma.user.findFirst({
        where: {
          email,
          isActive: true,
          role: { in: ["ADMIN", "PROPRIETOR"] as any },
          passwordHash: NO_PASSWORD,
        },
        select: { id: true, email: true },
      });
      if (!user) return res.json(NEUTRAL);

      // From here on the reply is the same whatever happens, so errors cannot reveal an administrator's email.
      try {
        const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM cloud_core.horama_admin_setup
      WHERE user_id = ${user.id} AND created_at > now() - interval '24 hours'`;
        if (n >= MAX_LINKS_PER_DAY) return res.json(NEUTRAL);

        const token = randomBytes(32).toString("base64url");
        await prisma.$transaction([
          prisma.$executeRaw`UPDATE cloud_core.horama_admin_setup SET used_at = now() WHERE user_id = ${user.id} AND used_at IS NULL`,
          prisma.$executeRaw`INSERT INTO cloud_core.horama_admin_setup(user_id, token_hash, expires_at)
        VALUES (${user.id}, ${sha256(token)}, now() + interval '24 hours')`,
        ]);

        const web = (process.env.CLOUD_WEB_URL || process.env.CORS_ORIGIN || "")
          .split(",")[0]
          .trim();
        const code = String(req.body.hospital || req.query.hospital || "");
        const link = `${web}/setup-admin?hospital=${encodeURIComponent(code)}#${token}`;
        await deliver(user.email, link, await hospitalBrand("your hospital"));
      } catch (err) {
        console.error("[admin-setup] could not issue a set-up link:", err);
      }
      return res.json(NEUTRAL);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/complete",
  requireHospital,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = typeof req.body?.token === "string" ? req.body.token : "";
      const password =
        typeof req.body?.password === "string" ? req.body.password : "";
      if (!/^[A-Za-z0-9_-]{43}$/.test(token))
        return res
          .status(400)
          .json({ error: "This set-up link is not valid. Ask for a new one." });
      if (password.length < 10 || password.length > 128)
        return res
          .status(400)
          .json({ error: "Use a password of 10 to 128 characters." });

      const hash = await bcrypt.hash(password, 10);
      const done = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string; user_id: string }[]>`
        UPDATE cloud_core.horama_admin_setup SET used_at = now()
        WHERE token_hash = ${sha256(token)} AND used_at IS NULL AND expires_at > now()
        RETURNING id::text, user_id`;
        if (rows.length !== 1) return null;
        const { count } = await tx.user.updateMany({
          where: {
            id: rows[0].user_id,
            isActive: true,
            passwordHash: NO_PASSWORD,
          },
          data: { passwordHash: hash },
        });
        return count === 1 ? rows[0].user_id : null;
      });
      if (!done)
        return res
          .status(400)
          .json({
            error:
              "This set-up link is not valid or has expired. Ask for a new one.",
          });
      const user = await prisma.user.findUnique({
        where: { id: done },
        select: { email: true },
      });
      return res.json({ ok: true, email: user?.email });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
