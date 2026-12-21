// Consent thumbprints from either reader: SecuGen WebAPI and DigitalPersona WebSdk, against fake
// versions of each maker's local program (the real readers are tested on the consent computer).
// Run: node --experimental-strip-types packages/emr-web/tests/fingerprint-scanners.mjs
import assert from "node:assert/strict";
import { captureSecuGen, captureDigitalPersona, captureThumbprint, pngFromSamples, base64UrlToBase64 } from "../src/lib/fingerprintScanners.ts";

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
await assert.rejects(captureSecuGen({ fetchImpl: secugenAt(8443, { ErrorCode: 0, BMPBase64: "" }) }), /no image/);

// ── DigitalPersona ──
function fakeWebSdk({ devices = ["dev-1"], fail = false, complete = true, errorEvent = false } = {}) {
  const log = [];
  class WebChannelClient {
    constructor(path) { this.path = path; log.push(["path", path]); }
    connect() { setTimeout(() => (fail ? this.onConnectionFailed() : this.onConnectionSucceed()), 1); }
    disconnect() { log.push(["disconnect"]); }
    sendDataTxt(data) {
      const cmd = dec(data);
      log.push(["send", cmd.Method, cmd.Parameters ? dec(cmd.Parameters) : undefined]);
      const respond = (extra) => setTimeout(() => this.onDataReceivedTxt(enc({ Type: 0, Data: enc({ Method: cmd.Method, Result: 0, ...extra }) })), 1);
      if (cmd.Method === 1) respond({ Data: enc({ DeviceCount: devices.length, DeviceIDs: JSON.stringify(devices) }) });
      else if (cmd.Method === 3) {
        respond({});
        if (complete) setTimeout(() => this.onDataReceivedTxt(enc({ Type: 1, Data: enc({ Event: 0, Device: devices[0], Data: enc({ SampleFormat: 5, Samples: JSON.stringify([toUrl(PNG_B64)]) }) }) })), 5);
        if (errorEvent) setTimeout(() => this.onDataReceivedTxt(enc({ Type: 1, Data: enc({ Event: 1, Device: devices[0], Data: enc({ uError: 1 }) }) })), 5);
      } else if (cmd.Method === 4) respond({});
    }
  }
  return { sdk: { WebChannelClient }, log };
}
let f = fakeWebSdk();
c = await captureDigitalPersona({ webSdk: f.sdk });
assert.equal(c.dataUrl, `data:image/png;base64,${PNG_B64}`);
assert.equal(c.scanner, "DIGITALPERSONA");
assert.deepEqual(f.log[0], ["path", "fingerprints"]);
assert.deepEqual(f.log.filter((x) => x[0] === "send").map((x) => x[1]), [1, 3, 4], "enumerate, start, stop");
assert.deepEqual(f.log.find((x) => x[1] === 3)[2], { DeviceID: "dev-1", SampleType: 5 }, "PNG from the first reader");
assert.ok(f.log.some((x) => x[0] === "disconnect"), "channel closed");
f = fakeWebSdk({ fail: true });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), (e) => e.unavailable === true, "client not installed");
f = fakeWebSdk({ devices: [] });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), (e) => e.unavailable === true && /no reader/.test(e.message));
f = fakeWebSdk({ complete: false });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk, timeoutMs: 50 }), (e) => !e.unavailable && /in time/.test(e.message));
assert.ok(f.log.some((x) => x[1] === 4), "stopped after the timeout");
f = fakeWebSdk({ complete: false, errorEvent: true });
await assert.rejects(captureDigitalPersona({ webSdk: f.sdk }), /could not read/);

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
