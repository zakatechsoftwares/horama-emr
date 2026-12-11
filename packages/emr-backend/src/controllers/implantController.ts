import { NextFunction, Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// ── Catalog ──────────────────────────────────────────────────────────────────

// GET /api/implants/items
router.get("/items", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { activeOnly } = req.query as Record<string, string>;
    const items = await prisma.implantItem.findMany({
      where: activeOnly === "true" ? { isActive: true } : undefined,
      orderBy: { name: "asc" },
      include: { stock: true },
    });
    return res.json(items);
  } catch (error) {
    next(error);
  }
});

// POST /api/implants/items
router.post("/items", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { sku, name, category, manufacturer, unit, minimumStock, sellingPrice } = req.body;
    if (!name || !unit) return res.status(400).json({ error: "name and unit are required" });

    const item = await prisma.implantItem.create({
      data: {
        sku: sku || null, name, category: category || null, manufacturer: manufacturer || null, unit,
        minimumStock: minimumStock ?? 5, sellingPrice: sellingPrice ?? null,
        stock: { create: { quantity: 0 } },
      },
    });
    return res.status(201).json(item);
  } catch (error) {
    next(error);
  }
});

// PATCH /api/implants/items/:id
router.patch("/items/:id", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, category, manufacturer, unit, minimumStock, sellingPrice, isActive } = req.body;
    const item = await prisma.implantItem.update({
      where: { id: req.params.id as string },
      data: { name, category, manufacturer, unit, minimumStock, sellingPrice, isActive },
    });
    return res.json(item);
  } catch (error) {
    next(error);
  }
});

// ── Stock & receiving ────────────────────────────────────────────────────────

// GET /api/implants/stock
router.get("/stock", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN, UserRole.PROPRIETOR), async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.implantItem.findMany({
      where: { isActive: true },
      include: { stock: true },
      orderBy: { name: "asc" },
    });
    return res.json(items);
  } catch (error) {
    next(error);
  }
});

// POST /api/implants/receipts
router.post("/receipts", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { implantItemId, quantity, batchNumber, expiryDate, unitCost, supplier, notes } = req.body;
    if (!implantItemId || !Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ error: "Select an implant and enter a positive whole-number quantity" });
    }

    const expiry = expiryDate ? new Date(expiryDate) : null;
    if (expiry && !Number.isFinite(expiry.getTime())) {
      return res.status(400).json({ error: "Enter a valid expiry date" });
    }

    const item = await prisma.implantItem.findUnique({ where: { id: implantItemId }, select: { id: true } });
    if (!item) return res.status(404).json({ error: "Implant item not found" });

    const [receipt] = await prisma.$transaction([
      prisma.implantReceipt.create({
        data: {
          implantItemId, quantity, batchNumber: batchNumber || null,
          expiryDate: expiry, unitCost: unitCost ?? null, supplier: supplier || null, notes: notes || null,
          receivedById: req.user!.id,
        },
      }),
      prisma.implantStock.upsert({
        where: { implantItemId },
        update: { quantity: { increment: quantity } },
        create: { implantItemId, quantity },
      }),
    ]);

    return res.status(201).json(receipt);
  } catch (error) {
    next(error);
  }
});

// ── Usage ────────────────────────────────────────────────────────────────────

// POST /api/implants/usage
router.post("/usage", authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { implantItemId, theaterCaseId, patientId, quantity, lotNumber, serialNumber, size, notes } = req.body;
    if (!implantItemId || !theaterCaseId || !patientId) {
      return res.status(400).json({ error: "implantItemId, theaterCaseId, and patientId are required" });
    }

    const qty = quantity ?? 1;
    if (!Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: "Implant quantity must be a positive whole number" });
    }

    const theaterCase = await prisma.theaterCase.findUnique({
      where: { id: theaterCaseId },
      select: { patientId: true },
    });
    if (!theaterCase) return res.status(404).json({ error: "Theatre case not found" });
    if (theaterCase.patientId !== patientId) {
      return res.status(400).json({ error: "Theatre case does not belong to this patient" });
    }

    const usage = await prisma.$transaction(async (tx) => {
      // A conditional decrement keeps simultaneous requests from overselling stock.
      const stock = await tx.implantStock.updateMany({
        where: { implantItemId, quantity: { gte: qty } },
        data: { quantity: { decrement: qty } },
      });
      if (stock.count === 0) return null;

      return tx.implantUsageRecord.create({
        data: {
          implantItemId, theaterCaseId, patientId, quantity: qty,
          lotNumber: lotNumber || null, serialNumber: serialNumber || null, size: size || null, notes: notes || null,
          recordedById: req.user!.id,
        },
      });
    });
    if (!usage) return res.status(409).json({ error: "Insufficient implant stock for this quantity" });

    return res.status(201).json(usage);
  } catch (error) {
    next(error);
  }
});

// GET /api/implants/usage/case/:theaterCaseId
router.get("/usage/case/:theaterCaseId", authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const usage = await prisma.implantUsageRecord.findMany({
      where: { theaterCaseId: req.params.theaterCaseId as string },
      include: { implantItem: true },
      orderBy: { createdAt: "desc" },
    });
    return res.json(usage);
  } catch (error) {
    next(error);
  }
});

// GET /api/implants/usage/patient/:patientId
router.get("/usage/patient/:patientId", authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const usage = await prisma.implantUsageRecord.findMany({
      where: { patientId: req.params.patientId as string },
      include: { implantItem: true, theaterCase: { select: { id: true, procedureName: true, scheduledStart: true } } },
      orderBy: { createdAt: "desc" },
    });
    return res.json(usage);
  } catch (error) {
    next(error);
  }
});

// ── Alerts ───────────────────────────────────────────────────────────────────

// GET /api/implants/alerts
router.get("/alerts", authorize(UserRole.ADMIN, UserRole.PROPRIETOR), async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const alerts = await prisma.implantStockAlert.findMany({
      where: { resolvedAt: null },
      include: { implantItem: true },
      orderBy: { createdAt: "desc" },
    });
    return res.json(alerts);
  } catch (error) {
    next(error);
  }
});

export default router;
