// Thumbprint capture for consent forms from the two readers Horama owns, through each maker's
// own program on the consent computer (owner request, 20 Dec 2026):
//
//  • SecuGen Hamster Pro 20 (HU20) — SecuGen WebAPI client (webapi.secugen.com). The page POSTs to
//    https://localhost:8443/SGIFPCapture (8000 is the documented default; both are tried) and gets a
//    JSON reply with ErrorCode (0 = success) and BMPBase64, the fingerprint as a BMP.
//    Without a domain licence key the WebAPI works for 60 days; put the key, if bought, in
//    NEXT_PUBLIC_SECUGEN_LICENSE.
//  • DigitalPersona U.are.U 4500 — HID Authentication Device Client (formerly "Lite Client").
//    The page talks to it through HID's WebSdk script (MIT, public/vendor/digitalpersona) on the
//    "fingerprints" channel: EnumerateDevices, StartAcquisition as a PNG, a Completed notification
//    with the sample, StopAcquisition — the same messages as HID's @digitalpersona/devices.
//
// captureThumbprint() uses whichever reader answers, trying the one that worked last time first.
// The result is a data URL (image/bmp or image/png), which the consent API seals with AES-GCM.

export type ScannerKind = "SECUGEN" | "DIGITALPERSONA";
export const SCANNER_NAMES: Record<ScannerKind, string> = { SECUGEN: "SecuGen Hamster Pro 20", DIGITALPERSONA: "DigitalPersona U.are.U 4500" };

export interface Capture { dataUrl: string; scanner: ScannerKind; quality?: number | null }

/** No reader of this make answered: its program isn't installed or running, or it isn't plugged in. */
export class ScannerUnavailable extends Error {
  readonly unavailable = true;
  constructor(message: string) { super(message); this.name = "ScannerUnavailable"; }
}

const SECUGEN_PORTS = [8443, 8000];
const SECUGEN_ERRORS: Record<number, string> = {
  1: "SecuGen reader driver error — reinstall the SecuGen driver",
  2: "SecuGen reader not set up correctly — reinstall the SecuGen driver",
  3: "SecuGen reader not set up correctly — reinstall the SecuGen driver",
  53: "SecuGen reader connection dropped — unplug it and plug it back in",
  54: "No thumb was placed on the SecuGen reader in time. Try again.",
  55: "SecuGen program is running but no reader is plugged in",
  57: "SecuGen reader returned a bad image. Clean the glass and try again.",
  59: "SecuGen reader is busy — close other programs using it and try again",
  61: "This SecuGen reader model isn't supported by the installed WebAPI",
  10001: "SecuGen WebAPI licence error",
  10002: "SecuGen WebAPI licence is not for this web address",
  10003: "SecuGen WebAPI licence has expired (or the 60-day trial ended)",
  10004: "SecuGen WebAPI licence has expired (or the 60-day trial ended)",
};

/** SecuGen WebAPI: one request that waits for the thumb. */
/** How long a SecuGen request must stay open before we take it as "waiting for a thumb": a missing program fails at once. */
export const SECUGEN_WAITING_MS = 800;

export async function captureSecuGen(opts: { timeoutMs?: number; license?: string; fetchImpl?: typeof fetch; onReady?: () => void } = {}): Promise<Capture> {
  const f = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10000;
  const body = new URLSearchParams({ Timeout: String(timeoutMs), Quality: "50", licstr: opts.license ?? "", templateFormat: "ISO", imageWSQRate: "0" }).toString();
  let reply: any = null;
  for (const port of SECUGEN_PORTS) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs + 5000) : null;
    // The WebAPI holds the request open while it waits for the thumb, so only then say "place it now".
    const waiting = opts.onReady ? setTimeout(opts.onReady, SECUGEN_WAITING_MS) : null;
    try {
      const res = await f(`https://localhost:${port}/SGIFPCapture`, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: controller?.signal,
      });
      if (!res.ok) continue;
      reply = await res.json();
      break;
    } catch {
      // Nothing listening on this port (or its certificate isn't trusted): try the next.
    } finally {
      if (timer) clearTimeout(timer);
      if (waiting) clearTimeout(waiting);
    }
  }
  if (!reply) throw new ScannerUnavailable("SecuGen WebAPI program not found");
  const code = Number(reply.ErrorCode);
  if (code === 55 || code === 1 || code === 2 || code === 3) throw new ScannerUnavailable(SECUGEN_ERRORS[code]);
  if (code !== 0) throw new Error(SECUGEN_ERRORS[code] ?? `SecuGen reader error ${code}`);
  const bmp = String(reply.BMPBase64 || "").replace(/\s+/g, "");
  if (!bmp) throw new Error("The SecuGen reader returned no image");
  return { dataUrl: `data:image/bmp;base64,${bmp}`, scanner: "SECUGEN", quality: reply.ImageQuality ?? null };
}

// ── DigitalPersona ─────────────────────────────────────────────────────────────
const DP_SCRIPT = "/vendor/digitalpersona/websdk.client.min.js";
const ANY_DEVICE = "00000000-0000-0000-0000-000000000000";

/** base64url ⇄ text and base64, as WebSdk messages are base64url-encoded UTF-8 JSON. */
export function base64UrlToBase64(s: string): string {
  const b = s.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  return b + "===".slice((b.length + 3) % 4);
}
function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function base64UrlToUtf8(s: string): string {
  const bin = atob(base64UrlToBase64(s));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
const encodeJson = (v: unknown) => utf8ToBase64Url(JSON.stringify(v));
const decodeJson = (s: string | undefined) => JSON.parse(base64UrlToUtf8(s || "") || "null");

/** The PNG from a Completed notification: Samples is a JSON array (as text) of base64url PNGs. */
export function pngFromSamples(samples: unknown): string | null {
  let list: unknown = samples;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = [list]; } }
  const first = Array.isArray(list) ? list[0] : list;
  const data = typeof first === "string" ? first : (first as any)?.Data;
  if (typeof data !== "string" || !data) return null;
  const b64 = base64UrlToBase64(data);
  return b64.startsWith("iVBORw0KGgo") ? `data:image/png;base64,${b64}` : null;
}

function loadWebSdk(doc: Document | undefined): Promise<any> {
  const w: any = typeof window !== "undefined" ? window : globalThis;
  if (w.WebSdk?.WebChannelClient) return Promise.resolve(w.WebSdk);
  if (!doc) return Promise.reject(new ScannerUnavailable("DigitalPersona WebSdk not loaded"));
  return new Promise((resolve, reject) => {
    const existing = doc.querySelector(`script[src="${DP_SCRIPT}"]`) as HTMLScriptElement | null;
    const s = existing ?? doc.createElement("script");
    s.addEventListener("load", () => (w.WebSdk?.WebChannelClient ? resolve(w.WebSdk) : reject(new ScannerUnavailable("DigitalPersona WebSdk failed to start"))));
    s.addEventListener("error", () => reject(new ScannerUnavailable("DigitalPersona WebSdk script missing")));
    if (!existing) { s.src = DP_SCRIPT; s.async = true; doc.head.appendChild(s); }
  });
}

/**
 * One connection to the HID Authentication Device Client per page, reused for every scan, as HID's
 * own samples keep one reader object. (Opening and closing a connection per scan worked once and
 * then left the reader waiting on the old connection, so the next thumb never arrived.)
 */
type Pending = { method: number; resolve: (r: any) => void; reject: (e: Error) => void };
interface DpChannel {
  client: any;
  connected: boolean;
  connecting: Promise<void> | null;
  pending: Pending[];
  onNotification: ((n: any) => void) | null;
  onLost: ((e: Error) => void) | null;
}
let dpChannel: DpChannel | null = null;
let dpSdk: any = null;

/** Forgets the shared connection (tests, or after HID's program stops). */
export function resetDigitalPersona() {
  try { dpChannel?.client.disconnect(); } catch { /* already closed */ }
  dpChannel = null;
  dpSdk = null;
}

function dpOpen(sdk: any, connectTimeoutMs: number): Promise<DpChannel> {
  if (!dpChannel || dpSdk !== sdk) {
    resetDigitalPersona();
    dpSdk = sdk;
    const ch: DpChannel = { client: new sdk.WebChannelClient("fingerprints"), connected: false, connecting: null, pending: [], onNotification: null, onLost: null };
    ch.client.onDataReceivedTxt = (data: string) => {
      const msg = decodeJson(data);
      if (msg?.Type === 0) { // response
        const r = decodeJson(msg.Data);
        const i = ch.pending.findIndex((p) => p.method === r?.Method);
        if (i < 0) return;
        const [p] = ch.pending.splice(i, 1);
        (r.Result >>> 0) > 0x7fffffff ? p.reject(new Error(`DigitalPersona error 0x${(r.Result >>> 0).toString(16)}`)) : p.resolve(r);
      } else if (msg?.Type === 1) { // notification
        ch.onNotification?.(decodeJson(msg.Data));
      }
    };
    dpChannel = ch;
  }
  const ch = dpChannel;
  if (ch.connected && (typeof ch.client.isConnected !== "function" || ch.client.isConnected())) return Promise.resolve(ch);
  ch.connected = false;
  ch.connecting ??= new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => { ch.connecting = null; reject(new ScannerUnavailable("DigitalPersona Authentication Device Client not found")); }, connectTimeoutMs);
    ch.client.onConnectionSucceed = () => { clearTimeout(t); ch.connected = true; ch.connecting = null; resolve(); };
    ch.client.onConnectionFailed = () => {
      clearTimeout(t);
      const wasConnected = ch.connected;
      ch.connected = false; ch.connecting = null;
      const err = new ScannerUnavailable("DigitalPersona Authentication Device Client not found");
      ch.pending.forEach((p) => p.reject(err)); ch.pending = [];
      ch.onLost?.(err);
      if (!wasConnected) reject(err);
    };
    ch.client.connect();
  });
  return ch.connecting.then(() => ch);
}

function dpSend(ch: DpChannel, method: number, params?: unknown) {
  return new Promise<any>((resolve, reject) => {
    ch.pending.push({ method, resolve, reject });
    ch.client.sendDataTxt(encodeJson({ Method: method, Parameters: params === undefined ? undefined : encodeJson(params) }));
  });
}

/**
 * DigitalPersona through the HID Authentication Device Client. Resolves with the thumb as a PNG.
 * `connectTimeoutMs` bounds finding the client and a reader; `timeoutMs` bounds waiting for the thumb
 * once the reader is ready (`onReady` is called then, to tell the user to place the thumb).
 */
export async function captureDigitalPersona(opts: { timeoutMs?: number; connectTimeoutMs?: number; webSdk?: any; onReady?: () => void } = {}): Promise<Capture> {
  try {
    return await dpCapture(opts);
  } catch (e: any) {
    // A stale connection (computer slept, HID's program restarted) must not stick: start fresh next time.
    if (e?.unavailable) resetDigitalPersona();
    throw e;
  }
}

async function dpCapture(opts: { timeoutMs?: number; connectTimeoutMs?: number; webSdk?: any; onReady?: () => void }): Promise<Capture> {
  const sdk = opts.webSdk ?? (await loadWebSdk(typeof document !== "undefined" ? document : undefined));
  const timeoutMs = opts.timeoutMs ?? 20000, connectTimeoutMs = opts.connectTimeoutMs ?? 4000;
  const ch = await dpOpen(sdk, connectTimeoutMs);
  const list = await withTimeout(dpSend(ch, 1), connectTimeoutMs, new ScannerUnavailable("DigitalPersona client did not answer"));
  let devices: unknown = decodeJson(list?.Data)?.DeviceIDs ?? [];
  if (typeof devices === "string") { try { devices = JSON.parse(devices || "[]"); } catch { devices = []; } }
  if (!Array.isArray(devices) || devices.length === 0) throw new ScannerUnavailable("DigitalPersona client is running but no reader is plugged in");
  const device = String(devices[0] ?? ANY_DEVICE);
  // Clear any scan still waiting from before (an earlier timeout, or another tab) before starting.
  try { await withTimeout(dpSend(ch, 4, { DeviceID: device }), 2000, new Error("stop")); } catch { /* none was running */ }
  const sample = new Promise<Capture>((resolve, reject) => {
    ch.onLost = reject;
    ch.onNotification = (n: any) => {
      if (n?.Device && n.Device !== device) return;
      if (n?.Event === 0) {
        const png = pngFromSamples(decodeJson(n.Data)?.Samples);
        png ? resolve({ dataUrl: png, scanner: "DIGITALPERSONA" }) : reject(new Error("The DigitalPersona reader returned no image. Try again."));
      } else if (n?.Event === 1) {
        reject(new Error("The DigitalPersona reader could not read the thumb. Lift it and try again."));
      } else if (n?.Event === 2) {
        reject(new ScannerUnavailable("DigitalPersona reader was unplugged"));
      }
    };
  });
  sample.catch(() => { /* handled below */ });
  try {
    await dpSend(ch, 3, { DeviceID: device, SampleType: 5 });
    opts.onReady?.();
    return await withTimeout(sample, timeoutMs, new Error("No thumb was placed on the DigitalPersona reader in time. Lift your thumb, press Scan again, then place it once the screen says so."));
  } finally {
    ch.onNotification = null;
    ch.onLost = null;
    try { await withTimeout(dpSend(ch, 4, { DeviceID: device }), 2000, new Error("stop")); } catch { /* best effort */ }
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, err: Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(err), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// ── Either reader ──────────────────────────────────────────────────────────────
const LAST_KEY = "horama.fingerprintScanner";
function rememberedScanner(): ScannerKind | null {
  try { const v = localStorage.getItem(LAST_KEY); return v === "SECUGEN" || v === "DIGITALPERSONA" ? v : null; } catch { return null; }
}
function remember(kind: ScannerKind) { try { localStorage.setItem(LAST_KEY, kind); } catch { /* storage unavailable */ } }

/**
 * Scans a thumb with whichever reader is installed. A reader that isn't there is skipped; any
 * other error (thumb not placed, bad image, licence) is reported as it is, without trying the next.
 */
export async function captureThumbprint(opts: {
  secugen?: (o: { timeoutMs: number; license?: string; onReady?: () => void }) => Promise<Capture>;
  digitalPersona?: (o: { timeoutMs: number; onReady?: () => void }) => Promise<Capture>;
  license?: string;
  timeoutMs?: number;
  onReady?: (scanner: ScannerKind) => void;
} = {}): Promise<Capture> {
  const run: Record<ScannerKind, () => Promise<Capture>> = {
    SECUGEN: () => (opts.secugen ?? captureSecuGen)({ timeoutMs: opts.timeoutMs ?? 10000, license: opts.license, onReady: () => opts.onReady?.("SECUGEN") }),
    DIGITALPERSONA: () => (opts.digitalPersona ?? captureDigitalPersona)({ timeoutMs: opts.timeoutMs ?? 20000, onReady: () => opts.onReady?.("DIGITALPERSONA") }),
  };
  const first = rememberedScanner() ?? "DIGITALPERSONA"; // DigitalPersona answers "no reader" quickly; SecuGen waits for a thumb
  const order: ScannerKind[] = first === "SECUGEN" ? ["SECUGEN", "DIGITALPERSONA"] : ["DIGITALPERSONA", "SECUGEN"];
  const missing: string[] = [];
  for (const kind of order) {
    try {
      const c = await run[kind]();
      remember(kind);
      return c;
    } catch (e: any) {
      if (e?.unavailable) { missing.push(`${SCANNER_NAMES[kind]}: ${e.message}`); continue; }
      throw e;
    }
  }
  throw new ScannerUnavailable(`No fingerprint reader found. ${missing.join(". ")}.`);
}
