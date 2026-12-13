import { spawn, ChildProcess } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import chokidar from "chokidar";
import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

// ─────────────────────────────────────────────────────────────────────────
// Voluson EMR Relay
//
// Runs on a PC that sits on the SAME local network as the GE Voluson
// scanner — this is the missing piece for a cloud-hosted EMR (Railway, in
// this case). The EMR's own DICOM listener only exists inside the cloud
// container, and nothing on the hospital's physical network can ever reach
// an address that lives only inside that container. This relay is what a
// physical scanner on the hospital LAN can actually talk to: it runs the
// exact same DCMTK `storescp` reception approach the EMR's own listener
// uses (see packages/emr-backend/src/services/volusonDicomService.ts),
// then forwards each received file to the cloud EMR over plain HTTPS via
// the same POST /api/voluson/auto-import endpoint the "Import from Voluson
// USB / Folder" screen already uses — no backend changes were needed to
// support this.
// ─────────────────────────────────────────────────────────────────────────

// EMR_MODE=cloud sends scans to Zakatech EMR Cloud with a per-hospital device key (created by the hospital
// administrator under Scanner relay). Any other value keeps the original single-hospital EMR behaviour.
const CLOUD_MODE = process.env.EMR_MODE === "cloud";
const CLOUD_INGEST_URL = process.env.CLOUD_INGEST_URL;
const CLOUD_DEVICE_KEY = process.env.CLOUD_DEVICE_KEY;
const EMR_API_URL = process.env.EMR_API_URL?.replace(/\/+$/, "");
const RELAY_EMAIL = process.env.RELAY_EMAIL;
const RELAY_PASSWORD = process.env.RELAY_PASSWORD;
const AE_TITLE = process.env.AE_TITLE || "HORAMA_EMR";
const DICOM_PORT = Number(process.env.DICOM_PORT || 11112);
const INCOMING_DIR = process.env.INCOMING_DIR || path.join(os.tmpdir(), "voluson-relay-incoming");

let accessToken: string | null = null;
let refreshToken: string | null = null;

function requireConfig() {
  if (CLOUD_MODE) {
    const bad = [];
    if (!CLOUD_INGEST_URL || !/^https:\/\//.test(CLOUD_INGEST_URL)) bad.push("CLOUD_INGEST_URL (https)");
    if (!CLOUD_DEVICE_KEY || !/^zkd_[a-f0-9]{64}$/.test(CLOUD_DEVICE_KEY)) bad.push("CLOUD_DEVICE_KEY");
    if (bad.length > 0) {
      console.error(`[relay] Cloud mode is missing or has invalid: ${bad.join(", ")}.`);
      process.exit(1);
    }
    return;
  }
  const missing = [
    ["EMR_API_URL", EMR_API_URL],
    ["RELAY_EMAIL", RELAY_EMAIL],
    ["RELAY_PASSWORD", RELAY_PASSWORD],
  ].filter(([, v]) => !v).map(([k]) => k);

  if (missing.length > 0) {
    console.error(`[relay] Missing required config: ${missing.join(", ")}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

// The dedicated relay account only needs to be a role POST /voluson/auto-import
// already authorizes (RADIOLOGIST, LAB_SCIENTIST, DOCTOR, or ADMIN) — create one
// in the EMR's own staff management screen, it doesn't need any special setup.
async function login(): Promise<void> {
  const { data } = await axios.post(`${EMR_API_URL}/auth/login`, {
    email: RELAY_EMAIL,
    password: RELAY_PASSWORD,
  });
  accessToken = data.accessToken;
  refreshToken = data.refreshToken;
  console.log(`[relay] Logged in to EMR as ${data.user?.email || RELAY_EMAIL} (${data.user?.role || "unknown role"})`);
}

// /auth/refresh rotates the refresh token on every call (the old one is
// revoked server-side) — the new one must be kept, not just the access token,
// or the next refresh attempt will be rejected as invalid.
async function refreshAccessToken(): Promise<void> {
  const { data } = await axios.post(`${EMR_API_URL}/auth/refresh`, { refreshToken });
  accessToken = data.accessToken;
  refreshToken = data.refreshToken;
}

// Cloud mode: one HTTPS request per file. 201 = stored (matched or waiting for the radiologist);
// a duplicate is reported as stored too, so the local copy can be removed.
async function uploadScanToCloud(filePath: string): Promise<void> {
  const buffer = fs.readFileSync(filePath);
  const { data } = await axios.post(
    CLOUD_INGEST_URL as string,
    { filename: path.basename(filePath), data: buffer.toString("base64") },
    { headers: { "x-device-key": CLOUD_DEVICE_KEY as string, "content-type": "application/json" }, maxBodyLength: 40 * 1024 * 1024, timeout: 120000 }
  );
  if (data?.duplicate) console.log(`[relay]   (already received by the cloud — not stored twice)`);
  else console.log(`[relay]   ${data?.matched ? "matched to an imaging request" : "waiting in the radiologist's unmatched list"}`);
}

async function uploadScan(filePath: string): Promise<void> {
  if (CLOUD_MODE) return uploadScanToCloud(filePath);
  const buffer = fs.readFileSync(filePath);
  const base64Data = `data:application/dicom;base64,${buffer.toString("base64")}`;
  const filename = path.basename(filePath);

  const post = () =>
    axios.post(
      `${EMR_API_URL}/voluson/auto-import`,
      { base64Data, filename, caption: "GE Voluson Scan (via local relay)" },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

  try {
    await post();
  } catch (err: any) {
    if (err.response?.status !== 401) throw err;
    // Access token (and possibly the refresh token, if the relay was offline
    // for a while) has expired — try refreshing first, and only fall all the
    // way back to a fresh login if that itself fails.
    try {
      await refreshAccessToken();
    } catch {
      await login();
    }
    await post();
  }
}

async function handleIncomingFile(filePath: string): Promise<void> {
  const filename = path.basename(filePath);
  try {
    console.log(`[relay] New scan received: ${filename} — uploading to EMR...`);
    await uploadScan(filePath);
    console.log(`[relay] ✓ Uploaded ${filename}`);
  } catch (err: any) {
    console.error(`[relay] ✗ Failed to upload ${filename}:`, err.response?.data?.error || err.message);
    console.error(`[relay]   The file is being kept in ${INCOMING_DIR} so nothing is lost — investigate and re-run, or upload it manually via "Import from Voluson USB / Folder" in the EMR.`);
    return; // don't delete on failure — see message above
  }
  fs.unlink(filePath, () => {});
}

let storescpProcess: ChildProcess | null = null;

function startDicomListener(): void {
  fs.mkdirSync(INCOMING_DIR, { recursive: true });

  const proc = spawn("storescp", [
    "--aetitle", AE_TITLE,
    "--output-directory", INCOMING_DIR,
    "--promiscuous",
    String(DICOM_PORT),
  ]);
  storescpProcess = proc;

  proc.on("spawn", () => {
    console.log(`[relay] DICOM listener active on port ${DICOM_PORT} (AE Title: ${AE_TITLE})`);
    console.log(`[relay] Point the Voluson's DICOM Store destination at THIS PC's own IP address (check with ipconfig / ifconfig), port ${DICOM_PORT}.`);

    const watcher = chokidar.watch(INCOMING_DIR, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 100 },
    });
    watcher.on("add", (filePath) => { handleIncomingFile(filePath); });
  });

  proc.stderr?.on("data", (chunk) => {
    console.log(`[storescp] ${chunk.toString().trim()}`);
  });

  proc.on("error", (err: any) => {
    if (err.code === "ENOENT") {
      console.error("[relay] storescp not found on PATH — install DCMTK (https://dcmtk.org) and ensure storescp is reachable from a terminal, then restart the relay. See README.md.");
    } else {
      console.error("[relay] Failed to start storescp:", err.message);
    }
    process.exit(1);
  });

  proc.on("exit", (code) => {
    storescpProcess = null;
    console.error(`[relay] storescp exited unexpectedly (code ${code}) — the relay can no longer receive scans. Restart the relay.`);
    process.exit(1);
  });

  process.once("exit", () => { storescpProcess?.kill(); });
}

// Files that failed to upload stay in INCOMING_DIR; in cloud mode they are retried every 5 minutes.
function retryKeptFiles(): void {
  for (const name of fs.readdirSync(INCOMING_DIR)) {
    const filePath = path.join(INCOMING_DIR, name);
    if (fs.statSync(filePath).isFile()) handleIncomingFile(filePath);
  }
}

async function main() {
  requireConfig();
  if (CLOUD_MODE) console.log(`[relay] Cloud mode: sending scans to ${CLOUD_INGEST_URL}`);
  else await login();
  startDicomListener();
  if (CLOUD_MODE) setInterval(retryKeptFiles, 5 * 60 * 1000).unref();
}

main().catch((err) => {
  console.error("[relay] Fatal startup error:", err.response?.data?.error || err.message);
  process.exit(1);
});
