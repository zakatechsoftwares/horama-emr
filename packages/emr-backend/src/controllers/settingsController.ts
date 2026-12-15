import { cloudMode } from "../lib/tenant";
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma";
import { authorize, authenticate } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();

// Publicly readable endpoint (if authenticated) to get all settings as a key-value object
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    const settingsList = await prisma.appSetting.findMany();
    const settings: Record<string, string> = {};
    for (const s of settingsList) {
      settings[s.key] = s.value;
    }
    return res.json(settings);
  } catch (err: any) {
    return res.status(500).json({ error: "Failed to fetch settings" });
  }
});

// Update settings (Admin / Proprietor only)
router.patch(
  "/",
  authenticate,
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: any, res: Response) => {
    try {
      const updates = req.body; // e.g. { HOSPITAL_NAME: "...", HOSPITAL_PHONE: "..." }
      
      if (cloudMode && Object.entries(updates).some(([key,value]) =>
        /(?:logo|attachment|base64|fileurl)/i.test(key) ||
        (typeof value === "string" && /^\s*data:[^,]*,/i.test(value)))) {
        return res.status(403).json({error:"Cloud settings accept text only."});
      }
      const updatePromises = Object.keys(updates).map((key) => {
        // A setting's key is unique within a hospital, not across Cloud, so the database has no
        // single-column key for an ON CONFLICT upsert: update in place, else create.
        return prisma.$transaction(async (tx) => {
          const { count } = await tx.appSetting.updateMany({ where: { key }, data: { value: String(updates[key]) } });
          if (count === 0) await tx.appSetting.create({ data: { key, value: String(updates[key]) } });
        });
      });

      await Promise.all(updatePromises);
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to update settings" });
    }
  }
);

export default router;
