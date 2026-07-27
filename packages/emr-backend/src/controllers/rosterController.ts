import { Router, Response } from "express";
import { AuthRequest, authenticate } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";

const router = Router();
const db = prisma as any;

// Helper to determine shift hours based on cadre (Doctor vs Other Cadres)
function getShiftHours(role: string, shift: string): string {
  const isDoctor = role === UserRole.DOCTOR;
  const s = shift.toUpperCase();

  if (isDoctor) {
    if (s.includes("MORNING")) return "8:00 AM - 4:00 PM";
    if (s.includes("AFTERNOON")) return "4:00 PM - 10:00 PM";
    if (s.includes("NIGHT")) return "10:00 PM - 8:00 AM";
    if (s.includes("CALL")) return "On Call (24h)";
    if (s.includes("OFF")) return "Off Duty";
    return "8:00 AM - 4:00 PM";
  } else {
    if (s.includes("MORNING")) return "8:00 AM - 2:00 PM";
    if (s.includes("AFTERNOON")) return "2:00 PM - 5:00 PM";
    if (s.includes("NIGHT")) return "5:00 PM - 8:00 AM";
    if (s.includes("CALL")) return "On Call";
    if (s.includes("OFF")) return "Off Duty";
    return "8:00 AM - 2:00 PM";
  }
}

// Helper to check if a shift date/time is strictly > 24 hours in the future
function isShiftEditable(dateStr: string): boolean {
  const shiftDate = new Date(dateStr);
  shiftDate.setHours(8, 0, 0, 0);
  const now = new Date();
  const twentyFourHoursFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return shiftDate.getTime() > twentyFourHoursFromNow.getTime();
}

// Helper to check if a cadre matches a head's role
function isRoleInCadre(headRole: string, targetRole: string): boolean {
  if (headRole === targetRole) return true;
  if (headRole === UserRole.PHARMACIST && targetRole === UserRole.PHARMACY_TECH) return true;
  if (headRole === UserRole.LAB_SCIENTIST && targetRole === UserRole.LAB_TECHNICIAN) return true;
  return false;
}

// GET /api/roster
// Fetch roster schedule for a month or date range (Visible to all staff across all departments)
router.get("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const { month, department, role, startDate, endDate } = req.query;

    const where: any = {};

    if (month && typeof month === "string") {
      const [year, m] = month.split("-").map(Number);
      if (year && m) {
        const start = new Date(year, m - 1, 1);
        const end = new Date(year, m, 0, 23, 59, 59);
        where.date = { gte: start, lte: end };
      }
    } else if (startDate && endDate) {
      where.date = {
        gte: new Date(startDate as string),
        lte: new Date(endDate as string),
      };
    }

    if (department && typeof department === "string") {
      where.department = department;
    }

    if (role && typeof role === "string") {
      where.user = { role: role as UserRole };
    }

    const rosters = await db.dutyRoster.findMany({
      where,
      include: {
        user: { select: { id: true, firstName: true, lastName: true, role: true, staffId: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        updatedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
      },
      orderBy: [{ date: "asc" }, { department: "asc" }],
    });

    // Audit Attribution & Handover details Visibility Rule:
    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);

    const sanitized = rosters.map((r: any) => {
      const canSeeAudit = isElevated || (user.isHeadOfCadre && isRoleInCadre(user.role, r.user?.role)) || r.userId === user.id;
      return {
        ...r,
        isEditable: isShiftEditable(r.date),
        createdBy: canSeeAudit ? r.createdBy : null,
        updatedBy: canSeeAudit ? r.updatedBy : null,
      };
    });

    res.json(sanitized);
  } catch (error) {
    console.error("Error fetching duty roster:", error);
    res.status(500).json({ error: "Failed to fetch duty roster" });
  }
});

// GET /api/roster/handover-details
// Get Handover and Takeover details for past duty shift (Admin, Proprietor, Head of Cadre, or Creator/Taker of shift)
router.get("/handover-details", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const { date, department, shift, cadre } = req.query as Record<string, string>;

    if (!date) {
      return res.status(400).json({ error: "Date is required" });
    }

    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const handover = await prisma.handoverNote.findFirst({
      where: {
        createdAt: { gte: startOfDay, lte: endOfDay },
        ...(department ? { department } : {}),
        ...(shift ? { shift: shift.toUpperCase() } : {}),
      },
      include: {
        submittedBy: { select: { id: true, firstName: true, lastName: true, role: true, staffId: true } },
        takenOverBy: { select: { id: true, firstName: true, lastName: true, role: true, staffId: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    if (!handover) {
      return res.json({ handover: null });
    }

    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);
    const isHead = user.isHeadOfCadre === true;
    const isCreatorOrTaker = handover.submittedById === user.id || handover.takenOverById === user.id;

    if (!isElevated && !isCreatorOrTaker) {
      if (isHead) {
        if (cadre && !isRoleInCadre(user.role, cadre)) {
          return res.status(403).json({ error: "You can only view handover details for your own cadre." });
        }
      } else {
        return res.status(403).json({ error: "You are permitted to view handover details that you created or took over." });
      }
    }

    res.json({ handover });
  } catch (error) {
    console.error("Error fetching handover details:", error);
    res.status(500).json({ error: "Failed to fetch handover details" });
  }
});

// GET /api/roster/my-schedule
// Get upcoming 7-day roster for current logged-in user
router.get("/my-schedule", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const end = new Date(today);
    end.setDate(end.getDate() + 7);

    const schedule = await db.dutyRoster.findMany({
      where: {
        userId: req.user!.id,
        date: { gte: today, lte: end },
      },
      orderBy: { date: "asc" },
    });

    res.json(schedule);
  } catch (error) {
    console.error("Error fetching personal schedule:", error);
    res.status(500).json({ error: "Failed to fetch personal schedule" });
  }
});

// POST /api/roster
// Assign or bulk-assign duty shifts
router.post("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const creator = req.user!;
    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(creator.role);
    const isHead = creator.isHeadOfCadre === true;

    if (!isElevated && !isHead) {
      return res.status(403).json({ error: "Only Head of Cadre, Admin, or Proprietor can prepare or edit the duty roster." });
    }

    const body = req.body;
    const assignments = Array.isArray(body) ? body : [body];

    if (assignments.length === 0) {
      return res.status(400).json({ error: "No shift assignments provided" });
    }

    const results = [];

    for (const item of assignments) {
      const { userId, shift, department, date, remarks } = item;

      if (!userId || !shift || !date || !department) {
        continue;
      }

      // Check 24-hour editability rule
      if (!isShiftEditable(date)) {
        continue;
      }

      const targetUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      });

      if (!targetUser) continue;

      if (isHead && !isElevated && !isRoleInCadre(creator.role, targetUser.role)) {
        continue;
      }

      const shiftHours = getShiftHours(targetUser.role, shift);
      const parsedDate = new Date(date);
      parsedDate.setHours(0, 0, 0, 0);

      const rosterEntry = await db.dutyRoster.upsert({
        where: {
          userId_date: {
            userId,
            date: parsedDate,
          },
        },
        update: {
          shift,
          shiftHours,
          department,
          remarks: remarks || null,
          updatedById: creator.id,
        },
        create: {
          userId,
          shift,
          shiftHours,
          department,
          date: parsedDate,
          remarks: remarks || null,
          createdById: creator.id,
        },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, role: true } },
          createdBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        },
      });

      results.push(rosterEntry);
    }

    res.json({ message: "Duty roster updated successfully", count: results.length, data: results });
  } catch (error) {
    console.error("Error assigning duty roster:", error);
    res.status(500).json({ error: "Failed to assign duty roster" });
  }
});

// PUT /api/roster/:id
router.put("/:id", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const creator = req.user!;
    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(creator.role);
    const isHead = creator.isHeadOfCadre === true;

    if (!isElevated && !isHead) {
      return res.status(403).json({ error: "Only Head of Cadre, Admin, or Proprietor can edit the duty roster." });
    }

    const id = req.params.id as string;
    const { shift, department, remarks } = req.body;

    const existing = await db.dutyRoster.findUnique({
      where: { id },
      include: { user: { select: { role: true } } },
    });

    if (!existing) {
      return res.status(404).json({ error: "Duty roster entry not found" });
    }

    if (!isShiftEditable(existing.date.toISOString())) {
      return res.status(403).json({ error: "Shifts within 24 hours or in the past cannot be edited." });
    }

    if (isHead && !isElevated && !isRoleInCadre(creator.role, existing.user.role)) {
      return res.status(403).json({ error: "You can only edit duty rosters for staff in your cadre." });
    }

    const shiftHours = shift ? getShiftHours(existing.user.role, shift) : existing.shiftHours;

    const updated = await db.dutyRoster.update({
      where: { id },
      data: {
        ...(shift && { shift, shiftHours }),
        ...(department && { department }),
        ...(remarks !== undefined && { remarks }),
        updatedById: creator.id,
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, role: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        updatedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
      },
    });

    res.json(updated);
  } catch (error) {
    console.error("Error updating roster entry:", error);
    res.status(500).json({ error: "Failed to update roster entry" });
  }
});

// DELETE /api/roster/:id
router.delete("/:id", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const creator = req.user!;
    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(creator.role);
    const isHead = creator.isHeadOfCadre === true;

    if (!isElevated && !isHead) {
      return res.status(403).json({ error: "Only Head of Cadre, Admin, or Proprietor can delete duty roster entries." });
    }

    const id = req.params.id as string;
    const existing = await db.dutyRoster.findUnique({
      where: { id },
      include: { user: { select: { role: true } } },
    });

    if (existing) {
      if (!isShiftEditable(existing.date.toISOString())) {
        return res.status(403).json({ error: "Shifts within 24 hours or in the past cannot be deleted." });
      }
      if (isHead && !isElevated && !isRoleInCadre(creator.role, existing.user.role)) {
        return res.status(403).json({ error: "You can only delete duty roster entries for staff in your cadre." });
      }
    }

    await db.dutyRoster.delete({ where: { id } });
    res.json({ message: "Roster entry removed successfully" });
  } catch (error) {
    console.error("Error deleting roster entry:", error);
    res.status(500).json({ error: "Failed to delete roster entry" });
  }
});

export default router;
