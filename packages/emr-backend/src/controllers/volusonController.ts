import { dicomConfig } from "../lib/integrationConfig";
import { Router, Response } from "express";
import { AuthRequest, authenticate, authorize } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";
import os from "os";
import {
  getReceivedVolusonScans,
  registerVolusonScan,
  parseVolusonDicomHeader,
  isDicomListenerActive,
  attachVolusonScanToInvestigation,
  unassignVolusonScan,
  isDicomByContent
} from "../services/volusonDicomService";
import { uploadToDrive } from "../services/driveService";

const router = Router();
router.use(authenticate);

// Helper to resolve local network IP address — only meaningful when this
// process is actually running on the same LAN as the scanner. On a cloud
// deployment this returns the container's own private/internal interface
// address, which looks like a normal LAN IP but is unreachable from
// anywhere outside that container — see isCloudDeployment() below.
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

// Railway (and most PaaS hosts) inject these into every deployment; their
// absence is how a genuine on-prem/local run is told apart from the cloud
// one. Without this check, GET /config confidently handed out the cloud
// container's own internal network address as if a physical scanner on the
// hospital's LAN could reach it — it never could, since that address only
// exists inside Railway's private network.
function isCloudDeployment(): boolean {
  return !!(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PROJECT_ID);
}

// GET /api/voluson/config — Get DICOM connection settings for GE Voluson Setup
router.get("/config", async (req: AuthRequest, res: Response) => {
  const cloud = isCloudDeployment();
  const localIp = getLocalNetworkIp();
  const listenerActive = isDicomListenerActive();
  res.json({
    ...dicomConfig(),
    // Not a usable destination for the scanner when running in the cloud —
    // included only for diagnostics, never meant to be copied into the
    // scanner's console in that case.
    ipAddress: cloud ? null : localIp,
    deploymentMode: cloud ? "cloud" : "local",
    relayRequired: cloud,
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
  try {
    const scans = await getReceivedVolusonScans();
    res.json({ scans });
  } catch (error: any) {
    console.error("Error loading received Voluson scans:", error);
    res.status(500).json({ error: error.message || "Failed to load received scans" });
  }
});

// PATCH /api/voluson/received-scans/:id/assign — manually attach a live-feed
// scan that the automatic hospital-number/accession lookup couldn't match to
// a specific investigation (e.g. the scanner's Patient ID field was left
// blank or didn't match the EMR's hospital number format).
router.patch(
  "/received-scans/:id/assign",
  authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const { investigationId } = req.body;
      if (!investigationId) return res.status(400).json({ error: "investigationId is required" });
      const scan = await attachVolusonScanToInvestigation(req.params.id as string, investigationId);
      return res.json({ ok: true, scan });
    } catch (error: any) {
      return res.status(400).json({ error: error.message || "Failed to assign scan" });
    }
  }
);

// PATCH /api/voluson/received-scans/assign-bulk — same as above but for
// selecting several live-feed scans at once and assigning them all to the
// same patient/investigation in one action (e.g. a full exam's worth of
// frames that all came in unmatched). Scans are attached one at a time,
// sequentially — attachVolusonScanToInvestigation does a read-then-write of
// the investigation's resultData.images array, so firing these in parallel
// against the same investigation would race and silently drop entries.
router.patch(
  "/received-scans/assign-bulk",
  authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const { scanIds, investigationId } = req.body;
      if (!Array.isArray(scanIds) || scanIds.length === 0) {
        return res.status(400).json({ error: "scanIds must be a non-empty array" });
      }
      if (!investigationId) return res.status(400).json({ error: "investigationId is required" });

      const results: { scanId: string; ok: boolean; error?: string }[] = [];
      for (const scanId of scanIds) {
        try {
          await attachVolusonScanToInvestigation(scanId, investigationId);
          results.push({ scanId, ok: true });
        } catch (error: any) {
          results.push({ scanId, ok: false, error: error.message || "Failed to assign scan" });
        }
      }

      const failedCount = results.filter((r) => !r.ok).length;
      return res.json({ ok: failedCount === 0, assignedCount: results.length - failedCount, failedCount, results });
    } catch (error: any) {
      return res.status(400).json({ error: error.message || "Failed to assign scans" });
    }
  }
);

// PATCH /api/voluson/received-scans/:id/unassign — take a scan off the patient it
// was assigned to (auto-matched or manual) and make it assignable again.
router.patch(
  "/received-scans/:id/unassign",
  authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const scan = await unassignVolusonScan(req.params.id as string);
      return res.json({ ok: true, scan });
    } catch (error: any) {
      return res.status(400).json({ error: error.message || "Failed to unassign scan" });
    }
  }
);

// POST /api/voluson/auto-import — Direct DICOM / image upload from Voluson USB or Network Drive
router.post("/auto-import", authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { base64Data, filename, patientHospitalNumber, accessionNumber, caption } = req.body;
    if (!base64Data) {
      return res.status(400).json({ error: "base64Data is required" });
    }

    // storescp (used by both the backend's own listener and the local relay)
    // names files by SOP Instance UID with no extension at all, so a filename
    // sent as-is here often carries no ".dcm" to key off — sniff the actual
    // magic bytes instead of trusting the name, and only fall back to the
    // filename's own extension when there's nothing to sniff (shouldn't
    // happen here since base64Data is required above, but keeps this in
    // sync with registerVolusonScan's own fallback).
    const rawName = filename || `voluson_scan_${Date.now()}`;
    const isDicom = isDicomByContent(base64Data) ?? rawName.toLowerCase().endsWith(".dcm");
    const nameToUse = rawName.toLowerCase().endsWith(".dcm") || rawName.toLowerCase().endsWith(".png")
      ? rawName
      : `${rawName}.${isDicom ? "dcm" : "png"}`;
    const mimeType = isDicom ? "application/dicom" : "image/png";

    let fileUrl = "";
    try {
      fileUrl = await uploadToDrive(base64Data, mimeType, nameToUse, { private: true });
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
