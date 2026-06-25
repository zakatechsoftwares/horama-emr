import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/pharmacy/procurement - get all POs
router.get("/", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const pos = await prisma.supplierPurchaseOrder.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      createdBy: { select: { firstName: true, lastName: true } },
      lines: {
        include: {
          drugItem: { select: { genericName: true, brandName: true, strength: true, unit: true } }
        }
      }
    }
  });
  return res.json(pos);
});

// POST /api/pharmacy/procurement - create a new PO
router.post("/", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { supplierName, expectedDelivery, notes, lines } = req.body;
  if (!supplierName || !lines || lines.length === 0) {
    return res.status(400).json({ error: "Supplier name and lines are required" });
  }

  // Calculate total amount
  let totalAmount = 0;
  for (const line of lines) {
    const cost = parseFloat(line.unitCost) * line.quantity;
    totalAmount += cost;
  }

  const po = await prisma.supplierPurchaseOrder.create({
    data: {
      supplierName,
      expectedDelivery: expectedDelivery ? new Date(expectedDelivery) : null,
      notes,
      totalAmount,
      createdById: req.user!.id,
      poStatus: "DRAFT",
      lines: {
        create: lines.map((l: any) => ({
          drugItemId: l.drugItemId,
          quantity: l.quantity,
          unitCost: parseFloat(l.unitCost),
          totalCost: parseFloat(l.unitCost) * l.quantity
        }))
      }
    },
    include: {
      lines: true
    }
  });

  return res.status(201).json(po);
});

// PATCH /api/pharmacy/procurement/:id - Update PO status
router.patch("/:id", authorize(UserRole.PHARMACIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { poStatus } = req.body;
  if (!poStatus) return res.status(400).json({ error: "poStatus is required" });

  const po = await prisma.supplierPurchaseOrder.update({
    where: { id: req.params.id as string },
    data: { poStatus },
    include: { lines: true }
  });

  // If status is DELIVERED, automatically add to stock receipt
  if (poStatus === "DELIVERED") {
    // We auto-receive into the StoreStock
    for (const line of po.lines) {
      await prisma.stockReceipt.create({
        data: {
          drugItemId: line.drugItemId,
          quantity: line.quantity,
          unitCost: line.unitCost,
          supplier: po.supplierName,
          receivedById: req.user!.id,
          notes: `Auto-received from PO ${po.id}`
        }
      });
      // Increment StoreStock
      await prisma.storeStock.upsert({
        where: { drugItemId: line.drugItemId },
        create: { drugItemId: line.drugItemId, quantity: line.quantity },
        update: { quantity: { increment: line.quantity } }
      });
    }
  }

  return res.json(po);
});

export default router;
