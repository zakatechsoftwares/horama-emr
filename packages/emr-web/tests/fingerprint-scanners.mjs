// Consent thumbprints from either reader: SecuGen WebAPI and DigitalPersona WebSdk, against fake
// versions of each maker's local program (the real readers are tested on the consent computer).
// Run: node --experimental-strip-types packages/emr-web/tests/fingerprint-scanners.mjs
import assert from "node:assert/strict";
import { captureSecuGen, captureDigitalPersona, captureThumbprint, pngFromSamples, base64UrlToBase64, resetDigitalPersona } from "../src/lib/fingerprintScanners.ts";

const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const BMP_B64 = "Qk1GAAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAA////AA==";
const toUrl = (b64) => b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (v) => toUrl(Buffer.from(JSON.stringify(v), "utf8").toString("base64"));
const dec = (s) => JSON.parse(Buffer.from(base64UrlToBase64(s), "base64").toString("utf8"));

// base64url helpers
assert.equal(base64UrlToBase64(toUrl(PNG_B64)), PNG_B64);
assert.equal(pngFromSamples(JSON.stringify([toUrl(PNG_B64)])), `data:image/png;base64,${PNG_B64}`);
assert.equal(pngFromSamples([{ Data: toUrl(PNG_B64) }]), `data:image/png;base64,${PNG_B64}`);
assert.equal(pngFromSamples(JSON.stringify([toUrl(BMP_B64)])), null, "only PNG accepted from DigitalPersona");
assert.equal(pngFromSamples(undefined), null);

// ── SecuGen ──
const calls = [];
const secugenAt = (port, reply) => async (url, init) => {
  calls.push({ url, body: init.body });
  if (!url.includes(`:${port}/`)) throw new TypeError("Failed to fetch");
  return { ok: true, json: async () => reply };
};
let c = await captureSecuGen({ fetchImpl: secugenAt(8000, { ErrorCode: 0, BMPBase64: BMP_B64, ImageQuality: 80 }), license: "LIC" });
assert.equal(c.dataUrl, `data:image/bmp;base64,${BMP_B64}`);
assert.equal(c.scanner, "SECUGEN");
assert.deepEqual(calls.map((x) => x.url), ["https://localhost:8443/SGIFPCapture", "https://localhost:8000/SGIFPCapture"], "8443 first, then 8000");
const params = new URLSearchParams(calls[1].body);
assert.equal(params.get("Timeout"), "10000");
assert.equal(params.get("licstr"), "LIC");
await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(8443, { ErrorCode: 54 }) }), (e) => !e.unavailable && /in time/.test(e.message), "timeout is a real error");
await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(8443, { ErrorCode: 55 }) }), (e) => e.unavailable === true, "no reader → unavailable");
await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(8443, { ErrorCode: 10003 }) }), /licence/);
await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(9999, {}) }), (e) => e.unavailable === true, "program not installed");
// "Place your thumb" only when the WebAPI is really holding the request open (owner saw it flicker
// although SecuGen's program isn't installed).
{
  let readyCalls = 0;
  await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(9999, {}), onReady: () => readyCalls++ }), (e) => e.unavailable === true);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(readyCalls, 0, "no prompt when the program is missing");
  const slow = async (url) => { if (!url.includes(":8443/")) throw new TypeError("Failed to fetch"); await new Promise((r) => setTimeout(r, 1000)); return { ok: true, json: async () => ({ ErrorCode: 0, BMPBase64: BMP_B64 }) }; };
  c = await captureSecuGen({ fetchImpl: slow, onReady: () => readyCalls++ });
  assert.equal(readyCalls, 1, "prompt once the WebAPI is waiting for the thumb");
}
await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(8443, { ErrorCode: 0, BMPBase64: "" }) }), /no image/);

// ── DigitalPersona ──
// A fake HID Authentication Device Client: one reader; a thumb arrives only while acquisition is on
// and only if `thumb` is set when it starts.
function fakeWebSdk({ devices = ["dev-1"], fail = false } = {}) {
  const state = { log: [], connects: 0, acquiring: false, thumb: true, errorEvent: false, clients: 0 };
  class WebChannelClient {
    constructor(path) { state.clients++; state.log.push(["path", path]); this.open = false; }
    connect() { state.connects++; setTimeout(() => { if (fail) return this.onConnectionFailed(); this.open = true; this.onConnectionSucceed(); }, 1); }
    isConnected() { return this.open; }
    disconnect() { this.open = false; state.log.push(["disconnect"]); }
    sendDataTxt(data) {
      const cmd = dec(data);
      state.log.push(["send", cmd.Method, cmd.Parameters ? dec(cmd.Parameters) : undefined]);
      const respond = (extra) => setTimeout(() => this.onDataReceivedTxt(enc({ Type: 0, Data: enc({ Method: cmd.Method, Result: 0, ...extra }) })), 1);
      const notify = (n) => setTimeout(() => this.onDataReceivedTxt(enc({ Type: 1, Data: enc({ Device: devices[0], ...n }) })), 5);
      if (cmd.Method === 1) respond({ Data: enc({ DeviceCount: devices.length, DeviceIDs: JSON.stringify(devices) }) });
      else if (cmd.Method === 3) {
        if (state.acquiring) { respond({ Result: 0x80004005 | 0 }); return; } // busy: an earlier scan was never stopped
        state.acquiring = true; respond({});
        if (state.thumb) notify({ Event: 0, Data: enc({ SampleFormat: 5, Samples: JSON.stringify([toUrl(PNG_B64)]) }) });
        if (state.errorEvent) notify({ Event: 1, Data: enc({ uError: 1 }) });
      } else if (cmd.Method === 4) { state.acquiring = false; respond({}); }
    }
  }
  return { sdk: { WebChannelClient }, state };
}
let f = fakeWebSdk();
let ready = 0;
c = await captureDigitalPersona({ webSdk: f.sdk, onReady: () => ready++ });
assert.equal(c.dataUrl, `data:image/png;base64,${PNG_B64}`);
assert.equal(c.scanner, "DIGITALPERSONA");
assert.equal(ready, 1, "told the user to place the thumb once the reader was ready");
assert.deepEqual(f.state.log[0], ["path", "fingerprints"]);
assert.deepEqual(f.state.log.filter((x) => x[0] === "send").map((x) => x[1]), [1, 4, 3, 4], "enumerate, clear, start, stop");
assert.deepEqual(f.state.log.find((x) => x[1] === 3)[2], { DeviceID: "dev-1", SampleType: 5 }, "PNG from the first reader");
assert.equal(f.state.acquiring, false, "acquisition stopped after the scan");
// The owner's report: the second scan timed out. The second (and third) scan reuse the open connection.
c = await captureDigitalPersona({ webSdk: f.sdk });
assert.equal(c.scanner, "DIGITALPERSONA", "second scan works");
c = await captureDigitalPersona({ webSdk: f.sdk });
assert.equal(f.state.clients, 1, "one connection per page");
assert.equal(f.state.connects, 1, "connected once");
assert.ok(!f.state.log.some((x) => x[0] === "disconnect"), "connection kept open between scans");
// A timeout (no thumb) leaves the reader ready for the next scan
f.state.thumb = false;
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk, timeoutMs: 50 }), (e) => !e.unavailable && /in time/.test(e.message));
assert.equal(f.state.acquiring, false, "stopped after the timeout");
f.state.thumb = true;
c = await captureDigitalPersona({ webSdk: f.sdk });
assert.equal(c.scanner, "DIGITALPERSONA", "scan after a timeout works");
// Even if a scan was left running (another tab, a crash), the next one clears it first
f.state.acquiring = true;
c = await captureDigitalPersona({ webSdk: f.sdk });
assert.equal(c.scanner, "DIGITALPERSONA", "stale acquisition cleared before starting");
// Reader error
f.state.thumb = false; f.state.errorEvent = true;
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), /could not read/);
f.state.thumb = true; f.state.errorEvent = false;
// A connection that stops answering (computer slept, HID's program restarted) is dropped,
// so the next scan connects again instead of failing for the rest of the page's life.
{
  const g = fakeWebSdk();
  await captureDigitalPersona({ webSdk: g.sdk });
  const Real = g.sdk.WebChannelClient.prototype.sendDataTxt;
  g.sdk.WebChannelClient.prototype.sendDataTxt = function () { /* silent: no reply */ };
  await assert.rejects(captureDigitalPersona({ webSdk: g.sdk, connectTimeoutMs: 30 }), (e) => e.unavailable === true && /did not answer/.test(e.message));
  g.sdk.WebChannelClient.prototype.sendDataTxt = Real;
  const before = g.state.clients;
  c = await captureDigitalPersona({ webSdk: g.sdk });
  assert.equal(c.scanner, "DIGITALPERSONA", "works again after the stale connection");
  assert.equal(g.state.clients, before + 1, "a fresh connection was opened");
}
// Not installed / no reader
resetDigitalPersona();
f = fakeWebSdk({ fail: true });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), (e) => e.unavailable === true, "client not installed");
resetDigitalPersona();
f = fakeWebSdk({ devices: [] });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), (e) => e.unavailable === true && /no reader/.test(e.message));
resetDigitalPersona();

// ── Either reader ──
const unavailable = (msg) => async () => { throw Object.assign(new Error(msg), { unavailable: true }); };
const ok = (kind) => async () => ({ dataUrl: "data:image/png;base64,x", scanner: kind });
c = await captureThumbprint({ digitalPersona: unavailable("no DP"), secugen: ok("SECUGEN") });
assert.equal(c.scanner, "SECUGEN", "falls through to SecuGen");
c = await captureThumbprint({ digitalPersona: ok("DIGITALPERSONA"), secugen: async () => { throw new Error("should not be called"); } });
assert.equal(c.scanner, "DIGITALPERSONA");
await assert.rejects(captureThumbprint({ digitalPersona: async () => { throw new Error("No thumb was placed on the DigitalPersona reader in time."); }, secugen: ok("SECUGEN") }), /in time/, "a real error is not hidden by trying the other reader");
await assert.rejects(captureThumbprint({ digitalPersona: unavailable("client not found"), secugen: unavailable("WebAPI not found") }),
  (e) => e.unavailable && /DigitalPersona U.are.U 4500: client not found/.test(e.message) && /SecuGen Hamster Pro 20: WebAPI not found/.test(e.message));
console.log("PASS fingerprint capture from SecuGen and DigitalPersona readers");
