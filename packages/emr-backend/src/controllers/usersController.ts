import { Router, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { cloudMode } from "../lib/tenant";
import { passwordProblem, sameAsCurrent } from "../lib/passwordPolicy";
import { forgetSession, PASSWORD_CHANGED } from "../lib/adminSession";
import { wsManager } from "../lib/wsManager";

const router = Router();
router.use(authenticate);

// GET /api/users — Staff directory (supports ?role=DOCTOR)
router.get("/", async (req: AuthRequest, res: Response) => {
  const { role } = req.query;
  const where: any = {};
  if (role) where.role = role;
  
  const users = await prisma.user.findMany({
    where,
    select: { id: true, staffId: true, firstName: true, lastName: true, email: true, role: true, phone: true, isActive: true, isHeadOfCadre: true, canApproveFinance: true, createdAt: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return res.json(users);
});

// POST /api/users — Admin or Proprietor
router.post("/", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const { firstName, lastName, email, password, role, phone, isHeadOfCadre } = req.body;
    if (!firstName || !lastName || !email || !password || !role) {
      return res.status(400).json({ error: "firstName, lastName, email, password and role are required" });
    }
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    if (!Object.values(UserRole).includes(role)) {
      return res.status(400).json({ error: "Invalid role" });
    }
    // Only an existing Proprietor can create another Proprietor account — an Admin
    // granting themselves/anyone else that role would be a privilege escalation.
    if (role === UserRole.PROPRIETOR && req.user!.role !== UserRole.PROPRIETOR) {
      // Zakatech EMR Cloud: a hospital that signed up by itself starts with only an administrator, so its
      // administrator may create the first Proprietor. Once one is active, only a Proprietor can add more.
      const firstProprietor = cloudMode && req.user!.role === UserRole.ADMIN &&
        (await prisma.user.count({ where: { role: UserRole.PROPRIETOR, isActive: true } })) === 0;
      if (!firstProprietor) {
        return res.status(403).json({ error: "Only a Proprietor can add a user with the Proprietor role" });
      }
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Runs before any writes so a rejected email leaves no side effects behind
    // (previously this ran after the cadre head was already demoted).
    if (process.env.ZEROBOUNCE_API_KEY) {
      try {
        const zbRes = await fetch(`https://api.zerobounce.net/v2/validate?api_key=${process.env.ZEROBOUNCE_API_KEY}&email=${encodeURIComponent(normalizedEmail)}`);
        const zbData = (await zbRes.json()) as any;
        if (zbData.status === "invalid" || zbData.status === "spamtrap" || zbData.status === "do_not_mail") {
          return res.status(400).json({
            requiresConfirmation: true,
            emailWarning: `The email address '${email}' could not be verified (Status: ${zbData.status}). Please use a valid, deliverable email address. Account creation is blocked.`
          });
        }
      } catch (err) {
        // If ZeroBounce itself is unreachable (network error), allow creation but log it
        console.error("ZeroBounce API error:", err);
      }
    }

    // Generate staff ID safely without collisions
    const rolePrefix: Record<UserRole, string> = {
      [UserRole.ADMIN]: "ADM",
      [UserRole.DOCTOR]: "DOC",
      [UserRole.NURSE]: "NRS",
      [UserRole.PHARMACIST]: "PHA",
      [UserRole.RECEPTIONIST]: "REC",
      [UserRole.CASHIER]: "CSH",
      [UserRole.ACCOUNTANT]: "ACC",
      [UserRole.PROPRIETOR]: "OWN",
      [UserRole.LAB_TECHNICIAN]: "LAB",
      [UserRole.RADIOLOGIST]: "RAD",
      [UserRole.PHARMACY_TECH]: "PHT",
      [UserRole.LAB_SCIENTIST]: "LBS",
    };
    const prefix = rolePrefix[role as UserRole] || "STF";
    const existingUsers = await prisma.user.findMany({
      where: { staffId: { startsWith: `${prefix}-` } },
      select: { staffId: true }
    });

    let maxNum = 0;
    for (const u of existingUsers) {
      if (u.staffId) {
        const parts = u.staffId.split("-");
        if (parts.length === 2) {
          const num = parseInt(parts[1], 10);
          if (!isNaN(num) && num > maxNum) {
            maxNum = num;
          }
        }
      }
    }

    let candidateNum = maxNum + 1;
    let staffId = `${prefix}-${String(candidateNum).padStart(3, "0")}`;

    // Guarantee uniqueness with fallback check
    while (await prisma.user.findUnique({ where: { staffId } })) {
      candidateNum++;
      staffId = `${prefix}-${String(candidateNum).padStart(3, "0")}`;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    
    // Strict single head logic
    let finalIsHead = isHeadOfCadre === true;
    if (finalIsHead) {
      if (role === UserRole.PHARMACY_TECH || role === UserRole.LAB_TECHNICIAN) {
        return res.status(400).json({ error: "Pharmacy and Lab Technicians cannot be assigned as cadre heads." });
      }
      // Unset previous head for this cadre
      await prisma.user.updateMany({
        where: { role, isHeadOfCadre: true },
        data: { isHeadOfCadre: false }
      });
    }

    const user = await prisma.user.create({
      data: { staffId, firstName, lastName, email: normalizedEmail, passwordHash, role, phone, isHeadOfCadre: finalIsHead },
      select: { id: true, staffId: true, firstName: true, lastName: true, email: true, role: true, phone: true, isActive: true, canApproveFinance: true, isHeadOfCadre: true },
    });

    return res.status(201).json(user);
  } catch (err: any) {
    if (err.code === "P2002") {
      const target = String(err.meta?.target || "");
      if (target.includes("staffId")) {
        return res.status(409).json({ error: "System error: Staff ID collision. Please try again." });
      }
      return res.status(409).json({ error: "Email already exists" });
    }
    return res.status(500).json({ error: "Internal server error" });
  }
});

// PATCH /api/users/:id — Admin or Proprietor
router.patch("/:id", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const { firstName, lastName, phone, isActive, isHeadOfCadre, role } = req.body;

    // Only an existing Proprietor can promote someone TO Proprietor — checked against
    // the role actually being requested, not the target's current role, so an Admin
    // editing an existing Proprietor's other fields (name/phone/active) without
    // touching their role isn't blocked by this.
    if (role === UserRole.PROPRIETOR && req.user!.role !== UserRole.PROPRIETOR) {
      return res.status(403).json({ error: "Only a Proprietor can grant the Proprietor role" });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: req.params.id as string } });
    if (!targetUser) return res.status(404).json({ error: "User not found" });

    const newRole = role || targetUser.role;
    let finalIsHead = typeof isHeadOfCadre === "boolean" ? isHeadOfCadre : targetUser.isHeadOfCadre;

    if (finalIsHead) {
      if (newRole === UserRole.PHARMACY_TECH || newRole === UserRole.LAB_TECHNICIAN) {
        finalIsHead = false;
      } else if (newRole !== targetUser.role || !targetUser.isHeadOfCadre) {
        // Unset previous head for this new cadre
        await prisma.user.updateMany({
          where: { role: newRole as UserRole, isHeadOfCadre: true, id: { not: targetUser.id } },
          data: { isHeadOfCadre: false }
        });
      }
    }

    const user = await prisma.user.update({
      where: { id: (req.params.id as string) },
      data: { 
        firstName, 
        lastName, 
        phone, 
        isActive, 
        role: newRole as UserRole, 
        isHeadOfCadre: finalIsHead 
      },
      select: { id: true, staffId: true, firstName: true, lastName: true, email: true, role: true, phone: true, isActive: true, isHeadOfCadre: true },
    });
    return res.json(user);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/users/:id — Admin & Proprietor only
router.delete("/:id", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser) return res.status(404).json({ error: "User not found" });

    try {
      // First attempt hard delete
      await prisma.user.delete({ where: { id } });
      return res.json({ ok: true, message: "User deleted successfully." });
    } catch (error: any) {
      if (error.code === "P2003" || error.message?.includes("foreign key")) {
        // Soft delete / archive user if foreign keys exist (e.g. encounters, handovers, duty roster, invoices)
        const archivedEmail = `archived_${Date.now()}_${targetUser.email}`;
        await prisma.user.update({
          where: { id },
          data: {
            isActive: false,
            isHeadOfCadre: false,
            email: archivedEmail,
          },
        });

        // Revoke active refresh tokens
        await prisma.refreshToken.deleteMany({ where: { userId: id } });

        return res.json({
          ok: true,
          archived: true,
          message: "User account deactivated and archived successfully because historical records exist.",
        });
      }
      throw error;
    }
  } catch (error: any) {
    console.error("Error deleting user:", error);
    return res.status(500).json({ error: error.message || "Failed to delete user" });
  }
});

// POST /api/users/:id/reset-password — Admin & Proprietor only
router.post("/:id/reset-password", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const { newPassword } = req.body;
    const problem = passwordProblem(newPassword);
    if (problem) return res.status(400).json({ error: problem });

    const id = req.params.id as string;
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return res.status(404).json({ error: "User not found" });

    if (await sameAsCurrent(newPassword, user.passwordHash))
      return res.status(400).json({ error: "Choose a password different from the staff member's current one." });
    // New password and session revocation commit together; live sessions end at once.
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { passwordHash } }),
      prisma.refreshToken.deleteMany({ where: { userId: id } }),
      // Ends tokens from before session revisions existed too (review P3, second recheck).
      prisma.auditLog.create({ data: { userId: id, entity: "SESSION", action: PASSWORD_CHANGED } }),
    ]);
    forgetSession(id);
    wsManager.disconnectUser(id);

    return res.json({ ok: true, message: `Password for ${user.firstName} ${user.lastName} updated successfully.` });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to reset password" });
  }
});

// PATCH /api/users/:id/finance-approval — Proprietor/Admin only
router.patch("/:id/finance-approval", authorize(UserRole.PROPRIETOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { canApproveFinance } = req.body;
    if (typeof canApproveFinance !== "boolean") {
      return res.status(400).json({ error: "canApproveFinance must be a boolean" });
    }
    const user = await prisma.user.update({
      where: { id: req.params.id as string },
      data: { canApproveFinance },
      select: { id: true, staffId: true, firstName: true, lastName: true, email: true, role: true, canApproveFinance: true }
    });
    return res.json(user);
  } catch (err: any) {
    if (err.code === "P2025") return res.status(404).json({ error: "User not found" });
    return res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
