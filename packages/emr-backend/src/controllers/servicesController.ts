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
  let { name, code, category, price, description, resultTemplate } = req.body;
  if (!name || !category || price === undefined) {
    return res.status(400).json({ error: "name, category, and price are required" });
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(", ")}` });
  }
  category = normalizeCategoryInput(category);
  try {
    const service = await prisma.service.create({
      data: { name, code: code ? code : null, category: category as any, price: parseFloat(price), description, resultTemplate: resultTemplate ? resultTemplate : null },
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
  let { name, code, category, price, description, isActive, resultTemplate } = req.body;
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
        resultTemplate: resultTemplate !== undefined ? (resultTemplate ? resultTemplate : null) : undefined,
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
