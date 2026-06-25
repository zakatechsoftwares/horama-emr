import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/notifications
router.get("/", async (req: AuthRequest, res: Response) => {
  const { unreadOnly } = req.query;
  const notifications = await prisma.notification.findMany({
    where: {
      userId: req.user!.id,
      isRead: unreadOnly === "true" ? false : undefined,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return res.json(notifications);
});

// PATCH /api/notifications/:id/read
router.patch("/:id/read", async (req: AuthRequest, res: Response) => {
  const n = await prisma.notification.update({
    where: { id: (req.params.id as string), userId: req.user!.id },
    data: { isRead: true, readAt: new Date() },
  });
  return res.json(n);
});

// PATCH /api/notifications/read-all
router.patch("/read-all", async (req: AuthRequest, res: Response) => {
  await prisma.notification.updateMany({
    where: { userId: req.user!.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return res.json({ ok: true });
});

export default router;
