import { Router, Response } from "express";
import { AuthRequest, authenticate, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import os from "os";
import {
  getReceivedVolusonScans,
  registerVolusonScan,
  parseVolusonDicomHeader,
  isDicomListenerActive
} from "../services/volusonDicomService";
import { uploadToDrive } from "../services/driveService";

const router = Router();
router.use(authenticate);

// Helper to resolve local network IP address
function getLocalNetworkIp(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "127.0.0.1";
}

// GET /api/voluson/config — Get DICOM connection settings for GE Voluson Setup
router.get("/config", async (req: AuthRequest, res: Response) => {
  const localIp = getLocalNetworkIp();
  const listenerActive = isDicomListenerActive();
  res.json({
    aeTitle: "HORAMA_EMR",
    port: 11112,
    ipAddress: localIp,
    scannerModel: "GE Voluson Series (E8 / S8 / S10 / S6 / P8 / X300 / Signature)",
    supportedServices: listenerActive
      ? ["DICOM C-STORE SCP (Image Push)", "DICOM Verification (C-ECHO)"]
      : [],
    listenerActive,
    status: listenerActive ? "ACTIVE" : "INACTIVE",
  });
});

// GET /api/voluson/received-scans — List recently transmitted DICOM scans
router.get("/received-scans", async (req: AuthRequest, res: Response) => {
  const scans = getReceivedVolusonScans();
  res.json({ scans });
});

// POST /api/voluson/auto-import — Direct DICOM / image upload from Voluson USB or Network Drive
router.post("/auto-import", authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { base64Data, filename, patientHospitalNumber, accessionNumber, caption } = req.body;
    if (!base64Data) {
      return res.status(400).json({ error: "base64Data is required" });
    }

    const nameToUse = filename || `voluson_scan_${Date.now()}.${base64Data.includes("dicom") || (filename || "").toLowerCase().endsWith(".dcm") ? "dcm" : "png"}`;
    const mimeType = nameToUse.toLowerCase().endsWith(".dcm") ? "application/dicom" : "image/png";

    let fileUrl = "";
    try {
      fileUrl = await uploadToDrive(base64Data, mimeType, nameToUse);
    } catch (e: any) {
      console.warn("[Voluson Import] Drive upload fallback to data URI:", e.message);
      fileUrl = base64Data.startsWith("data:") ? base64Data : `data:${mimeType};base64,${base64Data}`;
    }

    const scan = await registerVolusonScan({
      filename: nameToUse,
      fileUrl,
      base64Data,
      patientHospitalNumber,
      accessionNumber,
      caption: caption || "GE Voluson Ultrasound Scan",
    });

    res.json({ ok: true, message: "Voluson DICOM scan imported & matched successfully!", scan });
  } catch (error: any) {
    console.error("Error importing Voluson DICOM scan:", error);
    res.status(500).json({ error: error.message || "Failed to import Voluson scan" });
  }
});

export default router;
