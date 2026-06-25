import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, AuthRequest, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();

// GET /api/audit-logs
router.get("/", authenticate, authorize(UserRole.PROPRIETOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { action, userId, entity } = req.query;
  const where: any = {};

  if (action) where.action = action;
  if (userId) where.userId = userId;
  if (entity) where.entity = entity;

  const logs = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      user: { select: { id: true, firstName: true, lastName: true, role: true, staffId: true } }
    }
  });

  return res.json(logs);
});

export default router;
