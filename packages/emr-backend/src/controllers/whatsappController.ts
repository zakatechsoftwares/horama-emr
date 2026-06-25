import { Router } from "express";
import { authenticate } from "../middleware/authMiddleware";
import { sendWhatsappDocument } from "../services/whatsappService";

const router = Router();

router.use(authenticate);

// POST /api/whatsapp/send-document
router.post("/send-document", async (req, res) => {
  try {
    const { phone, base64, filename, caption } = req.body;

    if (!phone) return res.status(400).json({ error: "Phone number is required" });
    if (!base64) return res.status(400).json({ error: "Base64 document data is required" });
    if (!filename) return res.status(400).json({ error: "Filename is required" });

    // Clean base64 data if it includes a data URI scheme
    let cleanBase64 = base64;
    if (base64.includes("base64,")) {
      cleanBase64 = base64.split("base64,")[1];
    }

    const result = await sendWhatsappDocument(phone, cleanBase64, filename, caption);
    res.json(result);
  } catch (error: any) {
    console.error("Error sending WhatsApp document:", error.message);
    res.status(500).json({ error: error.message });
  }
});

export default router;
