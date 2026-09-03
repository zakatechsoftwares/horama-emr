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
};

// ── GET Requisitions ────────────────────────────────────────────────────────

router.get("/", async (req: AuthRequest, res: Response) => {
  const { status, department, priority } = req.query as Record<string, string>;
  const user = req.user!;

  let whereClause: any = {};

  if (user.role === UserRole.PROPRIETOR || user.role === UserRole.ADMIN || user.role === UserRole.ACCOUNTANT) {
    // Proprietor/Admin see everything, with optional filters. Accountant also needs
    // cross-department visibility here — they verify receipts Admin uploads for any
    // department (Nursing/Pharmacy/Laboratory included), not just "ADMIN" department
    // requisitions.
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
      dedicatedAccount: true,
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
  authorize(UserRole.PHARMACIST, UserRole.LAB_SCIENTIST, UserRole.NURSE, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.PROPRIETOR, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.CASHIER, UserRole.RADIOLOGIST),
  async (req: AuthRequest, res: Response) => {
    const { department, itemDescription, quantity, estimatedCost, reason, priority } = req.body;

    if (!req.user!.isHeadOfCadre && req.user!.role !== UserRole.ADMIN && req.user!.role !== UserRole.PROPRIETOR) {
      return res.status(403).json({ error: "Only Cadre Heads, Admins, and Proprietors can make requisitions." });
    }

    if (!department || !itemDescription || !quantity) {
      return res
        .status(400)
        .json({ error: "department, itemDescription, and quantity are required" });
    }

    if (estimatedCost === undefined || estimatedCost === null || estimatedCost === "") {
      return res.status(400).json({ error: "estimatedCost is required" });
    }

    const isUrgent = priority === "URGENT";

    const requisition = await prisma.purchaseRequisition.create({
      data: {
        requestedById: req.user!.id,
        department,
        itemDescription,
        quantity: Number(quantity),
        estimatedCost: Number(estimatedCost),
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
    const { dedicatedAccountId, reviewNotes } = req.body;

    if (!dedicatedAccountId) {
      return res.status(400).json({ error: "A Dedicated Account is required to review." });
    }

    const existing = await prisma.purchaseRequisition.findUnique({
      where: { id: id as string },
      include: { requestedBy: true },
    });

    if (!existing) return res.status(404).json({ error: "Not found" });
    if (existing.status !== "PENDING") {
      return res.status(400).json({ error: "Only PENDING requisitions can be reviewed" });
    }

    // estimatedCost is set by the requester at creation time, not by Admin here —
    // Admin's role at review is picking the funding account, not re-pricing the request.
    const updated = await prisma.purchaseRequisition.update({
      where: { id: id as string },
      data: {
        status: "REVIEWED",
        dedicatedAccountId,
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
      include: { 
        requestedBy: { select: { id: true, role: true, firstName: true, lastName: true } },
        dedicatedAccount: true,
      },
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
      const expense = await prisma.expense.create({
        data: {
          amount: Number(existing.estimatedCost),
          category: "SUPPLIES",
          description: `Requisition: ${existing.quantity}x ${existing.itemDescription} (${existing.department})${existing.dedicatedAccount ? ` [Paid via ${existing.dedicatedAccount.bankName} - ${existing.dedicatedAccount.accountName}]` : ""}`,
          status: "PAID",
          recordedById: req.user!.id,
          approvedById: req.user!.id,
          date: new Date(),
          supplierBankCode: existing.dedicatedAccount?.bankName,
          supplierAccountNumber: existing.dedicatedAccount?.accountNumber,
        }
      });
      
      await prisma.purchaseRequisition.update({
        where: { id: existing.id },
        data: { expenseId: expense.id }
      });
      
      wsManager.broadcast(
        NotificationType.GENERAL,
        {
          title: "New Paid Expense",
          message: `A new paid expense was auto-generated from an approved requisition (${existing.department}).`,
        },
        [UserRole.ACCOUNTANT]
      );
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
  authorize(UserRole.PHARMACIST, UserRole.LAB_SCIENTIST, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    const existing = await prisma.purchaseRequisition.findUnique({
      where: { id: id as string },
    });

    if (!existing) return res.status(404).json({ error: "Requisition not found" });

    // ADMIN may only confirm delivery for the ADMIN department's own requisitions —
    // items requested by Nursing/Pharmacy/Laboratory are confirmed by the department
    // that actually received the goods, same as everyone else.
    if (req.user!.role === UserRole.ADMIN && existing.department !== "ADMIN") {
      return res.status(403).json({ error: "Only the requesting department can confirm delivery" });
    }

    if (existing.status !== "APPROVED") {
      return res.status(400).json({ error: "Only APPROVED requisitions can be marked as delivered" });
    }
    if (existing.deliveredAt) {
      return res.status(400).json({ error: "Requisition already marked as delivered" });
    }

    const updated = await prisma.purchaseRequisition.update({
      where: { id: id as string },
      data: {
        status: "DELIVERY_ACKNOWLEDGED",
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

import { uploadToDrive } from "../services/driveService";

// ── POST Upload Receipt ─────────────────────────────────────────────────────

router.post(
  "/:id/upload-receipt",
  authorize(UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      const { base64Data, mimeType, filename } = req.body;

      if (!base64Data || !mimeType) {
        return res.status(400).json({ error: "File data and mimeType are required." });
      }

      const existing = await prisma.purchaseRequisition.findUnique({ where: { id: id as string } });
      if (!existing) return res.status(404).json({ error: "Requisition not found." });

      const fileUrl = await uploadToDrive(base64Data, mimeType, filename || `receipt_${id}.png`);

      const updated = await prisma.purchaseRequisition.update({
        where: { id: id as string },
        data: {
          receiptFileUrl: fileUrl,
          receiptUploadedAt: new Date(),
          // If it was rejected, we should notify the accountant it was re-uploaded.
          // Wait, status might be DELIVERY_ACKNOWLEDGED or RECEIPTS_REJECTED. 
          // We can set it to DELIVERY_ACKNOWLEDGED so the accountant verifies again.
          status: existing.status === "RECEIPTS_REJECTED" ? "DELIVERY_ACKNOWLEDGED" : existing.status,
        }
      });

      if (existing.status === "RECEIPTS_REJECTED") {
        wsManager.broadcast(
          NotificationType.GENERAL,
          {
            title: "Receipt Re-uploaded",
            message: `The admin has re-uploaded a receipt for ${updated.itemDescription}. Please verify.`,
            requisitionId: updated.id,
          },
          [UserRole.ACCOUNTANT]
        );
      }

      return res.json(updated);
    } catch (error: any) {
      return res.status(500).json({ error: error.message });
    }
  }
);

// ── PATCH Verify Receipt ────────────────────────────────────────────────────

router.patch(
  "/:id/verify-receipt",
  authorize(UserRole.ACCOUNTANT),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id } = req.params;
      const { verified, note } = req.body; // verified boolean

      if (typeof verified !== "boolean") {
        return res.status(400).json({ error: "Verified boolean flag is required." });
      }

      const existing = await prisma.purchaseRequisition.findUnique({ where: { id: id as string } });
      if (!existing) return res.status(404).json({ error: "Requisition not found." });

      const newStatus = verified ? "RECEIPTS_VERIFIED" : "RECEIPTS_REJECTED";

      const updated = await prisma.purchaseRequisition.update({
        where: { id: id as string },
        data: {
          status: newStatus,
          receiptVerifiedAt: verified ? new Date() : null,
          receiptVerifiedById: verified ? req.user!.id : null,
        }
      });

      if (!verified) {
        // Log a comment/note for rejection
        if (note) {
          await prisma.requisitionComment.create({
            data: {
              requisitionId: id as string,
              userId: req.user!.id,
              comment: `Receipt Rejected: ${note}`
            }
          });
        }

        wsManager.broadcast(
          NotificationType.GENERAL,
          {
            title: "Receipt Verification Failed",
            message: `The receipt for ${existing.itemDescription} was rejected by the Accountant. ${note ? "Note: " + note : ""}`,
            requisitionId: id as string,
          },
          [UserRole.ADMIN]
        );
      }

      return res.json(updated);
    } catch (error: any) {
      return res.status(500).json({ error: error.message });
    }
  }
);

export default router;
