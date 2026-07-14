import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, NotificationType } from "@emr/shared";
import { wsManager } from "../lib/wsManager";

const router = Router();
router.use(authenticate);

// Map role → department label for department-level filtering
const ROLE_TO_DEPARTMENT: Partial<Record<UserRole, string>> = {
  [UserRole.NURSE]: "NURSING",
  [UserRole.PHARMACIST]: "PHARMACY",
  [UserRole.LAB_SCIENTIST]: "LABORATORY",
  [UserRole.ACCOUNTANT]: "ADMIN",
};

// ── GET Requisitions ────────────────────────────────────────────────────────

router.get("/", async (req: AuthRequest, res: Response) => {
  const { status, department, priority } = req.query as Record<string, string>;
  const user = req.user!;

  let whereClause: any = {};

  if (user.role === UserRole.PROPRIETOR || user.role === UserRole.ADMIN) {
    // Proprietor/Admin see everything, with optional filters
    if (status) whereClause.status = status;
    if (department) whereClause.department = department;
    if (priority) whereClause.priority = priority;
  } else {
    // Staff see all requisitions from their department
    const dept = ROLE_TO_DEPARTMENT[user.role as UserRole];
    if (dept) {
      whereClause.department = dept;
    } else {
      // Fallback: only their own
      whereClause.requestedById = user.id;
    }
    if (status) whereClause.status = status;
  }

  const requisitions = await prisma.purchaseRequisition.findMany({
    where: whereClause,
    orderBy: [{ priority: "desc" }, { requestedAt: "desc" }],
    include: {
      requestedBy: { select: { firstName: true, lastName: true, role: true } },
      reviewedBy: { select: { firstName: true, lastName: true } },
      comments: {
        include: { user: { select: { firstName: true, lastName: true, role: true } } },
        orderBy: { createdAt: "asc" }
      }
    },
  });

  return res.json(requisitions);
});

// ── POST Create Requisition ─────────────────────────────────────────────────

router.post(
  "/",
  authorize(UserRole.PHARMACIST, UserRole.LAB_SCIENTIST, UserRole.NURSE, UserRole.ADMIN, UserRole.ACCOUNTANT),
  async (req: AuthRequest, res: Response) => {
    const { department, itemDescription, quantity, estimatedCost, reason, priority } = req.body;

    if (!department || !itemDescription || !quantity) {
      return res
        .status(400)
        .json({ error: "department, itemDescription, and quantity are required" });
    }

    const isUrgent = priority === "URGENT";

    const requisition = await prisma.purchaseRequisition.create({
      data: {
        requestedById: req.user!.id,
        department,
        itemDescription,
        quantity: Number(quantity),
        estimatedCost: estimatedCost ? Number(estimatedCost) : null,
        reason,
        priority: isUrgent ? "URGENT" : "NORMAL",
        status: "PENDING",
      },
      include: {
        requestedBy: { select: { firstName: true, lastName: true, role: true } },
      },
    });

    // Notify Admin — with higher urgency label if URGENT
    wsManager.broadcast(
      NotificationType.GENERAL,
      {
        title: isUrgent ? "🚨 URGENT Purchase Requisition" : "New Purchase Requisition",
        message: `${requisition.requestedBy.firstName} ${requisition.requestedBy.lastName} (${department}) requested ${quantity}x ${itemDescription}${isUrgent ? " — URGENT" : ""}`,
        requisitionId: requisition.id,
      },
      [UserRole.ADMIN]
    );

    return res.status(201).json(requisition);
  }
);

// ── POST Requisition Comments ───────────────────────────────────────────────

router.post("/:id/comments", async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { comment } = req.body;
    
    if (!comment) return res.status(400).json({ error: "Comment is required" });

    const requisition = await prisma.purchaseRequisition.findUnique({ where: { id } });
    if (!requisition) return res.status(404).json({ error: "Requisition not found" });

    const newComment = await prisma.requisitionComment.create({
      data: {
        requisitionId: id,
        userId: req.user!.id,
        comment
      },
      include: { user: { select: { firstName: true, lastName: true, role: true } } }
    });

    res.status(201).json(newComment);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ── PATCH Review Requisition ────────────────────────────────────────────────

router.patch(
  "/:id/review",
  authorize(UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { adminBankName, adminAccountNumber, adminAccountName, reviewNotes } = req.body;
    
    if (!adminBankName || !adminAccountNumber || !adminAccountName) {
      return res.status(400).json({ error: "Bank name, account number, and account name are required to review." });
    }

    const existing = await prisma.purchaseRequisition.findUnique({
      where: { id: id as string },
      include: { requestedBy: true },
    });

    if (!existing) return res.status(404).json({ error: "Not found" });
    if (existing.status !== "PENDING") {
      return res.status(400).json({ error: "Only PENDING requisitions can be reviewed" });
    }

    const updated = await prisma.purchaseRequisition.update({
      where: { id: id as string },
      data: {
        status: "REVIEWED",
        adminBankName,
        adminAccountNumber,
        adminAccountName,
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        reviewNotes,
      },
      include: {
        requestedBy: { select: { firstName: true, lastName: true, role: true } },
      },
    });

    wsManager.broadcast(
      NotificationType.GENERAL,
      {
        title: "Requisition Reviewed",
        message: `A purchase requisition for ${updated.department} has been reviewed by Admin and awaits your approval.`,
        requisitionId: id,
      },
      [UserRole.PROPRIETOR]
    );

    return res.json(updated);
  }
);

// ── PATCH Approve/Reject Requisition ────────────────────────────────────────

router.patch(
  "/:id/status",
  authorize(UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { status, reviewNotes } = req.body;

    if (!["APPROVED", "REJECTED"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const existing = await prisma.purchaseRequisition.findUnique({
      where: { id: id as string },
      include: { requestedBy: { select: { id: true, role: true, firstName: true, lastName: true } } },
    }) as any;

    if (!existing) return res.status(404).json({ error: "Requisition not found" });
    if (existing.status !== "REVIEWED") {
      return res.status(400).json({ error: "Requisition must be REVIEWED by Admin before approval" });
    }

    const updated = await prisma.purchaseRequisition.update({
      where: { id: id as string },
      data: {
        status,
        reviewNotes,
      },
      include: {
        requestedBy: { select: { firstName: true, lastName: true } },
        reviewedBy: { select: { firstName: true, lastName: true } },
      },
    }) as any;

    if (status === "APPROVED" && existing.estimatedCost && Number(existing.estimatedCost) > 0) {
      if (existing.department !== "PHARMACY") {
        await prisma.expense.create({
          data: {
            amount: Number(existing.estimatedCost),
            category: "SUPPLIES",
            description: `Requisition: ${existing.quantity}x ${existing.itemDescription} (${existing.department})`,
            status: "DRAFT",
            recordedById: req.user!.id,
            date: new Date(),
          }
        });
        
        wsManager.broadcast(
          NotificationType.GENERAL,
          {
            title: "New Draft Expense",
            message: `A new draft expense was auto-generated from an approved requisition (${existing.department}).`,
          },
          [UserRole.ACCOUNTANT]
        );
      }
    }

    // Notify the requester's department role
    wsManager.broadcast(
      NotificationType.GENERAL,
      {
        title: `Requisition ${status}`,
        message: `Your requisition for ${updated.quantity}x ${updated.itemDescription} was ${status.toLowerCase()}.${reviewNotes ? ` Note: ${reviewNotes}` : ""}`,
        requisitionId: updated.id,
      },
      [existing.requestedBy.role as any]
    );

    return res.json(updated);
  }
);

// ── PATCH Mark Requisition Delivered ────────────────────────────────────────

router.patch(
  "/:id/deliver",
  authorize(UserRole.PHARMACIST, UserRole.LAB_SCIENTIST, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    const existing = await prisma.purchaseRequisition.findUnique({
      where: { id: id as string },
    });

    if (!existing) return res.status(404).json({ error: "Requisition not found" });
    if (existing.status !== "APPROVED") {
      return res.status(400).json({ error: "Only APPROVED requisitions can be marked as delivered" });
    }
    if (existing.deliveredAt) {
      return res.status(400).json({ error: "Requisition already marked as delivered" });
    }

    const updated = await prisma.purchaseRequisition.update({
      where: { id: id as string },
      data: {
        status: "APPROVED", // keep APPROVED, but set deliveredAt
        deliveredAt: new Date(),
      },
    });

    // Notify Proprietor/Admin
    wsManager.broadcast(
      NotificationType.GENERAL,
      {
        title: "Requisition Delivered",
        message: `${existing.quantity}x ${existing.itemDescription} (${existing.department}) has been received.`,
        requisitionId: existing.id,
      },
      [UserRole.PROPRIETOR]
    );

    return res.json(updated);
  }
);

export default router;
