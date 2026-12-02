import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import { getLatestClinicalNotes } from "../lib/latestDiagnoses";

const router = Router();
router.use(authenticate);

// Bed.status is a denormalized flag that has drifted from reality before: a bed
// left OCCUPIED with no ACTIVE admission on it is invisible to the nurse's
// "Select Available Bed" picker (it filters on status), yet the admin ward
// screen shows it as free because no patient is attached — a ghost-occupied
// bed nobody can assign. The ACTIVE admission is the source of truth, so
// realign the flag from it before every bed listing. MAINTENANCE is a manual
// admin setting and is left alone.
async function reconcileBedStatuses(wardId?: string) {
  const scope = wardId ? { wardId } : {};
  await prisma.bed.updateMany({
    where: { ...scope, status: "OCCUPIED", admissions: { none: { status: "ACTIVE" } } },
    data: { status: "AVAILABLE" },
  });
  await prisma.bed.updateMany({
    where: { ...scope, status: "AVAILABLE", admissions: { some: { status: "ACTIVE" } } },
    data: { status: "OCCUPIED" },
  });
}

// GET /api/wards
router.get("/", async (_req, res: Response) => {
  await reconcileBedStatuses();
  const wards = await prisma.ward.findMany({
    include: {
      beds: {
        include: {
          admissions: {
            where: { status: "ACTIVE" },
            include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } },
          },
        },
        orderBy: { bedNo: "asc" },
      },
      service: { select: { id: true, name: true, category: true, price: true } },
    },
    orderBy: { name: "asc" },
  });

  // Each occupied bed carries the doctor's latest differential diagnosis list
  // and management plan for the nurse ward board (see lib/latestDiagnoses.ts).
  const active = wards.flatMap((w) => w.beds.flatMap((b) => b.admissions));
  const latest = await getLatestClinicalNotes(active);
  return res.json(
    wards.map((w) => ({
      ...w,
      beds: w.beds.map((b) => ({
        ...b,
        admissions: b.admissions.map((a) => ({
          ...a,
          latestDiagnosis: latest.get(a.id)?.diagnosis ?? null,
          latestPlan: latest.get(a.id)?.plan ?? null,
        })),
      })),
    }))
  );
});

// GET /api/wards/:id/beds
router.get("/:id/beds", async (req, res: Response) => {
  await reconcileBedStatuses(req.params.id as string);
  const beds = await prisma.bed.findMany({
    where: { wardId: (req.params.id as string) },
    include: {
      admissions: {
        where: { status: "ACTIVE" },
        include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true } } },
      },
    },
    orderBy: { bedNo: "asc" },
  });
  return res.json(beds);
});

// POST /api/wards — admin creates ward
router.post("/", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, description, beds, serviceId } = req.body;

  // A ward with no billing service silently never charges an admission fee for
  // anyone admitted to it (see invoiceService.ts's Admission block) — this has
  // happened before and went unnoticed for weeks. Require it here, not just in
  // the admin UI, so a ward can never again be created without one.
  if (!serviceId) {
    return res.status(400).json({ error: "A billing service (WARD or AMENITY_WARD) is required to create a ward." });
  }
  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!service || !["WARD", "AMENITY_WARD"].includes(service.category)) {
    return res.status(400).json({ error: "serviceId must reference an active WARD or AMENITY_WARD service." });
  }

  const ward = await prisma.ward.create({ data: { name, description, serviceId } });

  if (beds?.length) {
    await prisma.bed.createMany({
      data: (beds as string[]).map((bedNo) => ({ wardId: ward.id, bedNo })),
    });
  }

  return res.status(201).json(ward);
});

// PATCH /api/wards/:id — admin edits ward
router.patch("/:id", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, description, serviceId } = req.body;
  try {
    const updated = await prisma.ward.update({
      where: { id: req.params.id as string },
      data: { name, description, serviceId }
    });
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to update ward" });
  }
});

// DELETE /api/wards/:id — admin deletes ward
router.delete("/:id", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const id = req.params.id as string;
  try {
    // Block deletion if any admission still references this ward and hasn't
    // reached a terminal state — not just ACTIVE. A PENDING_PAYMENT or
    // PENDING_BED_ASSIGNMENT admission targeting this ward would otherwise get
    // silently orphaned (wardId nulled below) and get stuck showing "Unknown"
    // ward with no way to pick a new one.
    const liveAdmission = await prisma.admission.findFirst({
      where: { wardId: id, status: { not: "DISCHARGED" } }
    });
    if (liveAdmission) {
      return res.status(400).json({ error: "Cannot delete ward with admissions still in progress (active, awaiting payment, or awaiting bed assignment)" });
    }

    // Set referencing admissions' wardId & bedId to null so we don't break history records
    await prisma.admission.updateMany({
      where: { wardId: id },
      data: { wardId: null, bedId: null }
    });

    // Delete beds
    await prisma.bed.deleteMany({
      where: { wardId: id }
    });

    // Delete ward
    await prisma.ward.delete({
      where: { id }
    });

    return res.json({ message: "Ward deleted successfully" });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to delete ward" });
  }
});

// POST /api/wards/:wardId/beds — admin adds a bed to a ward
router.post("/:wardId/beds", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { bedNo } = req.body;
  const wardId = req.params.wardId as string;
  try {
    const bed = await prisma.bed.create({
      data: { wardId, bedNo }
    });
    return res.status(201).json(bed);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to add bed" });
  }
});

// PATCH /api/wards/:wardId/beds/:bedId — admin edits a bed
router.patch("/:wardId/beds/:bedId", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { bedNo, status } = req.body;
  const bedId = req.params.bedId as string;
  try {
    const updated = await prisma.bed.update({
      where: { id: bedId },
      data: { bedNo, status }
    });
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to update bed" });
  }
});

// DELETE /api/wards/:wardId/beds/:bedId — admin deletes a bed
router.delete("/:wardId/beds/:bedId", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const bedId = req.params.bedId as string;
  try {
    const activeAdmission = await prisma.admission.findFirst({
      where: { bedId, status: "ACTIVE" }
    });
    if (activeAdmission) {
      return res.status(400).json({ error: "Cannot delete bed with active admission" });
    }

    // Set referencing admissions' bedId to null before deleting the bed
    await prisma.admission.updateMany({
      where: { bedId },
      data: { bedId: null }
    });

    await prisma.bed.delete({
      where: { id: bedId }
    });

    return res.json({ message: "Bed deleted successfully" });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to delete bed" });
  }
});



export default router;
