import { Router, Response } from "express";
import { AuthRequest, authenticate, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";

const router = Router();

// GET /api/handovers
// Admins and Proprietors can view all. Staff can view handovers specific to their cadre.
router.get("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const isAdmin = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);

    let roleFilter: UserRole[] = [user.role];
    if (user.role === UserRole.PHARMACIST || user.role === UserRole.PHARMACY_TECH) {
      roleFilter = [UserRole.PHARMACIST, UserRole.PHARMACY_TECH];
    } else if (user.role === UserRole.LAB_SCIENTIST || user.role === UserRole.LAB_TECHNICIAN) {
      roleFilter = [UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN];
    }

    const whereClause = isAdmin ? {} : {
      submittedBy: {
        role: { in: roleFilter }
      }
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

    if (existing.submittedById === req.user!.id) {
      return res.status(400).json({ error: "You cannot take over a shift handover note created by yourself" });
    }

    const isAdmin = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(req.user!.role);
    let allowedRoles: string[] = [req.user!.role];
    if (req.user!.role === UserRole.PHARMACIST || req.user!.role === UserRole.PHARMACY_TECH) {
      allowedRoles = [UserRole.PHARMACIST, UserRole.PHARMACY_TECH];
    } else if (req.user!.role === UserRole.LAB_SCIENTIST || req.user!.role === UserRole.LAB_TECHNICIAN) {
      allowedRoles = [UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN];
    }

    if (!isAdmin && !allowedRoles.includes(existing.submittedBy.role)) {
      return res.status(403).json({ error: "Only staff in your cadre can take over this shift" });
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
