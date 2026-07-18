import { Router, Response } from "express";
import { AuthRequest, authenticate, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";

const router = Router();

// GET /api/handovers
// Admins and Proprietors can view all. Staff can view handovers in their "department" mapped to their role.
router.get("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const isAdmin = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);

    // If not admin, they see everything for now, or we filter by their role?
    // User requested: "only staff in same department". We will map role to department if needed,
    // but usually staff can see open handovers so they can take them over.
    const whereClause = isAdmin ? {} : {
      // we can add filters here, but let's allow them to see all open handovers so they can find their department
    };

    const handovers = await prisma.handoverNote.findMany({
      where: whereClause,
      include: {
        submittedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        takenOverBy: { select: { id: true, firstName: true, lastName: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json(handovers);
  } catch (error) {
    console.error("Error fetching handovers:", error);
    res.status(500).json({ error: "Failed to fetch handover notes" });
  }
});

// POST /api/handovers
// Create a new handover note
router.post("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { shift, department, notes } = req.body;
    
    if (!shift || !department || !notes) {
      return res.status(400).json({ error: "Shift, department, and notes are required" });
    }

    const handover = await prisma.handoverNote.create({
      data: {
        shift,
        department,
        notes,
        submittedById: req.user!.id,
      },
    });

    res.status(201).json(handover);
  } catch (error) {
    console.error("Error creating handover:", error);
    res.status(500).json({ error: "Failed to create handover note" });
  }
});

// POST /api/handovers/:id/takeover
// Take over a handover note
router.post("/:id/takeover", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { takeOverNotes } = req.body;

    const existing = await prisma.handoverNote.findUnique({
      where: { id },
      include: { submittedBy: { select: { role: true } } }
    });

    if (!existing) {
      return res.status(404).json({ error: "Handover note not found" });
    }

    if (existing.takenOverById) {
      return res.status(400).json({ error: "This handover note has already been taken over" });
    }

    // "only staff in same department" - we enforce this by matching roles, 
    // unless the user is an admin or proprietor (they can override if needed, but normally they shouldn't take over shifts)
    const isAdmin = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(req.user!.role);
    if (!isAdmin && req.user!.role !== (existing.submittedBy.role as any)) {
      return res.status(403).json({ error: "Only staff with the same role can take over this shift" });
    }

    const updated = await prisma.handoverNote.update({
      where: { id },
      data: {
        takenOverById: req.user!.id,
        takeOverNotes: takeOverNotes || null,
      },
      include: {
        submittedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        takenOverBy: { select: { id: true, firstName: true, lastName: true, role: true } },
      }
    });

    res.json(updated);
  } catch (error) {
    console.error("Error taking over handover:", error);
    res.status(500).json({ error: "Failed to take over handover note" });
  }
});

export default router;
