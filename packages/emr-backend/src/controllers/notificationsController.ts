import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// GET /api/notifications
router.get("/", async (req: AuthRequest, res: Response) => {
  try {
    const { unreadOnly } = req.query;
    const where = {
      userId: req.user!.id,
      isRead: unreadOnly === "true" ? false : undefined,
    };
    // unreadCount is a separate count() rather than derived from the (capped)
    // `notifications` page below — the bell badge would otherwise silently
    // plateau at whatever `take: 50` returned instead of the real total.
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.notification.count({ where: { userId: req.user!.id, isRead: false } }),
    ]);
    return res.json({ notifications, unreadCount });
  } catch (err) {
    console.error("[notifications] GET / failed:", err);
    return res.status(500).json({ error: "Failed to load notifications" });
  }
});

// PATCH /api/notifications/:id/read
router.patch("/:id/read", async (req: AuthRequest, res: Response) => {
  try {
    const n = await prisma.notification.update({
      where: { id: (req.params.id as string), userId: req.user!.id },
      data: { isRead: true, readAt: new Date() },
    });
    return res.json(n);
  } catch (err: any) {
    if (err.code === "P2025") return res.status(404).json({ error: "Notification not found" });
    console.error("[notifications] PATCH /:id/read failed:", err);
    return res.status(500).json({ error: "Failed to mark notification as read" });
  }
});

// PATCH /api/notifications/read-all
router.patch("/read-all", async (req: AuthRequest, res: Response) => {
  try {
    // Bounded by a cutoff captured at request time so a notification that lands
    // in the moment this request is in flight isn't marked read before the user
    // ever saw it.
    const cutoff = new Date();
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false, createdAt: { lte: cutoff } },
      data: { isRead: true, readAt: cutoff },
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error("[notifications] PATCH /read-all failed:", err);
    return res.status(500).json({ error: "Failed to mark notifications as read" });
  }
});

export default router;
