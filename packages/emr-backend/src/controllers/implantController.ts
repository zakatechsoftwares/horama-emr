import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// ── Catalog ──────────────────────────────────────────────────────────────────

// GET /api/implants/items
router.get("/items", async (req: AuthRequest, res: Response) => {
  const { activeOnly } = req.query as Record<string, string>;
  const items = await prisma.implantItem.findMany({
    where: activeOnly === "true" ? { isActive: true } : undefined,
    orderBy: { name: "asc" },
    include: { stock: true },
  });
  return res.json(items);
});

// POST /api/implants/items
router.post("/items", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  const { sku, name, category, manufacturer, unit, minimumStock, sellingPrice } = req.body;
  if (!name || !unit) return res.status(400).json({ error: "name and unit are required" });

  const item = await prisma.implantItem.create({
    data: {
      sku: sku || null, name, category: category || null, manufacturer: manufacturer || null, unit,
      minimumStock: minimumStock ?? 5, sellingPrice: sellingPrice ?? null,
    },
  });
  await prisma.implantStock.create({ data: { implantItemId: item.id, quantity: 0 } });
  return res.status(201).json(item);
});

// PATCH /api/implants/items/:id
router.patch("/items/:id", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  const { name, category, manufacturer, unit, minimumStock, sellingPrice, isActive } = req.body;
  const item = await prisma.implantItem.update({
    where: { id: req.params.id as string },
    data: { name, category, manufacturer, unit, minimumStock, sellingPrice, isActive },
  });
  return res.json(item);
});

// ── Stock & receiving ────────────────────────────────────────────────────────

// GET /api/implants/stock
router.get("/stock", async (_req: AuthRequest, res: Response) => {
  const items = await prisma.implantItem.findMany({
    where: { isActive: true },
    include: { stock: true },
    orderBy: { name: "asc" },
  });
  return res.json(items);
});

// POST /api/implants/receipts
router.post("/receipts", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  const { implantItemId, quantity, batchNumber, expiryDate, unitCost, supplier, notes } = req.body;
  if (!implantItemId || !quantity) return res.status(400).json({ error: "implantItemId and quantity are required" });

  const receipt = await prisma.implantReceipt.create({
    data: {
      implantItemId, quantity, batchNumber: batchNumber || null,
      expiryDate: expiryDate ? new Date(expiryDate) : null,
      unitCost: unitCost ?? null, supplier: supplier || null, notes: notes || null,
      receivedById: req.user!.id,
    },
  });

  await prisma.implantStock.upsert({
    where: { implantItemId },
    update: { quantity: { increment: quantity } },
    create: { implantItemId, quantity },
  });

  return res.status(201).json(receipt);
});

// ── Usage ────────────────────────────────────────────────────────────────────

// POST /api/implants/usage
router.post("/usage", authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response) => {
  const { implantItemId, theaterCaseId, patientId, quantity, lotNumber, serialNumber, size, notes } = req.body;
  if (!implantItemId || !theaterCaseId || !patientId) {
    return res.status(400).json({ error: "implantItemId, theaterCaseId, and patientId are required" });
  }

  const qty = quantity ?? 1;
  const usage = await prisma.implantUsageRecord.create({
    data: {
      implantItemId, theaterCaseId, patientId, quantity: qty,
      lotNumber: lotNumber || null, serialNumber: serialNumber || null, size: size || null, notes: notes || null,
      recordedById: req.user!.id,
    },
  });

  await prisma.implantStock.update({
    where: { implantItemId },
    data: { quantity: { decrement: qty } },
  });

  return res.status(201).json(usage);
});

// GET /api/implants/usage/case/:theaterCaseId
router.get("/usage/case/:theaterCaseId", async (req: AuthRequest, res: Response) => {
  const usage = await prisma.implantUsageRecord.findMany({
    where: { theaterCaseId: req.params.theaterCaseId as string },
    include: { implantItem: true },
    orderBy: { createdAt: "desc" },
  });
  return res.json(usage);
});

// GET /api/implants/usage/patient/:patientId
router.get("/usage/patient/:patientId", async (req: AuthRequest, res: Response) => {
  const usage = await prisma.implantUsageRecord.findMany({
    where: { patientId: req.params.patientId as string },
    include: { implantItem: true, theaterCase: { select: { id: true, procedureName: true, scheduledStart: true } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json(usage);
});

// ── Alerts ───────────────────────────────────────────────────────────────────

// GET /api/implants/alerts
router.get("/alerts", async (_req: AuthRequest, res: Response) => {
  const alerts = await prisma.implantStockAlert.findMany({
    where: { resolvedAt: null },
    include: { implantItem: true },
    orderBy: { createdAt: "desc" },
  });
  return res.json(alerts);
});

export default router;
