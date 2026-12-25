// Thumbprint capture for consent forms from Horama's DigitalPersona U.are.U 4500 reader, through
// the HID Authentication Device Client on the consent computer. The page talks to it through HID's
// WebSdk script (MIT, public/vendor/digitalpersona) on the "fingerprints" channel: EnumerateDevices,
// StartAcquisition as a PNG, a Completed notification with the sample, StopAcquisition — the same
// messages as HID's @digitalpersona/devices. (SecuGen support was removed at the owner's request,
// 21 Dec 2026.) The result is a data URL (image/png), which the consent API seals with AES-GCM.

export type ScannerKind = "DIGITALPERSONA";
export const SCANNER_NAMES: Record<ScannerKind, string> = { DIGITALPERSONA: "DigitalPersona U.are.U 4500" };

export interface Capture { dataUrl: string; scanner: ScannerKind; quality?: number | null }

/** No reader of this make answered: its program isn't installed or running, or it isn't plugged in. */
export class ScannerUnavailable extends Error {
  readonly unavailable = true;
  constructor(message: string) { super(message); this.name = "ScannerUnavailable"; }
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

/**
 * Reader check for the setup page: is HID's program reachable from this browser, and how many
 * DigitalPersona readers does it see? Never scans or saves anything.
 */
export async function checkDigitalPersona(opts: { connectTimeoutMs?: number; webSdk?: any } = {}): Promise<{ program: boolean; readers: number; problem?: string }> {
  const connectTimeoutMs = opts.connectTimeoutMs ?? 4000;
  let sdk: any;
  try { sdk = opts.webSdk ?? (await loadWebSdk(typeof document !== "undefined" ? document : undefined)); }
  catch { return { program: false, readers: 0, problem: "The page could not load the reader script. Reload the page and try again." }; }
  try {
    const ch = await dpOpen(sdk, connectTimeoutMs);
    const list = await withTimeout(dpSend(ch, 1), connectTimeoutMs, new ScannerUnavailable("DigitalPersona client did not answer"));
    let devices: unknown = decodeJson(list?.Data)?.DeviceIDs ?? [];
    if (typeof devices === "string") { try { devices = JSON.parse(devices || "[]"); } catch { devices = []; } }
    const readers = Array.isArray(devices) ? devices.length : 0;
    return readers ? { program: true, readers } : { program: true, readers: 0, problem: "HID's program is running, but no reader is plugged in (or Windows hasn't finished setting it up)." };
  } catch {
    resetDigitalPersona();
    return { program: false, readers: 0, problem: "This browser can't reach the HID Authentication Device Client. It may not be installed or running, or the browser is blocking local network access for this site." };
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
  // What the reader reported during this scan, for the message if no thumb arrives.
  const seen: string[] = [];
  const EVENT_NAMES: Record<number, string> = { 2: "disconnected", 3: "connected", 4: "poor-quality touch", 10: "stopped", 11: "ready" };
  // Every notification on the channel belongs to this scan: HID's own @digitalpersona/devices does not
  // filter by device ID either (the ID in notifications isn't always written as in the device list).
  const sample = new Promise<Capture>((resolve, reject) => {
    ch.onLost = reject;
    ch.onNotification = (n: any) => {
      const name = EVENT_NAMES[n?.Event as number];
      if (name && seen[seen.length - 1] !== name) seen.push(name);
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
    const timeout = new Error("No thumb was placed on the DigitalPersona reader in time. Lift your thumb, press Scan again, then place it once the screen says so.");
    return await withTimeout(sample, timeoutMs, timeout).catch((e) => {
      if (e === timeout && seen.length) e.message += ` (Reader reported: ${seen.join(", ")}.)`;
      throw e;
    });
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

// ── Capture ────────────────────────────────────────────────────────────────────
/** Scans a thumb with the DigitalPersona reader. */
export async function captureThumbprint(opts: {
  digitalPersona?: (o: { timeoutMs: number; onReady?: () => void }) => Promise<Capture>;
  timeoutMs?: number;
  onReady?: (scanner: ScannerKind) => void;
} = {}): Promise<Capture> {
  try {
    return await (opts.digitalPersona ?? captureDigitalPersona)({ timeoutMs: opts.timeoutMs ?? 20000, onReady: () => opts.onReady?.("DIGITALPERSONA") });
  } catch (e: any) {
    if (e?.unavailable) throw new ScannerUnavailable(`No fingerprint reader found. ${SCANNER_NAMES.DIGITALPERSONA}: ${e.message}.`);
    throw e;
  }
}
