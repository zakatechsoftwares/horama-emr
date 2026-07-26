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

    // Audit Attribution Visibility Rule:
    // Only Admin, Proprietor, or Head of Cadres can see creator/editor details.
    const isElevated = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);

    const sanitized = rosters.map((r: any) => {
      // Check if user is head of this cadre or admin
      const canSeeAudit = isElevated || r.user?.role === user.role;
      return {
        ...r,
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
    const creatorId = req.user!.id;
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

      // Fetch user to determine role and shift hours
      const targetUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      });

      if (!targetUser) continue;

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
          updatedById: creatorId,
        },
        create: {
          userId,
          shift,
          shiftHours,
          department,
          date: parsedDate,
          remarks: remarks || null,
          createdById: creatorId,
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
// Update single roster entry
router.put("/:id", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { shift, department, remarks } = req.body;

    const existing = await db.dutyRoster.findUnique({
      where: { id },
      include: { user: { select: { role: true } } },
    });

    if (!existing) {
      return res.status(404).json({ error: "Duty roster entry not found" });
    }

    const shiftHours = shift ? getShiftHours(existing.user.role, shift) : existing.shiftHours;

    const updated = await db.dutyRoster.update({
      where: { id },
      data: {
        ...(shift && { shift, shiftHours }),
        ...(department && { department }),
        ...(remarks !== undefined && { remarks }),
        updatedById: req.user!.id,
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
// Delete a roster entry
router.delete("/:id", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    await db.dutyRoster.delete({ where: { id } });
    res.json({ message: "Roster entry removed successfully" });
  } catch (error) {
    console.error("Error deleting roster entry:", error);
    res.status(500).json({ error: "Failed to delete roster entry" });
  }
});

export default router;
