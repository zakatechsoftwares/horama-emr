import { Router, Request, Response } from "express";
import { PrismaClient } from "@prisma/client";
import { authorize } from "../middleware/auth";
import { authenticate } from "../middleware/auth";
import { UserRole } from "@emr/shared";

const router = Router();
const prisma = new PrismaClient();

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
      
      const updatePromises = Object.keys(updates).map((key) => {
        return prisma.appSetting.upsert({
          where: { key },
          update: { value: String(updates[key]) },
          create: { key, value: String(updates[key]) },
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
