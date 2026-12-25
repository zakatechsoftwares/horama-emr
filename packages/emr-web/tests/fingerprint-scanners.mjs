// Consent thumbprints from the DigitalPersona reader through HID's WebSdk, against a fake HID
// Authentication Device Client (the real reader is tested on the consent computer).
// Run: node --experimental-strip-types packages/emr-web/tests/fingerprint-scanners.mjs
import assert from "node:assert/strict";
import { captureDigitalPersona, captureThumbprint, pngFromSamples, base64UrlToBase64, resetDigitalPersona, checkDigitalPersona } from "../src/lib/fingerprintScanners.ts";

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

// ── DigitalPersona ──
// A fake HID Authentication Device Client: one reader; a thumb arrives only while acquisition is on
// and only if `thumb` is set when it starts.
function fakeWebSdk({ devices = ["dev-1"], fail = false, notifyDevice = null, quality = false } = {}) {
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
      const notify = (n, ms = 5) => setTimeout(() => this.onDataReceivedTxt(enc({ Type: 1, Data: enc({ Device: notifyDevice ?? devices[0], ...n }) })), ms);
      if (cmd.Method === 1) respond({ Data: enc({ DeviceCount: devices.length, DeviceIDs: JSON.stringify(devices) }) });
      else if (cmd.Method === 3) {
        if (state.acquiring) { respond({ Result: 0x80004005 | 0 }); return; } // busy: an earlier scan was never stopped
        state.acquiring = true; respond({});
        notify({ Event: 11 }, 2);
        if (quality) notify({ Event: 4, Data: enc({ Quality: 3 }) }, 3);
        if (state.thumb) notify({ Event: 0, Data: enc({ SampleFormat: 5, Samples: JSON.stringify([toUrl(PNG_B64)]) }) });
        if (state.errorEvent) notify({ Event: 1, Data: enc({ uError: 1 }) });
      } else if (cmd.Method === 4) { state.acquiring = false; respond({}); }
    }
  }
  return { sdk: { WebChannelClient }, state };
}
let f = fakeWebSdk();
let ready = 0;
let c = await captureDigitalPersona({ webSdk: f.sdk, onReady: () => ready++ });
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
// The owner's reader: notifications carry the device ID written differently from the device list.
// The thumb must still be accepted (it was silently ignored, so every scan timed out).
{
  resetDigitalPersona();
  const g = fakeWebSdk({ devices: ["{6c43d2a1-0000-4000-8000-000000000001}"], notifyDevice: "{6C43D2A1-0000-4000-8000-000000000001}" });
  c = await captureDigitalPersona({ webSdk: g.sdk });
  assert.equal(c.scanner, "DIGITALPERSONA", "thumb accepted despite the device ID's spelling");
  // A real timeout says what the reader reported
  resetDigitalPersona();
  const h = fakeWebSdk({ quality: true });
  h.state.thumb = false;
  await assert.rejects(captureDigitalPersona({ webSdk: h.sdk, timeoutMs: 60 }), (e) => /in time/.test(e.message) && /Reader reported: ready, poor-quality touch/.test(e.message));
}
// Not installed / no reader
resetDigitalPersona();
f = fakeWebSdk({ fail: true });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), (e) => e.unavailable === true, "client not installed");
resetDigitalPersona();
f = fakeWebSdk({ devices: [] });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), (e) => e.unavailable === true && /no reader/.test(e.message));
resetDigitalPersona();

// ── Capture ──
const unavailable = (msg) => async () => { throw Object.assign(new Error(msg), { unavailable: true }); };
c = await captureThumbprint({ digitalPersona: async () => ({ dataUrl: "data:image/png;base64,x", scanner: "DIGITALPERSONA" }) });
assert.equal(c.scanner, "DIGITALPERSONA");
await assert.rejects(captureThumbprint({ digitalPersona: unavailable("client not found") }),
  (e) => e.unavailable && /No fingerprint reader found\. DigitalPersona U\.are\.U 4500: client not found/.test(e.message) && !/SecuGen/.test(e.message));
await assert.rejects(captureThumbprint({ digitalPersona: async () => { throw new Error("No thumb was placed on the DigitalPersona reader in time."); } }), /in time/);

// ── Setup page reader check: never starts a scan ──
resetDigitalPersona();
let k = fakeWebSdk();
let chk = await checkDigitalPersona({ webSdk: k.sdk });
assert.deepEqual(chk, { program: true, readers: 1 });
assert.ok(!k.state.log.some((x) => x[0] === "send" && x[1] === 3), "the check never starts acquisition");
resetDigitalPersona();
chk = await checkDigitalPersona({ webSdk: fakeWebSdk({ devices: [] }).sdk });
assert.equal(chk.program, true); assert.equal(chk.readers, 0); assert.match(chk.problem, /no reader/);
resetDigitalPersona();
chk = await checkDigitalPersona({ webSdk: fakeWebSdk({ fail: true }).sdk, connectTimeoutMs: 50 });
assert.equal(chk.program, false); assert.match(chk.problem, /can't reach the HID Authentication Device Client/);
resetDigitalPersona();

console.log("PASS fingerprint capture from the DigitalPersona reader");
