import { dicomConfig } from "../lib/integrationConfig";
import prisma from "../lib/prisma";
import { contentHash, externaliseImageUrl } from "../lib/inlineImages";
import { Prisma } from "@prisma/client";
import { spawn, ChildProcess } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import chokidar, { FSWatcher } from "chokidar";
import dcmjs from "dcmjs";
import { uploadToDrive } from "./driveService";

export interface VolusonBiometrics {
  bpd?: string; // Biparietal Diameter (mm)
  fl?: string;  // Femur Length (mm)
  ac?: string;  // Abdominal Circumference (mm)
  hc?: string;  // Head Circumference (mm)
  edd?: string; // Estimated Date of Delivery
  ga?: string;  // Gestational Age (weeks)
  afi?: string; // Amniotic Fluid Index (cm)
  efw?: string; // Estimated Fetal Weight (g)
}

export interface VolusonDicomScan {
  id: string;
  patientHospitalNumber?: string;
  patientName?: string;
  accessionNumber?: string;
  modality: string;
  filename: string;
  fileUrl: string;
  isDicom: boolean;
  biometrics?: VolusonBiometrics;
  receivedAt: string;
  matchedInvestigationId?: string;
}

// Scans live in the voluson_scans table (not server memory) so the feed survives
// redeploys. The list shows the newest FEED_SIZE; only the newest MAX_KEPT_SCANS
// are kept, so the table can't grow without bound.
const FEED_SIZE = 50;
const MAX_KEPT_SCANS = 200;

function toScan(row: {
  id: string;
  patientHospitalNumber: string | null;
  patientName: string | null;
  accessionNumber: string | null;
  modality: string;
  filename: string;
  fileUrl: string;
  isDicom: boolean;
  biometrics: unknown;
  matchedInvestigationId: string | null;
  receivedAt: Date;
}): VolusonDicomScan {
  return {
    id: row.id,
    patientHospitalNumber: row.patientHospitalNumber ?? undefined,
    patientName: row.patientName ?? undefined,
    accessionNumber: row.accessionNumber ?? undefined,
    modality: row.modality,
    filename: row.filename,
    fileUrl: row.fileUrl,
    isDicom: row.isDicom,
    biometrics: (row.biometrics as VolusonBiometrics | null) ?? undefined,
    receivedAt: row.receivedAt.toISOString(),
    matchedInvestigationId: row.matchedInvestigationId ?? undefined,
  };
}

async function pruneOldScans(): Promise<void> {
  const newest = await prisma.volusonScan.findMany({
    orderBy: { receivedAt: "desc" },
    take: MAX_KEPT_SCANS,
    select: { id: true },
  });
  if (newest.length < MAX_KEPT_SCANS) return;
  await prisma.volusonScan.deleteMany({ where: { id: { notIn: newest.map((s) => s.id) } } });
}

/**
 * Detect a real DICOM Part 10 file by its actual magic bytes ("DICM" at
 * offset 128, after the 128-byte preamble) rather than trusting the
 * filename. storescp writes files named by SOP Instance UID with no
 * extension at all — a relay simply forwarding path.basename() (see
 * packages/voluson-relay/src/index.ts) sends exactly that extension-less
 * name, so a filename.endsWith(".dcm") check silently misclassifies every
 * scan that arrives via the relay as a non-DICOM file. Returns undefined
 * when there's no base64Data to sniff, so callers can fall back to the
 * filename check for the one path (the backend's own internal storescp
 * watcher) that doesn't pass base64Data but always names the file .dcm itself.
 */
export function isDicomByContent(base64Data?: string): boolean | undefined {
  if (!base64Data) return undefined;
  try {
    const raw = Buffer.from(base64Data.replace(/^data:[\w/+.-]+;base64,/, ""), "base64");
    if (raw.length < 132) return false;
    return raw.toString("ascii", 128, 132) === "DICM";
  } catch {
    return undefined;
  }
}

/**
 * Fallback parser: regex-matches plausible biometric/ID text directly out of
 * raw file bytes. Kept as a last-resort layer for manually-imported files
 * (JPEG/PNG stills, or DICOM files whose real tags parseDicomTags() below
 * can't make sense of) — real DICOM tag parsing (used for network-received
 * files) is far more reliable and should be preferred wherever available.
 */
export function parseVolusonDicomHeader(base64Data: string, filename: string): {
  patientHospitalNumber?: string;
  patientName?: string;
  accessionNumber?: string;
  biometrics: VolusonBiometrics;
} {
  const biometrics: VolusonBiometrics = {};
  let patientHospitalNumber: string | undefined;
  let patientName: string | undefined;
  let accessionNumber: string | undefined;

  try {
    const rawData = Buffer.from(base64Data.replace(/^data:\w+\/\w+;base64,/, ""), "base64");
    const textStr = rawData.toString("ascii", 0, Math.min(rawData.length, 4096));

    // Match GE Voluson OB/GYN Biometric Text Tags if present in DICOM SR or Header
    const bpdMatch = textStr.match(/BPD[:\s=]+([0-9.]+)\s*mm/i);
    if (bpdMatch) biometrics.bpd = `${bpdMatch[1]} mm`;

    const flMatch = textStr.match(/FL[:\s=]+([0-9.]+)\s*mm/i);
    if (flMatch) biometrics.fl = `${flMatch[1]} mm`;

    const acMatch = textStr.match(/AC[:\s=]+([0-9.]+)\s*mm/i);
    if (acMatch) biometrics.ac = `${acMatch[1]} mm`;

    const hcMatch = textStr.match(/HC[:\s=]+([0-9.]+)\s*mm/i);
    if (hcMatch) biometrics.hc = `${hcMatch[1]} mm`;

    const eddMatch = textStr.match(/EDD[:\s=]+([0-9\/-]+)/i);
    if (eddMatch) biometrics.edd = eddMatch[1];

    const gaMatch = textStr.match(/GA[:\s=]+([0-9.w+d]+)/i);
    if (gaMatch) biometrics.ga = gaMatch[1];

    const afiMatch = textStr.match(/AFI[:\s=]+([0-9.]+)\s*cm/i);
    if (afiMatch) biometrics.afi = `${afiMatch[1]} cm`;

    // Match Hospital Number e.g. HSH-2026-0012
    const hospNumMatch = textStr.match(/HSH-[0-9]{4}-[0-9]{4}/i) || textStr.match(/PAT[0-9]+/i);
    if (hospNumMatch) patientHospitalNumber = hospNumMatch[0].toUpperCase();

    // Match Accession / Invoice No e.g. INV-1002
    const accMatch = textStr.match(/INV-[0-9]+/i);
    if (accMatch) accessionNumber = accMatch[0].toUpperCase();

  } catch (err) {
    console.error("[Voluson DICOM Parser] Header extraction warning:", err);
  }

  return { patientHospitalNumber, patientName, accessionNumber, biometrics };
}

// Shared by the auto-match path below and the manual "Assign to Patient" flow
// (attachVolusonScanToInvestigation) — appends one scan as an image entry on
// an investigation's resultData, the same shape either way.
async function attachImageToInvestigationRecord(
  investigationId: string,
  image: { fileUrl: string; filename: string; isDicom: boolean; caption: string; biometrics: VolusonBiometrics }
): Promise<void> {
  const inv = await prisma.investigation.findUniqueOrThrow({ where: { id: investigationId } });
  const existingData: any = inv.resultData || {};
  const existingImages = Array.isArray(existingData.images) ? existingData.images : [];

  // Kept out of resultData when inline (lib/inlineImages); contentHash still lets
  // unassignVolusonScan find this entry for the feed's scan.
  const stored = await externaliseImageUrl(investigationId, image.fileUrl, image.isDicom ? "application/dicom" : "image/png");
  const newImageEntry = {
    id: `voluson_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
    url: stored.url,
    ...(stored.contentHash ? { contentHash: stored.contentHash } : {}),
    name: image.filename,
    caption: image.caption,
    mimeType: image.isDicom ? "application/dicom" : "image/png",
    isDicom: image.isDicom,
    uploadedAt: new Date().toISOString(),
    biometrics: image.biometrics,
  };

  await prisma.investigation.update({
    where: { id: investigationId },
    data: {
      resultData: {
        ...existingData,
        images: [...existingImages, newImageEntry],
        volusonBiometrics: {
          ...(existingData.volusonBiometrics || {}),
          ...image.biometrics,
        },
      },
    },
  });
}

/**
 * Register incoming scan from GE Voluson scanner and auto-match to pending investigation
 */
export async function registerVolusonScan(scanItem: {
  filename: string;
  fileUrl: string;
  base64Data?: string;
  patientHospitalNumber?: string;
  accessionNumber?: string;
  caption?: string;
  biometrics?: VolusonBiometrics;
}): Promise<VolusonDicomScan> {
  const parsed = scanItem.base64Data
    ? parseVolusonDicomHeader(scanItem.base64Data, scanItem.filename)
    : { biometrics: {} as VolusonBiometrics };

  // Real DICOM tag / SR-derived biometrics (network path) take priority over
  // the raw-bytes regex fallback (manual import path).
  const biometrics: VolusonBiometrics = { ...parsed.biometrics, ...scanItem.biometrics };

  const hospitalNum = scanItem.patientHospitalNumber || parsed.patientHospitalNumber;
  const accession = scanItem.accessionNumber || parsed.accessionNumber;
  const isDicom = isDicomByContent(scanItem.base64Data) ?? scanItem.filename.toLowerCase().endsWith(".dcm");

  let matchedInvestigationId: string | undefined;

  // Attempt auto-matching to pending Radiology / Ultrasound investigation in Prisma DB
  if (hospitalNum || accession) {
    try {
      const inv = await prisma.investigation.findFirst({
        where: {
          status: { in: ["PENDING", "PARTIAL"] },
          service: { category: { in: ["RADIOLOGY", "ULTRASOUND"] } },
          OR: [
            ...(hospitalNum ? [{ encounter: { patient: { hospitalNumber: hospitalNum } } }] : []),
            ...(accession ? [{ encounter: { invoice: { invoiceNo: accession } } }] : []),
          ],
        },
        include: { service: true },
      });

      if (inv) {
        matchedInvestigationId = inv.id;
        await attachImageToInvestigationRecord(inv.id, {
          fileUrl: scanItem.fileUrl,
          filename: scanItem.filename,
          isDicom,
          caption: scanItem.caption || `GE Voluson Scan (${inv.service?.name || "Ultrasound"})`,
          biometrics,
        });
      }
    } catch (err) {
      console.error("[Voluson Auto-Match] Error matching to investigation:", err);
    }
  }

  const row = await prisma.volusonScan.create({
    data: {
      patientHospitalNumber: hospitalNum,
      accessionNumber: accession,
      modality: "US",
      filename: scanItem.filename,
      fileUrl: scanItem.fileUrl,
      isDicom,
      biometrics: biometrics as Prisma.InputJsonValue,
      matchedInvestigationId,
    },
  });
  await pruneOldScans();

  return toScan(row);
}

/**
 * Manually attach a scan already sitting in the live feed (unmatched by the
 * automatic hospital-number/accession lookup above) to a specific
 * investigation — e.g. the scanner's Patient ID field wasn't filled in, or
 * didn't match the EMR's hospital number format. Mutates the in-memory scan
 * entry's matchedInvestigationId so the feed reflects the match immediately.
 */
export async function attachVolusonScanToInvestigation(scanId: string, investigationId: string): Promise<VolusonDicomScan> {
  const scan = await prisma.volusonScan.findUnique({ where: { id: scanId } });
  if (!scan) {
    throw new Error("Scan not found — it may have been cleared from the list.");
  }
  if (scan.matchedInvestigationId) {
    throw new Error("This scan is already assigned to an investigation.");
  }

  await attachImageToInvestigationRecord(investigationId, {
    fileUrl: scan.fileUrl,
    filename: scan.filename,
    isDicom: scan.isDicom,
    caption: "GE Voluson Scan (manually assigned)",
    biometrics: (scan.biometrics as VolusonBiometrics | null) || {},
  });

  const updated = await prisma.volusonScan.update({
    where: { id: scanId },
    data: { matchedInvestigationId: investigationId },
  });
  return toScan(updated);
}

/**
 * Put a scan that was just taken off an investigation back on the live feed as
 * unassigned, so it can be assigned to a patient again. If its feed row still
 * exists (matched by file URL) it just loses its match; otherwise — it was pruned
 * as one of the oldest — it's rebuilt from the removed image entry, which carries
 * everything the feed row needs.
 */
export async function restoreVolusonScanToFeed(image: {
  url: string;
  name?: string;
  isDicom?: boolean;
  biometrics?: VolusonBiometrics;
  uploadedAt?: string;
}): Promise<void> {
  const existing = await prisma.volusonScan.findFirst({ where: { fileUrl: image.url }, select: { id: true } });
  if (existing) {
    await prisma.volusonScan.update({ where: { id: existing.id }, data: { matchedInvestigationId: null } });
    return;
  }

  const filename = image.name || "scan.dcm";
  await prisma.volusonScan.create({
    data: {
      modality: "US",
      filename,
      fileUrl: image.url,
      isDicom: image.isDicom ?? filename.toLowerCase().endsWith(".dcm"),
      biometrics: (image.biometrics || {}) as Prisma.InputJsonValue,
      receivedAt: image.uploadedAt ? new Date(image.uploadedAt) : new Date(),
    },
  });
  await pruneOldScans();
}

/**
 * Take a scan off the investigation it was assigned to (whether auto-matched or
 * assigned by hand) and make it assignable again — e.g. it went to the wrong
 * patient. Removes the image entry from that investigation's resultData.images
 * and clears the feed entry's match.
 */
export async function unassignVolusonScan(scanId: string): Promise<VolusonDicomScan> {
  const scan = await prisma.volusonScan.findUnique({ where: { id: scanId } });
  if (!scan) {
    throw new Error("Scan not found — it may have been cleared from the list.");
  }
  const investigationId = scan.matchedInvestigationId;
  if (!investigationId) {
    throw new Error("This scan isn't assigned to a patient.");
  }

  const inv = await prisma.investigation.findUniqueOrThrow({ where: { id: investigationId } });
  const existingData: any = inv.resultData || {};
  const existingImages = Array.isArray(existingData.images) ? existingData.images : [];
  const scanHash = scan.fileUrl.startsWith("data:") ? contentHash(scan.fileUrl) : null;

  await prisma.investigation.update({
    where: { id: investigationId },
    data: {
      resultData: {
        ...existingData,
        images: existingImages.filter((img: any) => img.url !== scan.fileUrl && !(img.contentHash && img.contentHash === scanHash)),
      },
    },
  });

  const updated = await prisma.volusonScan.update({
    where: { id: scanId },
    data: { matchedInvestigationId: null },
  });
  return toScan(updated);
}

/**
 * The most recently received Voluson scans, newest first — what the Live Scanner
 * Feeds list shows. Stored in the database, so it survives redeploys.
 */
export async function getReceivedVolusonScans(): Promise<VolusonDicomScan[]> {
  const rows = await prisma.volusonScan.findMany({ orderBy: { receivedAt: "desc" }, take: FEED_SIZE });
  return rows.map(toScan);
}

// ─────────────────────────────────────────────────────────────────────────
// Real DICOM network reception
//
// Node has no mature DICOM Upper Layer Protocol (PS3.8) / DIMSE (PS3.7)
// implementation, and reimplementing that protocol from scratch is a large,
// high-risk undertaking. Instead we shell out to DCMTK's `storescp` — a
// free, open-source, spec-compliant DICOM Storage SCP used throughout
// healthcare IT — to actually negotiate associations and receive C-STORE
// (and C-ECHO/Verify) transfers, and just watch the directory it writes
// received files to. This is what makes the "Verify/Echo Test" step in the
// setup guide, and genuine network image push from the scanner, actually work.
//
// Requires the `dcmtk` package to be installed on the host (see
// Dockerfile.backend). If it isn't, this fails closed: no listener starts,
// nothing crashes, and the manual USB/folder import path keeps working.
// ─────────────────────────────────────────────────────────────────────────

const DICOM_INCOMING_DIR = path.join(os.tmpdir(), "voluson-dicom-incoming");

let storescpProcess: ChildProcess | null = null;
let watcher: FSWatcher | null = null;
let listenerActive = false;

export function isDicomListenerActive(): boolean {
  return listenerActive;
}

const SR_BIOMETRIC_LABELS: Record<string, keyof VolusonBiometrics> = {
  "biparietal diameter": "bpd",
  "femur length": "fl",
  "abdominal circumference": "ac",
  "head circumference": "hc",
  "amniotic fluid index": "afi",
  "estimated fetal weight": "efw",
  "gestational age": "ga",
};

// Best-effort: GE's exact private-tag layout for OB/GYN measurements isn't
// publicly documented, but when a scanner sends its measurements as a
// standard DICOM Structured Report, this walks the content tree looking for
// recognizable measurement labels. Silently yields nothing if the report
// shape doesn't match — callers should treat these as "if we found them",
// not a guarantee.
function walkSrContentForBiometrics(items: any[], out: VolusonBiometrics) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    try {
      const label = String(item?.ConceptNameCodeSequence?.CodeMeaning || "").toLowerCase();
      const measured = item?.MeasuredValueSequence;
      if (label && measured?.NumericValue !== undefined) {
        for (const [needle, field] of Object.entries(SR_BIOMETRIC_LABELS)) {
          if (label.includes(needle)) {
            const unit = measured?.MeasurementUnitsCodeSequence?.CodeValue || "";
            out[field] = `${measured.NumericValue}${unit ? ` ${unit}` : ""}`;
          }
        }
      }
      if (Array.isArray(item?.ContentSequence)) {
        walkSrContentForBiometrics(item.ContentSequence, out);
      }
    } catch {
      // One malformed SR content item shouldn't abort extraction of the rest.
    }
  }
}

/**
 * Extract identification tags (+ best-effort SR biometrics) from a real
 * DICOM Part10 file using proper tag parsing, rather than the raw-bytes
 * regex fallback — this is what makes patient/investigation auto-matching
 * trustworthy for network-received scans.
 */
function parseDicomTags(buffer: Buffer): {
  patientHospitalNumber?: string;
  accessionNumber?: string;
  modality?: string;
  biometrics: VolusonBiometrics;
} {
  const biometrics: VolusonBiometrics = {};
  try {
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    const dicomData = (dcmjs as any).data.DicomMessage.readFile(arrayBuffer);
    const dataset = (dcmjs as any).data.DicomMetaDictionary.naturalizeDataset(dicomData.dict);

    if (dataset.Modality === "SR" && dataset.ContentSequence) {
      walkSrContentForBiometrics(dataset.ContentSequence, biometrics);
    }

    return {
      patientHospitalNumber: dataset.PatientID || undefined,
      accessionNumber: dataset.AccessionNumber || undefined,
      modality: dataset.Modality || undefined,
      biometrics,
    };
  } catch (err: any) {
    console.error("[GE Voluson DICOM Listener] Failed to parse DICOM tags, file may not be valid Part10 DICOM:", err.message);
    return { biometrics };
  }
}

async function handleIncomingDicomFile(filePath: string) {
  try {
    const buffer = fs.readFileSync(filePath);
    const parsed = parseDicomTags(buffer);
    const baseName = path.basename(filePath);
    const filename = baseName.toLowerCase().endsWith(".dcm") ? baseName : `${baseName}.dcm`;
    const base64Data = buffer.toString("base64");

    let fileUrl: string;
    try {
      fileUrl = await uploadToDrive(base64Data, "application/dicom", filename, { private: true });
    } catch (e: any) {
      console.warn("[GE Voluson DICOM Listener] Drive upload fallback to data URI:", e.message);
      fileUrl = `data:application/dicom;base64,${base64Data}`;
    }

    const scan = await registerVolusonScan({
      filename,
      fileUrl,
      patientHospitalNumber: parsed.patientHospitalNumber,
      accessionNumber: parsed.accessionNumber,
      biometrics: parsed.biometrics,
      caption: `GE Voluson Scan (network) — ${parsed.modality || "US"}`,
    });

    console.log(
      `[GE Voluson DICOM Listener] Registered ${filename} — patient ${parsed.patientHospitalNumber || "unmatched"}` +
      (scan.matchedInvestigationId ? ` (matched investigation ${scan.matchedInvestigationId})` : " (no matching pending investigation found)")
    );
  } catch (err: any) {
    console.error(`[GE Voluson DICOM Listener] Failed to process incoming file ${filePath}:`, err.message);
  } finally {
    fs.unlink(filePath, () => {});
  }
}

/**
 * Start the real DICOM Storage SCP (via DCMTK's storescp) and watch its
 * output directory for received files. Safe to call even if DCMTK isn't
 * installed — logs a clear warning and leaves the manual import path as the
 * only way to bring scans in, rather than crashing the backend.
 */
export function startVolusonDicomServer() {
  const { aeTitle, port } = dicomConfig();
  if (storescpProcess) return;

  try {
    fs.mkdirSync(DICOM_INCOMING_DIR, { recursive: true });
  } catch (err: any) {
    console.error(`[GE Voluson DICOM Listener] Could not create incoming directory:`, err.message);
    return;
  }

  const proc = spawn("storescp", [
    "--aetitle", aeTitle,
    "--output-directory", DICOM_INCOMING_DIR,
    "--promiscuous", // accept any standard Storage SOP class, not just DCMTK's default list
    String(port),
  ]);
  storescpProcess = proc;

  proc.on("spawn", () => {
    listenerActive = true;
    console.log(`📡 [GE Voluson DICOM Listener] storescp listening on TCP port ${port} (AE Title: ${aeTitle})`);

    watcher = chokidar.watch(DICOM_INCOMING_DIR, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 100 },
    });
    watcher.on("add", (filePath) => { handleIncomingDicomFile(filePath); });
  });

  proc.stderr?.on("data", (chunk) => {
    console.log(`[storescp] ${chunk.toString().trim()}`);
  });

  proc.on("error", (err: any) => {
    listenerActive = false;
    if (err.code === "ENOENT") {
      console.error(
        "[GE Voluson DICOM Listener] storescp (DCMTK) is not installed on this host — network DICOM " +
        "reception is disabled. Manual import via the EMR's \"Import from Voluson USB / Folder\" screen still works."
      );
    } else {
      console.error(`[GE Voluson DICOM Listener] Failed to start storescp:`, err.message);
    }
  });

  proc.on("exit", (code) => {
    listenerActive = false;
    storescpProcess = null;
    if (watcher) { watcher.close(); watcher = null; }
    if (code !== null) {
      console.error(`[GE Voluson DICOM Listener] storescp exited unexpectedly (code ${code}) — network DICOM reception is now disabled until the backend restarts.`);
    }
  });

  process.once("exit", () => { storescpProcess?.kill(); });
}
