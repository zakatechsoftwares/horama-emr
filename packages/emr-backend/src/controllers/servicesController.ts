import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/services
router.get("/", async (req: AuthRequest, res: Response) => {
  const includeInactive = req.query.all === "true";
  const services = await prisma.service.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  return res.json(services);
});

const VALID_CATEGORIES = [
  "CONSULTATION",
  "PROCEDURE",
  "SURGICAL_PROCEDURE",
  "SURGICAL PROCEDURE",
  "LABOUR",
  "ULTRASOUND",
  "AMENITY_WARD",
  "AMENITY WARD",
  "ANC",
  "INVESTIGATION",
  "LABORATORY",
  "RADIOLOGY",
  "NURSING",
  "WARD",
  "BLOOD_BANK",
  "BLOOD BANK",
  "REGISTRATION",
  "OTHER"
];

function normalizeCategoryInput(cat: string): string {
  const norm = cat.trim().toUpperCase();
  if (norm === "SURGICAL PROCEDURE" || norm === "SURGICAL_PROCEDURE") return "SURGICAL_PROCEDURE";
  if (norm === "AMENITY WARD" || norm === "AMENITY_WARD") return "AMENITY_WARD";
  if (norm === "BLOOD BANK" || norm === "BLOOD_BANK") return "BLOOD_BANK";
  return norm;
}

// POST /api/services — admin creates
router.post("/", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  let { name, code, category, price, description } = req.body;
  if (!name || !category || price === undefined) {
    return res.status(400).json({ error: "name, category, and price are required" });
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(", ")}` });
  }
  category = normalizeCategoryInput(category);
  try {
    const service = await prisma.service.create({
      data: { name, code: code ? code : null, category: category as any, price: parseFloat(price), description },
    });
    return res.status(201).json(service);
  } catch (error: any) {
    if (error.code === "P2002") {
      const field = Array.isArray(error.meta?.target) ? error.meta.target.join(", ") : "name/code";
      return res.status(409).json({ error: `A service with that ${field} already exists` });
    }
    return res.status(400).json({ error: "Failed to create service" });
  }
});

// PATCH /api/services/:id
router.patch("/:id", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  let { name, code, category, price, description, isActive } = req.body;
  if (category && !VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(", ")}` });
  }
  if (category) {
    category = normalizeCategoryInput(category);
  }
  try {
    const service = await prisma.service.update({
      where: { id: (req.params.id as string) },
      data: {
        name, code: code !== undefined ? (code ? code : null) : undefined, category,
        price: price !== undefined ? parseFloat(price) : undefined,
        description, isActive,
      },
    });
    return res.json(service);
  } catch (error: any) {
    if (error.code === "P2002") {
      const field = Array.isArray(error.meta?.target) ? error.meta.target.join(", ") : "name/code";
      return res.status(409).json({ error: `A service with that ${field} already exists` });
    }
    return res.status(400).json({ error: "Failed to update service" });
  }
});

// PATCH /api/services/:id/result-format — lab staff choose how this test's result is entered
// (deliberately separate from the admin create/update endpoint above: this is a lab
// methodology decision, not a billing/catalog one, so LAB_TECHNICIAN/LAB_SCIENTIST can set
// it directly without needing admin to pre-configure it when the service is created).
// Adding a new format here means a new resultData shape for the lab result-entry
// page (laboratory/result/[invId]/page.tsx) to construct — both Past Medical Records
// (components/PatientHistoryModal.tsx, the "Structured resultData" block under
// Investigations & Diagnostic Results) and the doctor's Lab Results page
// (doctor/results/page.tsx) have a dedicated rendering branch per format and do NOT
// fall back to a readable generic renderer for these, so both must also gain a
// matching block or the new format's results will show nothing (or raw JSON) there.
const VALID_RESULT_TEMPLATES = [null, "MCS", "BLOOD_GROUPING"];
router.patch(
  "/:id/result-format",
  authorize(UserRole.LAB_TECHNICIAN, UserRole.LAB_SCIENTIST, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { resultTemplate } = req.body;
    const normalized = resultTemplate ? resultTemplate : null;
    if (!VALID_RESULT_TEMPLATES.includes(normalized)) {
      return res.status(400).json({ error: `Invalid result format. Must be one of: Standard, MCS, Blood Grouping` });
    }
    const existing = await prisma.service.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ error: "Service not found" });
    // Lab-type tests aren't consistently categorized LABORATORY in this catalog — many
    // (e.g. "Blood Culture") predate that category and are still tagged the older,
    // catch-all INVESTIGATION. Accept either rather than silently excluding real tests.
    if (!["LABORATORY", "INVESTIGATION"].includes(existing.category)) {
      return res.status(400).json({ error: "Result format can only be set for LABORATORY or INVESTIGATION category tests" });
    }
    const service = await prisma.service.update({
      where: { id: req.params.id as string },
      data: { resultTemplate: normalized },
    });
    return res.json(service);
  }
);

// PATCH /api/services/:id/lab-discipline — classify which lab bench/department performs
// this test. Unlike result-format above, this is restricted to the HEAD of the laboratory
// scientist cadre (plus ADMIN as the usual override) — a department-policy decision, not
// something every technician/scientist should be able to change per shift.
const VALID_LAB_DISCIPLINES = [null, "HAEMATOLOGY", "IMMUNOLOGY", "CHEMICAL_PATHOLOGY", "MICROBIOLOGY", "HISTOPATHOLOGY"];
router.patch(
  "/:id/lab-discipline",
  authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    if (req.user!.role === UserRole.LAB_SCIENTIST && !req.user!.isHeadOfCadre) {
      return res.status(403).json({ error: "Only the head of the laboratory scientist cadre can set a test's lab discipline" });
    }
    const { labDiscipline } = req.body;
    const normalized = labDiscipline ? labDiscipline : null;
    if (!VALID_LAB_DISCIPLINES.includes(normalized)) {
      return res.status(400).json({ error: "Invalid lab discipline" });
    }
    const existing = await prisma.service.findUnique({ where: { id: req.params.id as string } });
    if (!existing) return res.status(404).json({ error: "Service not found" });
    if (!["LABORATORY", "INVESTIGATION"].includes(existing.category)) {
      return res.status(400).json({ error: "Lab discipline can only be set for LABORATORY or INVESTIGATION category tests" });
    }
    const service = await prisma.service.update({
      where: { id: req.params.id as string },
      data: { labDiscipline: normalized as any },
    });
    return res.json(service);
  }
);

// DELETE /api/services/:id
router.delete("/:id", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.service.delete({ where: { id: (req.params.id as string) } });
    return res.json({ ok: true });
  } catch (error: any) {
    if (error.code === "P2003") {
      return res.status(400).json({ error: "Cannot delete this service because it is already used in invoices or encounters. Please deactivate it instead." });
    }
    return res.status(500).json({ error: "Failed to delete service" });
  }
});

export default router;
