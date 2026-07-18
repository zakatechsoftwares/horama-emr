import { Router, Response } from "express";
import { AuthRequest, authenticate, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import prisma from "../lib/prisma";

const router = Router();

// GET /api/incidents
// Admins and Proprietors see all incidents. Staff see incidents they reported.
router.get("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const isAdmin = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role);

    const whereClause = isAdmin ? {} : { reportedById: user.id };

    const incidents = await prisma.incidentReport.findMany({
      where: whereClause,
      include: {
        reportedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        responses: {
          include: {
            respondedBy: { select: { id: true, firstName: true, lastName: true, role: true } }
          },
          orderBy: { createdAt: "asc" }
        }
      },
      orderBy: { createdAt: "desc" },
    });

    res.json(incidents);
  } catch (error) {
    console.error("Error fetching incidents:", error);
    res.status(500).json({ error: "Failed to fetch incident reports" });
  }
});

// POST /api/incidents
// Report a new incident
router.post("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, department, severity } = req.body;
    
    if (!title || !description || !department || !severity) {
      return res.status(400).json({ error: "Title, description, department, and severity are required" });
    }

    const incident = await prisma.incidentReport.create({
      data: {
        title,
        description,
        department,
        severity,
        reportedById: req.user!.id,
      },
      include: {
        reportedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        responses: true,
      }
    });

    res.status(201).json(incident);
  } catch (error) {
    console.error("Error reporting incident:", error);
    res.status(500).json({ error: "Failed to report incident" });
  }
});

// PATCH /api/incidents/:id/status
// Update incident status (Admin/Proprietor only)
router.patch("/:id/status", authenticate, authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { status } = req.body;

    if (!["OPEN", "INVESTIGATING", "RESOLVED", "CLOSED"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const updated = await prisma.incidentReport.update({
      where: { id },
      data: { status },
      include: {
        reportedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
        responses: {
          include: {
            respondedBy: { select: { id: true, firstName: true, lastName: true, role: true } }
          },
          orderBy: { createdAt: "asc" }
        }
      }
    });

    res.json(updated);
  } catch (error) {
    console.error("Error updating incident status:", error);
    res.status(500).json({ error: "Failed to update incident status" });
  }
});

// POST /api/incidents/:id/responses
// Add a response to an incident thread
router.post("/:id/responses", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { response } = req.body;

    if (!response) {
      return res.status(400).json({ error: "Response text is required" });
    }

    const incident = await prisma.incidentReport.findUnique({ where: { id } });
    if (!incident) {
      return res.status(404).json({ error: "Incident not found" });
    }

    // Only the reporter, admins, and proprietors can respond
    const isAdmin = [UserRole.ADMIN, UserRole.PROPRIETOR].includes(req.user!.role);
    if (!isAdmin && req.user!.id !== incident.reportedById) {
      return res.status(403).json({ error: "You do not have permission to respond to this incident" });
    }

    const newResponse = await prisma.incidentResponse.create({
      data: {
        incidentId: id,
        response,
        respondedById: req.user!.id,
      },
      include: {
        respondedBy: { select: { id: true, firstName: true, lastName: true, role: true } }
      }
    });

    res.status(201).json(newResponse);
  } catch (error) {
    console.error("Error adding incident response:", error);
    res.status(500).json({ error: "Failed to add response" });
  }
});

export default router;
