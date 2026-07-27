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
      const canSeeAudit = isElevated || (user.isHeadOfCadre && isRoleInCadre(user.role, r.user?.role));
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
// Get Handover and Takeover details for past duty shift (Admin, Proprietor, and Head of Cadre ONLY)
router.get("/handover-details", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const { date, department, shift, cadre } = req.query as Record<string, string>;

    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);
    const isHead = user.isHeadOfCadre === true;

    if (!isElevated && !isHead) {
      return res.status(403).json({ error: "Only Admin, Proprietor, and Head of Cadres can view handover details." });
    }

    // Cadre scope restriction: Head of Cadre can only view their own cadre's handovers
    if (isHead && !isElevated && cadre && !isRoleInCadre(user.role, cadre)) {
      return res.status(403).json({ error: "You are only permitted to view handover details for your own cadre." });
    }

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
// Assign or bulk-assign duty shifts (ONLY Head of Cadre for their cadre & department, or Admin/Proprietor)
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

      // Check 24-hour editability rule (only > 24 hours in the future can be created or edited)
      if (!isShiftEditable(date)) {
        continue; // Skip shifts within 24 hours or in past
      }

      // Fetch target user to verify cadre
      const targetUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      });

      if (!targetUser) continue;

      // Head of Cadre restriction: can ONLY edit duty roster for staff in their own cadre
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
// Update single roster entry (Strictly > 24h & Head of Cadre for own cadre / Admin / Proprietor)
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

    // 24-hour editability check
    if (!isShiftEditable(existing.date.toISOString())) {
      return res.status(403).json({ error: "Shifts within 24 hours or in the past cannot be edited." });
    }

    // Cadre scope check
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
// Delete a roster entry (> 24h only & Head of Cadre for own cadre / Admin / Proprietor)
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
