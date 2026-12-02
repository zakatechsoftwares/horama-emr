import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, NURSE_PRESCRIBABLE_DRUG_CATEGORIES, getPacksNeeded } from "@emr/shared";
import { NEAR_EXPIRY_DAYS } from "../services/stockAlertService";
import { advanceVisitAfterClinicalWork } from "../services/visitProgressService";
import { statusAfterCharge } from "../lib/invoiceStatus";

// Optional positive number from a form field ("" / null / invalid → null).
const optFloat = (v: unknown): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = parseFloat(String(v));
  return isNaN(n) || n <= 0 ? null : n;
};

const router = Router();
router.use(authenticate);

// ── Drug Master ──────────────────────────────────────────────────────────────

// GET /api/pharmacy/drugs
router.get("/drugs", async (req: AuthRequest, res: Response) => {
  try {
    const { category } = req.query as Record<string, string>;
    const categories = category ? category.split(",").map((c) => c.trim()).filter(Boolean) : undefined;

    // NURSE role is restricted to IV fluids & consumables/supplies regardless of query params.
    const allowedCategories = req.user?.role === UserRole.NURSE
      ? NURSE_PRESCRIBABLE_DRUG_CATEGORIES
      : categories;

    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [drugs, nearExpiryReceipts, nearExpiryAlerts] = await Promise.all([
      prisma.drugItem.findMany({
        where: {
          isActive: true,
          OR: [
            { shopStock: { quantity: { gt: 0 } } },
            { storeStock: { quantity: { gt: 0 } } },
          ],
          ...(allowedCategories ? { category: { in: allowedCategories } } : {}),
        },
        include: { shopStock: true, storeStock: true },
        orderBy: { genericName: "asc" },
      }),
      prisma.stockReceipt.findMany({
        where: {
          expiryDate: { not: null, lte: thirtyDaysFromNow },
        },
        select: { drugItemId: true },
      }).catch(() => []),
      prisma.stockAlert.findMany({
        where: {
          alertType: { in: ["NEAR_EXPIRY", "EXPIRED"] as any },
          resolvedAt: null,
        },
        select: { drugItemId: true },
      }).catch(() => []),
    ]);

    // Clean up / auto-deactivate any drug items that have zero total stock in background
    prisma.drugItem.updateMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ shopStock: null }, { shopStock: { quantity: { lte: 0 } } }] },
          { OR: [{ storeStock: null }, { storeStock: { quantity: { lte: 0 } } }] },
        ]
      },
      data: { isActive: false }
    }).catch(err => console.error("Error auto-deactivating zero-stock drugs:", err));

    const nearExpirySet = new Set([
      ...(nearExpiryReceipts || []).map((r) => r.drugItemId),
      ...(nearExpiryAlerts || []).map((a) => a.drugItemId),
    ]);

    const availableDrugs = drugs.filter((d) => {
      const totalStock = (d.shopStock?.quantity || 0) + (d.storeStock?.quantity || 0);
      return d.isActive && totalStock > 0;
    });

    const result = availableDrugs.map((d) => ({
      ...d,
      isNearExpiry: nearExpirySet.has(d.id),
    }));

    return res.json(result);
  } catch (err: any) {
    console.error("Error in GET /api/pharmacy/drugs:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/pharmacy/drugs/all (including inactive)
router.get("/drugs/all", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN), async (_req, res: Response) => {
  const drugs = await prisma.drugItem.findMany({
    include: { shopStock: true, storeStock: true },
    orderBy: { genericName: "asc" },
  });
  return res.json(drugs);
});

// POST /api/pharmacy/drugs
router.post("/drugs", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { sku, genericName, brandName, manufacturer, form, strength, unit, baseUnit, conversionFactor, minimumStock, sellingPrice, category, requiresLoadingDose } = req.body;
    // baseUnit is the required "Dispensing Unit" the frontend collects (the bulk/
    // selling container, e.g. "pack"); unit is the optional atomic/patient-facing
    // unit (e.g. "tablet") alongside conversionFactor — the DB column names are
    // unswapped, only their roles are.
    if (!genericName || !form || !baseUnit) {
      return res.status(400).json({ error: "genericName, form, and Dispensing Unit are required" });
    }

    const existingDrug = await prisma.drugItem.findFirst({
      where: {
        genericName: { equals: genericName, mode: "insensitive" },
        brandName: brandName ? { equals: brandName, mode: "insensitive" } : null,
        form: (form as string).toUpperCase() as any,
        strength: strength || null,
      }
    });

    if (existingDrug) {
      return res.status(400).json({ error: "A drug with this exact Generic Name, Brand Name, Form, and Strength already exists in the formulary." });
    }

    const drug = await prisma.drugItem.create({
      data: {
        sku: sku || null,
        genericName,
        brandName: brandName || null,
        manufacturer: manufacturer || null,
        form: (form as string).toUpperCase() as any,
        strength: strength || null,
        unit: unit || baseUnit,
        baseUnit,
        conversionFactor: conversionFactor !== undefined && conversionFactor !== null && conversionFactor !== "" ? parseFloat(conversionFactor) : null,
        minimumStock: minimumStock !== undefined && minimumStock !== null && minimumStock !== "" ? parseInt(minimumStock, 10) : 10,
        sellingPrice: sellingPrice !== undefined && sellingPrice !== null && sellingPrice !== "" ? parseFloat(sellingPrice) : null,
        category: category || null,
        requiresLoadingDose: !!requiresLoadingDose,
        paedDoseMgPerKg: optFloat(req.body.paedDoseMgPerKg),
        paedMaxDoseMg: optFloat(req.body.paedMaxDoseMg),
        isActive: false, // New drugs remain inactive until stock is received via receipt/inventory
      },
    });
    await prisma.storeStock.create({ data: { drugItemId: drug.id, quantity: 0 } });
    await prisma.shopStock.create({ data: { drugItemId: drug.id, quantity: 0 } });

    return res.status(201).json(drug);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({ error: "A drug with that SKU already exists." });
    }
    console.error("Error in POST /api/pharmacy/drugs:", err);
    return res.status(500).json({ error: "Failed to add drug" });
  }
});

// PATCH /api/pharmacy/drugs/:id
router.patch("/drugs/:id", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { sku, genericName, brandName, manufacturer, form, strength, unit, baseUnit, conversionFactor, minimumStock, sellingPrice, category, isActive, requiresLoadingDose } = req.body;

    const currentDrug = await prisma.drugItem.findUnique({ where: { id: req.params.id as string } });
    if (!currentDrug) return res.status(404).json({ error: "Drug not found" });

    if (genericName !== undefined || brandName !== undefined || form !== undefined || strength !== undefined) {
      const finalGenericName = genericName !== undefined ? genericName : currentDrug.genericName;
      const finalBrandName = brandName !== undefined ? (brandName || null) : currentDrug.brandName;
      const finalForm = form !== undefined ? (form as string).toUpperCase() as any : currentDrug.form;
      const finalStrength = strength !== undefined ? (strength || null) : currentDrug.strength;

      const existingDrug = await prisma.drugItem.findFirst({
        where: {
          id: { not: req.params.id as string },
          genericName: { equals: finalGenericName, mode: "insensitive" },
          brandName: finalBrandName ? { equals: finalBrandName, mode: "insensitive" } : null,
          form: finalForm,
          strength: finalStrength,
        }
      });

      if (existingDrug) {
        return res.status(400).json({ error: "Another drug with this exact Generic Name, Brand Name, Form, and Strength already exists." });
      }
    }

    const drug = await prisma.drugItem.update({
      where: { id: req.params.id as string },
      data: {
        ...(sku !== undefined && { sku: sku || null }),
        ...(genericName !== undefined && { genericName }),
        ...(brandName !== undefined && { brandName }),
        ...(manufacturer !== undefined && { manufacturer: manufacturer || null }),
        ...(form !== undefined && { form: (form as string).toUpperCase() as any }),
        ...(strength !== undefined && { strength }),
        ...(unit !== undefined && { unit }),
        ...(baseUnit !== undefined && { baseUnit }),
        ...(conversionFactor !== undefined && { conversionFactor: conversionFactor !== null && conversionFactor !== "" ? parseFloat(conversionFactor) : null }),
        ...(minimumStock !== undefined && { minimumStock: minimumStock !== null && minimumStock !== "" ? parseInt(minimumStock, 10) : 10 }),
        ...(sellingPrice !== undefined && { sellingPrice: sellingPrice !== null && sellingPrice !== "" ? parseFloat(sellingPrice) : null }),
        ...(category !== undefined && { category }),
        ...(isActive !== undefined && { isActive }),
        ...(requiresLoadingDose !== undefined && { requiresLoadingDose }),
        ...(req.body.paedDoseMgPerKg !== undefined && { paedDoseMgPerKg: optFloat(req.body.paedDoseMgPerKg) }),
        ...(req.body.paedMaxDoseMg !== undefined && { paedMaxDoseMg: optFloat(req.body.paedMaxDoseMg) }),
      },
      include: { shopStock: true, storeStock: true },
    });
    return res.json(drug);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(409).json({ error: "A drug with that SKU already exists." });
    }
    console.error("Error in PATCH /api/pharmacy/drugs/:id:", err);
    return res.status(500).json({ error: "Failed to update drug" });
  }
});

// DELETE /api/pharmacy/drugs/:id
router.delete("/drugs/:id", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  const drug = await prisma.drugItem.findUnique({
    where: { id: id as string },
    include: { shopStock: true, storeStock: true }
  });

  if (!drug) {
    return res.status(404).json({ error: "Drug item not found" });
  }

  try {
    await prisma.shopStock.deleteMany({ where: { drugItemId: id as string } });
    await prisma.storeStock.deleteMany({ where: { drugItemId: id as string } });
    await prisma.drugItem.delete({ where: { id: id as string } });
    return res.json({ message: "Drug deleted successfully from formulary", id });
  } catch (error: any) {
    await prisma.drugItem.update({
      where: { id: id as string },
      data: { isActive: false }
    });
    return res.json({ message: "Drug has historical transactions. It has been deactivated and archived.", id, softDeleted: true });
  }
});

// ── Stock Receipts ────────────────────────────────────────────────────────────

// GET /api/pharmacy/receipts
router.get("/receipts", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { drugItemId } = req.query as Record<string, string>;
  const receipts = await prisma.stockReceipt.findMany({
    where: { drugItemId: drugItemId || undefined },
    include: { drugItem: { select: { genericName: true, strength: true, form: true } } },
    orderBy: { receivedAt: "desc" },
    take: 100,
  });
  return res.json(receipts);
});

// POST /api/pharmacy/disposals — record and apply a write-off of an expired/damaged
// store batch. Deliberately independent of PUT /store-records (the batch editor below,
// which is temporary and slated for removal) so this audit trail survives on its own.
router.post("/disposals", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { stockReceiptId, quantity, reason } = req.body;
  const qty = parseInt(quantity, 10);
  if (!stockReceiptId || !qty || qty <= 0 || !reason?.trim()) {
    return res.status(400).json({ error: "stockReceiptId, a positive quantity, and a reason are required" });
  }

  const receipt = await prisma.stockReceipt.findUnique({ where: { id: stockReceiptId } });
  if (!receipt) return res.status(404).json({ error: "Batch not found" });
  if (qty > receipt.quantity) {
    return res.status(400).json({ error: `Cannot dispose ${qty} units — batch only has ${receipt.quantity} remaining` });
  }

  const drugItemId = receipt.drugItemId;

  const [, , disposal] = await prisma.$transaction([
    qty === receipt.quantity
      ? prisma.stockReceipt.delete({ where: { id: stockReceiptId } })
      : prisma.stockReceipt.update({ where: { id: stockReceiptId }, data: { quantity: { decrement: qty } } }),
    prisma.storeStock.update({ where: { drugItemId }, data: { quantity: { decrement: qty } } }),
    prisma.stockDisposal.create({
      data: {
        drugItemId,
        stockReceiptId,
        batchNumber: receipt.batchNumber,
        expiryDate: receipt.expiryDate,
        quantity: qty,
        reason: reason.trim(),
        disposedById: req.user!.id,
      },
      include: {
        drugItem: { select: { genericName: true, strength: true, form: true } },
        disposedBy: { select: { firstName: true, lastName: true } },
      },
    }),
  ]);

  // Resolve any now-stale expiry alert immediately rather than waiting for tomorrow's cron.
  const remainingBatches = await prisma.stockReceipt.findMany({
    where: { drugItemId, expiryDate: { not: null }, quantity: { gt: 0 } },
  });
  const now = new Date();
  const nearExpiryThreshold = new Date(now);
  nearExpiryThreshold.setDate(nearExpiryThreshold.getDate() + NEAR_EXPIRY_DAYS);
  const stillExpired = remainingBatches.some((b) => b.expiryDate! < now);
  const stillNearExpiry = remainingBatches.some((b) => b.expiryDate! >= now && b.expiryDate! <= nearExpiryThreshold);

  if (!stillExpired) {
    await prisma.stockAlert.updateMany({ where: { drugItemId, alertType: "EXPIRED", resolvedAt: null }, data: { resolvedAt: now } });
  }
  if (!stillNearExpiry) {
    await prisma.stockAlert.updateMany({ where: { drugItemId, alertType: "NEAR_EXPIRY", resolvedAt: null }, data: { resolvedAt: now } });
  }

  return res.status(201).json(disposal);
});

// GET /api/pharmacy/disposals — disposal history (audit trail), optionally filtered by drug
router.get("/disposals", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { drugItemId } = req.query as Record<string, string>;
  const disposals = await prisma.stockDisposal.findMany({
    where: { drugItemId: drugItemId || undefined },
    include: {
      drugItem: { select: { genericName: true, strength: true, form: true } },
      disposedBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: { disposedAt: "desc" },
    take: 200,
  });
  return res.json(disposals);
});

// PUT /api/pharmacy/store-records — edit store records & batches for a drug directly
router.put("/store-records", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { drugItemId, batches } = req.body;
  if (!drugItemId || !Array.isArray(batches)) {
    return res.status(400).json({ error: "drugItemId and batches array are required" });
  }

  const drugItem = await prisma.drugItem.findUnique({ where: { id: drugItemId } });
  if (!drugItem) {
    return res.status(404).json({ error: "Drug item not found" });
  }

  const existingReceipts = await prisma.stockReceipt.findMany({ where: { drugItemId } });
  const existingMap = new Map(existingReceipts.map((r) => [r.id, r]));

  const updatedIds = new Set<string>();
  const txOps: any[] = [];
  let newTotalQty = 0;

  for (const b of batches) {
    const qty = parseInt(b.quantity, 10) || 0;
    if (qty <= 0) continue;
    newTotalQty += qty;

    const cost = b.unitCost !== undefined && b.unitCost !== null && b.unitCost !== "" ? parseFloat(b.unitCost) : null;
    const expDate = b.expiryDate ? new Date(b.expiryDate) : null;
    const supplierName = b.supplier?.trim() || null;
    const batchNum = b.batchNumber?.trim() || null;

    if (b.id && existingMap.has(b.id)) {
      updatedIds.add(b.id);
      txOps.push(
        prisma.stockReceipt.update({
          where: { id: b.id },
          data: {
            batchNumber: batchNum,
            expiryDate: expDate,
            quantity: qty,
            unitCost: cost,
            supplier: supplierName,
          },
        })
      );
    } else {
      txOps.push(
        prisma.stockReceipt.create({
          data: {
            drugItemId,
            batchNumber: batchNum,
            expiryDate: expDate,
            quantity: qty,
            unitCost: cost,
            supplier: supplierName,
            receivedById: req.user!.id,
          },
        })
      );
    }
  }

  for (const r of existingReceipts) {
    if (!updatedIds.has(r.id)) {
      txOps.push(prisma.stockReceipt.delete({ where: { id: r.id } }));
    }
  }

  txOps.push(
    prisma.storeStock.upsert({
      where: { drugItemId },
      update: { quantity: newTotalQty },
      create: { drugItemId, quantity: newTotalQty },
    })
  );

  await prisma.$transaction(txOps);

  const updatedDrug = await prisma.drugItem.findUnique({
    where: { id: drugItemId },
    include: { storeStock: true, shopStock: true },
  });

  return res.json({ message: "Store record updated successfully", drug: updatedDrug });
});

// PUT /api/pharmacy/receipts/:id — edit a received stock record
router.put("/receipts/:id", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { batchNumber, expiryDate, quantity, unitCost, supplier, notes } = req.body;

  const existingReceipt = await prisma.stockReceipt.findUnique({
    where: { id: id as string },
  });

  if (!existingReceipt) {
    return res.status(404).json({ error: "Stock receipt entry not found" });
  }

  const oldQty = existingReceipt.quantity;
  const newQty = quantity !== undefined ? parseInt(quantity, 10) : oldQty;
  if (isNaN(newQty) || newQty <= 0) {
    return res.status(400).json({ error: "Quantity must be a positive number greater than 0" });
  }

  const qtyDiff = newQty - oldQty;
  const cost = unitCost !== undefined ? parseFloat(unitCost) : Number(existingReceipt.unitCost);

  await prisma.$transaction([
    prisma.stockReceipt.update({
      where: { id: id as string },
      data: {
        batchNumber: batchNumber !== undefined ? (batchNumber?.trim() || null) : existingReceipt.batchNumber,
        expiryDate: expiryDate !== undefined ? (expiryDate ? new Date(expiryDate) : null) : existingReceipt.expiryDate,
        quantity: newQty,
        unitCost: isNaN(cost) ? existingReceipt.unitCost : cost,
        supplier: supplier !== undefined ? (supplier?.trim() || null) : existingReceipt.supplier,
        notes: notes !== undefined ? (notes?.trim() || null) : existingReceipt.notes,
      },
    }),
    ...(qtyDiff !== 0
      ? [
          prisma.storeStock.upsert({
            where: { drugItemId: existingReceipt.drugItemId },
            update: { quantity: { increment: qtyDiff } },
            create: { drugItemId: existingReceipt.drugItemId, quantity: Math.max(0, qtyDiff) },
          }),
        ]
      : []),
  ]);

  const updatedReceipt = await prisma.stockReceipt.findUnique({
    where: { id: id as string },
    include: { drugItem: { select: { genericName: true, strength: true, form: true } } },
  });

  return res.json({ message: "Stock receipt record updated successfully", receipt: updatedReceipt });
});

// DELETE /api/pharmacy/receipts/:id — remove a stock receipt entry
router.delete("/receipts/:id", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  const existingReceipt = await prisma.stockReceipt.findUnique({
    where: { id: id as string },
  });

  if (!existingReceipt) {
    return res.status(404).json({ error: "Stock receipt entry not found" });
  }

  await prisma.$transaction([
    prisma.stockReceipt.delete({
      where: { id: id as string },
    }),
    prisma.storeStock.updateMany({
      where: { drugItemId: existingReceipt.drugItemId },
      data: { quantity: { decrement: existingReceipt.quantity } },
    }),
  ]);

  return res.json({ message: "Stock receipt entry deleted successfully", id });
});

// POST /api/pharmacy/receive — goods received into store (supports multi-batch restock)
router.post("/receive", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { drugItemId, quantity, batchNumber, expiryDate, unitCost, supplier, notes, supplierBankCode, supplierAccountNumber, batches } = req.body;
  if (!drugItemId) {
    return res.status(400).json({ error: "drugItemId is required" });
  }

  const cost = parseFloat(unitCost);
  if (isNaN(cost) || cost <= 0) {
    return res.status(400).json({ error: "A valid unit cost greater than 0 is required for restocking." });
  }

  const drugItem = await prisma.drugItem.findUnique({ where: { id: drugItemId } });
  if (!drugItem) {
    return res.status(404).json({ error: "Drug item not found" });
  }

  // Parse batch list (supports multi-batch array OR single batch for backward compatibility)
  const batchList: Array<{ batchNumber: string | null; expiryDate: Date | null; quantity: number }> =
    Array.isArray(batches) && batches.length > 0
      ? batches.map((b: any) => ({
          batchNumber: b.batchNumber?.trim() || null,
          expiryDate: b.expiryDate ? new Date(b.expiryDate) : null,
          quantity: parseInt(b.quantity, 10) || 0,
        }))
      : [
          {
            batchNumber: batchNumber || null,
            expiryDate: expiryDate ? new Date(expiryDate) : null,
            quantity: parseInt(quantity, 10) || 0,
          },
        ];

  const totalQuantity = batchList.reduce((sum, b) => sum + b.quantity, 0);
  if (totalQuantity <= 0) {
    return res.status(400).json({ error: "Total quantity received must be greater than 0." });
  }

  const supplierName = supplier?.trim() || null;

  const receiptCreates = batchList.map((b) =>
    prisma.stockReceipt.create({
      data: {
        drugItemId,
        quantity: b.quantity,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        unitCost: cost,
        supplier: supplierName,
        receivedById: req.user!.id,
        notes,
      },
    })
  );

  const batchSummary = batchList
    .map((b) => `Batch ${b.batchNumber || 'N/A'}: ${b.quantity} units (Expires: ${b.expiryDate ? b.expiryDate.toISOString().split('T')[0] : 'N/A'})`)
    .join("; ");

  const transactionOps: any[] = [
    ...receiptCreates,
    prisma.storeStock.upsert({
      where: { drugItemId },
      update: { quantity: { increment: totalQuantity } },
      create: { drugItemId, quantity: totalQuantity },
    }),
    prisma.expense.create({
      data: {
        amount: cost * totalQuantity,
        category: "Pharmacy Restock",
        description: `Restock of ${totalQuantity} units of ${drugItem.genericName}${supplierName ? ` from ${supplierName}` : ''}. Batches: [${batchSummary}]. Notes: ${notes || ''}`,
        status: "DRAFT",
        recordedById: req.user!.id,
        supplierBankCode: supplierBankCode || null,
        supplierAccountNumber: supplierAccountNumber || null,
      }
    }),
  ];

  await prisma.$transaction(transactionOps);

  const drug = await prisma.drugItem.findUnique({
    where: { id: drugItemId },
    include: { storeStock: true, shopStock: true },
  });

  if (drug) {
    const totalQty = (drug.shopStock?.quantity || 0) + (drug.storeStock?.quantity || 0);
    // Auto-activate if we have stock
    if (totalQty > 0 && !drug.isActive) {
      await prisma.drugItem.update({ where: { id: drug.id }, data: { isActive: true } });
      drug.isActive = true;
    }
    // Auto-resolve CRITICALLY_LOW alerts if stock > minimumStock
    if (totalQty > drug.minimumStock) {
      await prisma.stockAlert.updateMany({
        where: { drugItemId: drug.id, alertType: "CRITICALLY_LOW", resolvedAt: null },
        data: { resolvedAt: new Date() }
      });
    }
  }

  return res.status(201).json(drug);
});

// ── Store → Shop Transfer ────────────────────────────────────────────────────

// POST /api/pharmacy/transfer
router.post("/transfer", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { drugItemId, quantity, notes } = req.body;
  if (!drugItemId || !quantity) {
    return res.status(400).json({ error: "drugItemId and quantity are required" });
  }

  const store = await prisma.storeStock.findUnique({ where: { drugItemId } });
  if (!store || store.quantity < quantity) {
    return res.status(400).json({ error: "Insufficient store stock" });
  }

  await prisma.$transaction([
    prisma.storeStock.update({ where: { drugItemId }, data: { quantity: { decrement: quantity } } }),
    prisma.shopStock.upsert({
      where: { drugItemId },
      update: { quantity: { increment: quantity } },
      create: { drugItemId, quantity },
    }),
    prisma.stockTransfer.create({
      data: { drugItemId, quantity, transferredById: req.user!.id, notes },
    }),
  ]);

  return res.json({ ok: true, transferred: quantity });
});

// ── Dispense ─────────────────────────────────────────────────────────────────

// POST /api/pharmacy/dispense
router.post("/dispense", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { prescriptionLineId, quantity, batchNumber, expiryDate, notes } = req.body;
  if (!prescriptionLineId || !quantity) {
    return res.status(400).json({ error: "prescriptionLineId and quantity are required" });
  }

  const line = await prisma.prescriptionLine.findUniqueOrThrow({
    where: { id: prescriptionLineId },
    include: {
      drugItem: true,
      prescription: {
        include: {
          encounter: {
            include: {
              invoice: {
                include: {
                  lines: { include: { hmoAuthorization: true } }
                }
              }
            }
          }
        }
      }
    },
  });

  // Block re-dispensing a line that is already fully dispensed or cancelled
  if (line.status === "DISPENSED") {
    return res.status(400).json({ error: "This drug has already been dispensed." });
  }
  if (line.status === "CANCELLED") {
    return res.status(400).json({ error: "This drug has been discontinued and cannot be dispensed." });
  }

  // line.quantity is the atomic (tablet-level) clinical need; dispensedQty and this
  // request's `quantity` are both counted in whole dispensing-unit packs (a pharmacist
  // can't hand over a fraction of a sealed pack). packsNeeded bridges the two — see
  // getPacksNeeded in @emr/shared.
  const packsNeeded = getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null);

  // Anti-Fraud Validation: Prevent over-dispensing
  const remainingQty = packsNeeded - line.dispensedQty;
  if (quantity > remainingQty) {
    return res.status(400).json({
      error: `Fraud Prevention: You cannot dispense more than the prescribed and paid amount. Maximum allowed is ${remainingQty}.`
    });
  }

  const invoice = line.prescription?.encounter?.invoice;
  const isAdmitted = line.prescription?.encounter?.type === "INPATIENT" ||
    line.prescription?.encounter?.admissionId ||
    (await prisma.admission.findFirst({ where: { patientId: line.prescription.patientId, status: "ACTIVE" } }));

  if (!invoice?.isClearedToQueue && !invoice?.isClearedForInpatient && !isAdmitted) {
    if (invoice?.paymentType === "INSURANCE") {
      const iLine = invoice.lines.find((il: any) => 
        (line.drugItemId && il.drugItemId === line.drugItemId) ||
        (!line.drugItemId && !il.drugItemId && il.description.includes(line.drugName))
      );
      if (iLine?.hmoAuthorization?.status !== "AUTHORIZED" && iLine?.approvalStatus !== "APPROVED") {
        return res.status(400).json({ error: "This item has not been authorized by the HMO yet." });
      }
    } else {
      return res.status(400).json({ error: "This prescription has not been financially cleared by the cashier." });
    }
  }

  if (line.drugItemId) {
    const shop = await prisma.shopStock.findUnique({ where: { drugItemId: line.drugItemId } });
    if (!shop || shop.quantity < quantity) {
      return res.status(400).json({ error: "Insufficient shop stock" });
    }
    await prisma.shopStock.update({
      where: { drugItemId: line.drugItemId },
      data: { quantity: { decrement: quantity } },
    });
  }

  const dispense = await prisma.dispense.create({
    data: {
      prescriptionLineId,
      dispensedById: req.user!.id,
      quantity,
      batchNumber,
      expiryDate: expiryDate ? new Date(expiryDate) : null,
      notes,
    },
  });

  // Update line dispensed quantity & status
  const newDispensed = line.dispensedQty + quantity;
  const newStatus = newDispensed >= packsNeeded ? "DISPENSED" : "PARTIAL";
  await prisma.prescriptionLine.update({
    where: { id: prescriptionLineId },
    data: { dispensedQty: newDispensed, status: newStatus },
  });

  // Check if all lines in prescription are fully dispensed
  const prescription = await prisma.prescription.findUnique({
    where: { id: line.prescriptionId },
    include: { lines: true },
  });
  if (prescription) {
    // A discontinued (CANCELLED) line has nothing left to dispense, so it doesn't
    // hold the prescription open.
    if (prescription.lines.every((l) => l.status === "DISPENSED" || l.status === "CANCELLED")) {
      await prisma.prescription.update({
        where: { id: prescription.id },
        data: { status: "DISPENSED" },
      });
    } else if (prescription.lines.some((l) => l.status === "DISPENSED" || l.status === "PARTIAL")) {
      await prisma.prescription.update({
        where: { id: prescription.id },
        data: { status: "PARTIAL" },
      });
    }
    // The last drug handed over moves the visit on from WAITING_PHARMACY.
    await advanceVisitAfterClinicalWork(prescription.encounterId);
  }

  // Check if drug stock reached 0 to auto-deactivate
  if (line.drugItemId) {
    const updatedDrug = await prisma.drugItem.findUnique({
      where: { id: line.drugItemId },
      include: { shopStock: true, storeStock: true }
    });
    if (updatedDrug) {
      const totalQty = (updatedDrug.shopStock?.quantity || 0) + (updatedDrug.storeStock?.quantity || 0);
      if (totalQty <= 0 && updatedDrug.isActive) {
        await prisma.drugItem.update({ where: { id: updatedDrug.id }, data: { isActive: false } });
      }
    }
  }

  return res.status(201).json(dispense);
});

// POST /api/pharmacy/dispense/:lineId/devices — pharmacist attaches devices/consumables
// (syringes, needles, cannulas, giving sets) needed to administer an IV/IM drug line, once
// its invoice is cleared. Billed onto the same invoice like any other dispensed item —
// clearance already happened for the parent drug, so this only ever adds a balance, it
// never re-locks dispensing behind a second payment/authorization cycle.
router.post("/dispense/:lineId/devices", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { items } = req.body as { items?: { drugItemId: string; quantity: number }[] };
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "items must be a non-empty array of { drugItemId, quantity }" });
  }

  const parentLine = await prisma.prescriptionLine.findUniqueOrThrow({
    where: { id: req.params.lineId as string },
    include: {
      prescription: {
        include: {
          encounter: {
            include: {
              invoice: {
                include: {
                  lines: { include: { hmoAuthorization: true } }
                }
              }
            }
          }
        }
      }
    },
  });

  if (parentLine.route !== "IV" && parentLine.route !== "IM") {
    return res.status(400).json({ error: "Devices can only be added to an IV or IM prescription line" });
  }

  // Same clearance gate as POST /dispense — devices share the parent's invoice/prescription,
  // so this is the same one-time check, not a second billing cycle.
  const invoice = parentLine.prescription?.encounter?.invoice;
  const isAdmitted = parentLine.prescription?.encounter?.type === "INPATIENT" ||
    parentLine.prescription?.encounter?.admissionId ||
    (await prisma.admission.findFirst({ where: { patientId: parentLine.prescription.patientId, status: "ACTIVE" } }));

  if (!invoice?.isClearedToQueue && !invoice?.isClearedForInpatient && !isAdmitted) {
    if (invoice?.paymentType === "INSURANCE") {
      const iLine = invoice.lines.find((il: any) =>
        (parentLine.drugItemId && il.drugItemId === parentLine.drugItemId) ||
        (!parentLine.drugItemId && !il.drugItemId && il.description.includes(parentLine.drugName))
      );
      if (iLine?.hmoAuthorization?.status !== "AUTHORIZED" && iLine?.approvalStatus !== "APPROVED") {
        return res.status(400).json({ error: "This item has not been authorized by the HMO yet." });
      }
    } else {
      return res.status(400).json({ error: "This prescription has not been financially cleared by the cashier." });
    }
  }

  const drugItemIds = items.map((i) => i.drugItemId);
  const drugItems = await prisma.drugItem.findMany({ where: { id: { in: drugItemIds } } });
  const drugItemsById = new Map(drugItems.map((d) => [d.id, d]));

  for (const item of items) {
    const drugItem = drugItemsById.get(item.drugItemId);
    if (!drugItem) {
      return res.status(404).json({ error: `Drug item ${item.drugItemId} not found` });
    }
    if (drugItem.category !== "Consumable / Supply") {
      return res.status(400).json({ error: `${drugItem.genericName} is not a Consumable / Supply item and cannot be added as a device` });
    }
    if (!item.quantity || item.quantity <= 0) {
      return res.status(400).json({ error: `A positive quantity is required for ${drugItem.genericName}` });
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const lines = [];
    for (const item of items) {
      const drugItem = drugItemsById.get(item.drugItemId)!;
      const line = await tx.prescriptionLine.create({
        data: {
          prescriptionId: parentLine.prescriptionId,
          parentLineId: parentLine.id,
          drugItemId: drugItem.id,
          drugName: drugItem.genericName,
          dose: "N/A",
          frequency: "Once",
          duration: "Single use",
          quantity: item.quantity,
          route: "N/A",
          status: "PENDING",
        },
        include: { drugItem: true },
      });
      lines.push(line);

      if (invoice) {
        // Same billing convention as a normal drug line (see invoiceService.ts's
        // generateInvoiceForEncounter): atomic quantity -> whole dispensing-unit
        // packs before pricing, since a pharmacist can't sell a fractional pack.
        const packsNeeded = getPacksNeeded(item.quantity, drugItem.conversionFactor);
        const unitPrice = Number(drugItem.sellingPrice || 0);
        await tx.invoiceLine.create({
          data: {
            invoiceId: invoice.id,
            drugItemId: drugItem.id,
            description: `${drugItem.genericName} (device) x${packsNeeded}`,
            quantity: packsNeeded,
            unitPrice,
            totalPrice: unitPrice * packsNeeded,
          },
        });
      }
    }

    if (invoice) {
      const allLines = await tx.invoiceLine.findMany({ where: { invoiceId: invoice.id } });
      const newTotal = allLines.reduce((sum, l) => sum + Number(l.totalPrice), 0);
      const paidAmount = Number(invoice.paidAmount);
      const newBalance = Math.max(0, newTotal - paidAmount);
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          totalAmount: newTotal,
          netAmount: newTotal,
          balanceDue: newBalance,
          status: statusAfterCharge(newBalance, paidAmount, invoice.status),
          // Surfaces to the cashier that this already-cleared invoice has fresh,
          // uncollected balance — see the field comment on Invoice.hasUnclearedAddition.
          hasUnclearedAddition: invoice.isClearedToQueue && newBalance > 0,
        },
      });
    }

    return lines;
  });

  return res.status(201).json(created);
});

// POST /api/pharmacy/dispense-all — dispense all pending lines on a prescription
router.post("/dispense-all", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { prescriptionId } = req.body;
  if (!prescriptionId) return res.status(400).json({ error: "prescriptionId required" });

  const prescription = await prisma.prescription.findUniqueOrThrow({
    where: { id: prescriptionId },
    include: {
      lines: { include: { drugItem: { include: { shopStock: true } } } },
      encounter: {
        include: {
          invoice: {
            include: {
              lines: { include: { hmoAuthorization: true } }
            }
          }
        }
      }
    },
  });

  const invoice = prescription.encounter?.invoice;
  const errors: string[] = [];
  for (const line of prescription.lines) {
    if (line.status === "DISPENSED" || line.status === "CANCELLED") continue;

    // Check if line is cleared/authorized
    if (!invoice?.isClearedToQueue) {
      if (invoice?.paymentType === "INSURANCE") {
        const iLine = invoice.lines.find((il: any) => il.drugItemId === line.drugItemId);
        if (iLine?.hmoAuthorization?.status !== "AUTHORIZED" && iLine?.approvalStatus !== "APPROVED") {
          continue; // skip unauthorized lines
        }
      } else {
        continue; // skip all lines if not cleared and not insurance
      }
    }

    // line.quantity is atomic (tablets); dispensedQty/ShopStock/Dispense are all
    // whole-pack counts — see getPacksNeeded in @emr/shared.
    const packsNeeded = getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null);
    const remaining = packsNeeded - line.dispensedQty;
    if (line.drugItemId) {
      const shopQty = line.drugItem?.shopStock?.quantity ?? 0;
      if (shopQty < remaining) {
        errors.push(`Insufficient stock for ${line.drugName} (need ${remaining}, have ${shopQty})`);
        continue;
      }
      await prisma.shopStock.update({
        where: { drugItemId: line.drugItemId },
        data: { quantity: { decrement: remaining } },
      });
    }
    await prisma.dispense.create({
      data: { prescriptionLineId: line.id, dispensedById: req.user!.id, quantity: remaining },
    });
    await prisma.prescriptionLine.update({
      where: { id: line.id },
      data: { dispensedQty: packsNeeded, status: "DISPENSED" },
    });
  }

  // Only mark prescription as DISPENSED if ALL of its lines (both cleared and uncleared) are fully dispensed.
  const updatedPrescription = await prisma.prescription.findUnique({
    where: { id: prescriptionId },
    include: { lines: true },
  });
  if (updatedPrescription && updatedPrescription.lines.every((l) => l.status === "DISPENSED" || l.status === "CANCELLED")) {
    await prisma.prescription.update({ where: { id: prescriptionId }, data: { status: "DISPENSED" } });
  }
  if (updatedPrescription) await advanceVisitAfterClinicalWork(updatedPrescription.encounterId);

  // Check and auto-deactivate any drugs that reached 0 stock
  for (const line of prescription.lines) {
    if (line.drugItemId) {
      const updatedDrug = await prisma.drugItem.findUnique({
        where: { id: line.drugItemId },
        include: { shopStock: true, storeStock: true }
      });
      if (updatedDrug) {
        const totalQty = (updatedDrug.shopStock?.quantity || 0) + (updatedDrug.storeStock?.quantity || 0);
        if (totalQty <= 0 && updatedDrug.isActive) {
          await prisma.drugItem.update({ where: { id: updatedDrug.id }, data: { isActive: false } });
        }
      }
    }
  }

  return res.json({ ok: true, errors });
});

// ── Stock Alerts ─────────────────────────────────────────────────────────────

// GET /api/pharmacy/alerts
router.get("/alerts", authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.DOCTOR, UserRole.ADMIN), async (_req, res: Response) => {
  const alerts = await prisma.stockAlert.findMany({
    where: { resolvedAt: null },
    include: { drugItem: { select: { genericName: true, strength: true, form: true } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json(alerts);
});

// PATCH /api/pharmacy/alerts/:id/resolve
router.patch(
  "/alerts/:id/resolve",
  authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.ADMIN),
  async (_req, res: Response) => {
    const alert = await prisma.stockAlert.update({
      where: { id: (_req.params.id as string) },
      data: { resolvedAt: new Date(), isRead: true },
    });
    return res.json(alert);
  }
);

// ── Analytics Dashboard ───────────────────────────────────────────────────────

// GET /api/pharmacy/dashboard
router.get(
  "/dashboard",
  authorize(UserRole.PHARMACIST, UserRole.PHARMACY_TECH, UserRole.DOCTOR, UserRole.ADMIN, UserRole.PROPRIETOR),
  async (_req, res: Response) => {
    const [shopStock, storeStock, nearExpiryCount, alertCount, allPendingRx, dispensedToday] = await Promise.all([
      prisma.shopStock.findMany({
        include: { drugItem: { select: { genericName: true, strength: true, minimumStock: true, form: true, sellingPrice: true } } },
        orderBy: { quantity: "asc" },
      }),
      prisma.storeStock.findMany({
        include: { drugItem: { select: { genericName: true, strength: true } } },
        orderBy: { quantity: "asc" },
      }),
      prisma.stockAlert.count({ where: { alertType: "NEAR_EXPIRY", resolvedAt: null } }),
      prisma.stockAlert.count({ where: { resolvedAt: null } }),
      prisma.prescription.findMany({
        where: { status: { in: ["PENDING", "PARTIAL"] } },
        include: {
          lines: true,
          encounter: { include: { invoice: { include: { lines: { include: { hmoAuthorization: true } } } } } }
        }
      }),
      prisma.dispense.count({
        where: { dispensedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
      }),
    ]);

    const pendingRx = allPendingRx.reduce((count, prescription) => {
      if (prescription.encounter?.status === "DRAFT") return count;
      const invoice = prescription.encounter?.invoice;
      let validLines = prescription.lines;

      if (!invoice?.isClearedToQueue) {
        if (invoice?.paymentType === "INSURANCE") {
          validLines = prescription.lines.filter(line => {
            const iLine = invoice.lines.find((il: any) => il.drugItemId === line.drugItemId);
            return iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED";
          });
        } else {
          validLines = [];
        }
      }
      return count + (validLines.length > 0 ? 1 : 0);
    }, 0);

    // Top dispensed with drug names
    const topDispensedRaw = await prisma.dispense.groupBy({
      by: ["prescriptionLineId"],
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 10,
      where: { dispensedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
    });

    const topDispensed = await Promise.all(
      topDispensedRaw.map(async (item) => {
        const line = await prisma.prescriptionLine.findUnique({
          where: { id: item.prescriptionLineId },
          select: { drugName: true },
        });
        return { drugName: line?.drugName || "Unknown", qty: item._sum.quantity || 0 };
      })
    );

    return res.json({ shopStock, storeStock, nearExpiryCount, alertCount, pendingRx, dispensedToday, topDispensed });
  }
);

export default router;
