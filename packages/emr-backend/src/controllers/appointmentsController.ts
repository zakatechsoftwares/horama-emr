import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/appointments
// Optional Query Params: start, end, doctorId
router.get("/", async (req: AuthRequest, res: Response) => {
  const { start, end, doctorId } = req.query;

  try {
    const where: any = {};
    if (doctorId) where.doctorId = String(doctorId);
    if (start && end) {
      where.date = {
        gte: new Date(String(start)),
        lte: new Date(String(end)),
      };
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: {
        patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } },
        doctor: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { date: "asc" }
    });

    res.json({ data: appointments });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to fetch appointments" });
  }
});

// POST /api/appointments
// Body: { patientId, doctorId, date, reason, notes }
router.post("/", authorize(UserRole.ADMIN, UserRole.DOCTOR), async (req: AuthRequest, res: Response) => {
  try {
    const { patientId, doctorId, date, reason, notes } = req.body;

    const appt = await prisma.appointment.create({
      data: {
        patientId,
        doctorId,
        date: new Date(date),
        reason,
        notes,
        status: "CONFIRMED"
      },
      include: {
        patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } },
        doctor: { select: { id: true, firstName: true, lastName: true } },
      }
    });
    
    res.json({ success: true, appointment: appt });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to create appointment" });
  }
});

// PATCH /api/appointments/:id
// Body: { status, date }
router.patch("/:id", authorize(UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST), async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status, date } = req.body;

    const data: any = {};
    if (status) data.status = status;
    if (date) data.date = new Date(date);

    const appt = await prisma.appointment.update({
      where: { id },
      data,
      include: {
        patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } },
        doctor: { select: { id: true, firstName: true, lastName: true } },
      }
    });

    res.json({ success: true, appointment: appt });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to update appointment" });
  }
});

export default router;
