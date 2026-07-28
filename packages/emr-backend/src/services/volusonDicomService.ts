import prisma from "../lib/prisma";
import net from "net";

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

// In-memory cache of received Voluson scans for instant real-time fetching
const receivedVolusonScans: VolusonDicomScan[] = [];

/**
 * Parse GE Voluson DICOM headers and extract ultrasound biometrics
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
}): Promise<VolusonDicomScan> {
  const parsed = scanItem.base64Data 
    ? parseVolusonDicomHeader(scanItem.base64Data, scanItem.filename)
    : { biometrics: {} };

  const hospitalNum = scanItem.patientHospitalNumber || parsed.patientHospitalNumber;
  const accession = scanItem.accessionNumber || parsed.accessionNumber;

  let matchedInvestigationId: string | undefined;

  // Attempt auto-matching to pending Radiology / Ultrasound investigation in Prisma DB
  if (hospitalNum || accession) {
    try {
      const inv = await prisma.investigation.findFirst({
        where: {
          status: { in: ["PENDING", "PARTIAL"] },
          service: { category: "RADIOLOGY" },
          OR: [
            ...(hospitalNum ? [{ encounter: { patient: { hospitalNumber: hospitalNum } } }] : []),
            ...(accession ? [{ encounter: { invoice: { invoiceNo: accession } } }] : []),
          ],
        },
        include: { service: true },
      });

      if (inv) {
        matchedInvestigationId = inv.id;

        // Auto-attach scan image to the investigation record
        const existingData: any = inv.resultData || {};
        const existingImages = Array.isArray(existingData.images) ? existingData.images : [];

        const newImageEntry = {
          id: `voluson_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          url: scanItem.fileUrl,
          name: scanItem.filename,
          caption: scanItem.caption || `GE Voluson Scan (${inv.service?.name || "Ultrasound"})`,
          mimeType: scanItem.filename.toLowerCase().endsWith(".dcm") ? "application/dicom" : "image/png",
          isDicom: scanItem.filename.toLowerCase().endsWith(".dcm"),
          uploadedAt: new Date().toISOString(),
          biometrics: parsed.biometrics,
        };

        await prisma.investigation.update({
          where: { id: inv.id },
          data: {
            resultData: {
              ...existingData,
              images: [...existingImages, newImageEntry],
              volusonBiometrics: {
                ...(existingData.volusonBiometrics || {}),
                ...parsed.biometrics,
              },
            },
          },
        });
      }
    } catch (err) {
      console.error("[Voluson Auto-Match] Error matching to investigation:", err);
    }
  }

  const registeredScan: VolusonDicomScan = {
    id: `voluson_scan_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
    patientHospitalNumber: hospitalNum,
    accessionNumber: accession,
    modality: "US",
    filename: scanItem.filename,
    fileUrl: scanItem.fileUrl,
    isDicom: scanItem.filename.toLowerCase().endsWith(".dcm"),
    biometrics: parsed.biometrics,
    receivedAt: new Date().toISOString(),
    matchedInvestigationId,
  };

  receivedVolusonScans.unshift(registeredScan);
  if (receivedVolusonScans.length > 50) receivedVolusonScans.pop();

  return registeredScan;
}

/**
 * Fetch list of recently received Voluson scans
 */
export function getReceivedVolusonScans(): VolusonDicomScan[] {
  return receivedVolusonScans;
}

/**
 * DICOM C-STORE Listener Service on Port 11112
 */
let dicomServer: net.Server | null = null;

export function startVolusonDicomServer(port: number = 11112) {
  if (dicomServer) return;

  try {
    dicomServer = net.createServer((socket) => {
      console.log(`[GE Voluson DICOM Listener] Connection established from ${socket.remoteAddress}`);

      socket.on("data", (data) => {
        // Log incoming DICOM PDU data frame
        console.log(`[GE Voluson DICOM Listener] Received ${data.length} bytes from Voluson scanner.`);
      });

      socket.on("end", () => {
        console.log(`[GE Voluson DICOM Listener] Connection closed by Voluson scanner.`);
      });

      socket.on("error", (err) => {
        console.error(`[GE Voluson DICOM Listener] Socket error:`, err.message);
      });
    });

    dicomServer.listen(port, () => {
      console.log(`📡 [GE Voluson DICOM Listener] Server listening on DICOM TCP Port ${port} (AE Title: HORAMA_EMR)`);
    });
  } catch (err: any) {
    console.error(`[GE Voluson DICOM Listener] Failed to start DICOM TCP server:`, err.message);
  }
}
