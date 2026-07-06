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

const VALID_CATEGORIES = ["CONSULTATION", "PROCEDURE", "LABORATORY", "RADIOLOGY", "NURSING", "WARD", "OTHER"];

// POST /api/services — admin creates
router.post("/", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, code, category, price, description } = req.body;
  if (!name || !category || price === undefined) {
    return res.status(400).json({ error: "name, category, and price are required" });
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(", ")}` });
  }
  try {
    const service = await prisma.service.create({
      data: { name, code, category, price: parseFloat(price), description },
    });
    return res.status(201).json(service);
  } catch (error: any) {
    return res.status(400).json({ error: "Failed to create service" });
  }
});

// PATCH /api/services/:id
router.patch("/:id", authorize(UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, code, category, price, description, isActive } = req.body;
  if (category && !VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(", ")}` });
  }
  try {
    const service = await prisma.service.update({
      where: { id: (req.params.id as string) },
      data: {
        name, code, category,
        price: price !== undefined ? parseFloat(price) : undefined,
        description, isActive,
      },
    });
    return res.json(service);
  } catch (error: any) {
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
