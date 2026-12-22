"use client";
/**
 * Self-service thumbprint setup: what to install on a consent computer, and a "Test reader" check
 * (HID's program reachable, reader plugged in, test scan shown but never saved).
 */
import { useState } from "react";
import { checkDigitalPersona, captureThumbprint } from "@/lib/fingerprintScanners";

export const HID_CLIENT_GUIDE = "https://docs.hidglobal.com/auth-user/docs/ssp/download-authdevice-client.htm";

type Step = { state: "idle" | "busy" | "ok" | "fail"; text?: string };
const icon = (s: Step["state"]) => (s === "ok" ? "✅" : s === "fail" ? "❌" : s === "busy" ? "⏳" : "◻️");

export function ThumbprintSetup({ serverStatus }: { serverStatus?: React.ReactNode }) {
  const [program, setProgram] = useState<Step>({ state: "idle" });
  const [reader, setReader] = useState<Step>({ state: "idle" });
  const [scan, setScan] = useState<Step>({ state: "idle" });
  const [image, setImage] = useState<string | null>(null);
  const [placeNow, setPlaceNow] = useState(false);

  const test = async () => {
    setImage(null); setScan({ state: "idle" });
    setProgram({ state: "busy", text: "Looking for HID's program…" }); setReader({ state: "idle" });
    const r = await checkDigitalPersona();
    if (!r.program) { setProgram({ state: "fail", text: r.problem }); return; }
    setProgram({ state: "ok", text: "HID Authentication Device Client found" });
    if (!r.readers) { setReader({ state: "fail", text: r.problem }); return; }
    setReader({ state: "ok", text: `${r.readers} reader${r.readers > 1 ? "s" : ""} found` });
  };

  const testScan = async () => {
    setImage(null); setPlaceNow(false);
    setScan({ state: "busy", text: "Preparing the reader… keep your thumb off" });
    try {
      const c = await captureThumbprint({ timeoutMs: 20000, onReady: () => { setPlaceNow(true); setScan({ state: "busy", text: "Place your thumb on the reader now" }); } });
      setImage(c.dataUrl);
      setScan({ state: "ok", text: "Test scan worked. This image is not saved anywhere." });
    } catch (e: any) {
      setScan({ state: "fail", text: e?.message || "The test scan did not work." });
    } finally { setPlaceNow(false); }
  };

  const row = (label: string, s: Step) => (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
      <span>{icon(s.state)}</span>
      <div><strong>{label}</strong>{s.text && <div style={{ fontSize: "0.8rem", color: s.state === "fail" ? "var(--red-400)" : s.state === "ok" ? "var(--green-400)" : "var(--text-muted)" }}>{s.text}</div>}</div>
    </div>
  );

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 860 }}>
      {serverStatus}
      <div className="glass" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>1. Set up each consent computer (once)</h3>
        <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6, fontSize: "0.88rem" }}>
          <li>You need a <strong>DigitalPersona U.are.U 4500</strong> fingerprint reader and a Windows computer.</li>
          <li>Download and install the <strong>HID Authentication Device Client</strong> (64-bit for most computers) from HID:{" "}
            <a href={HID_CLIENT_GUIDE} target="_blank" rel="noopener noreferrer" style={{ color: "var(--teal-400)" }}>HID&apos;s download page ↗</a></li>
          <li><strong>Install only that program.</strong> Don&apos;t also install the separate &quot;4500 Non-WBF driver&quot; or other DigitalPersona software. HID says the client can&apos;t share a computer with other DigitalPersona products, and with both installed the reader stays dark and never senses a thumb. If something else is installed, uninstall all HID/DigitalPersona programs, restart, then install only the client.</li>
          <li><strong>Restart</strong> the computer, then plug the reader straight into the computer (not a USB hub).</li>
          <li>Use <strong>Google Chrome</strong>. If Chrome asks to let this site reach devices on your local network, click <strong>Allow</strong>.</li>
        </ol>
      </div>

      <div className="glass" style={{ padding: 16, display: "grid", gap: 10 }}>
        <h3 style={{ margin: 0 }}>2. Test the reader on this computer</h3>
        <div><button className="btn btn-primary" onClick={test} disabled={program.state === "busy" || scan.state === "busy"}>Test reader</button></div>
        {row("HID's program", program)}
        {row("Fingerprint reader", reader)}
        {reader.state === "ok" && (
          <div style={{ display: "grid", gap: 8 }}>
            <div><button className="btn btn-secondary" onClick={testScan} disabled={scan.state === "busy"}>Test scan</button></div>
            {row("Test scan", scan)}
            {placeNow && <div style={{ color: "var(--green-400)", fontWeight: 700 }}>👍 Place your thumb on the scanner now</div>}
            {image && <img src={image} alt="Test thumbprint (not saved)" style={{ width: 140, border: "1px solid var(--border-color)", borderRadius: 6, background: "#fff" }} />}
          </div>
        )}
      </div>

      <div className="glass" style={{ padding: 16, fontSize: "0.85rem" }}>
        <h3 style={{ marginTop: 0 }}>If it doesn&apos;t work</h3>
        <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>
          <li><strong>&quot;Can&apos;t reach HID&apos;s program&quot;</strong>: the client isn&apos;t installed or running (restart the computer), or Chrome blocked local network access. Check Site settings → Local network access → Allow.</li>
          <li><strong>&quot;No reader plugged in&quot;</strong>: plug it into another USB port. In Device Manager it shows as &quot;U.are.U® Fingerprint Reader&quot; under Authentication Devices.</li>
          <li><strong>Reader ready but the thumb is never sensed, and the reader doesn&apos;t light up</strong>: another DigitalPersona program or driver is installed alongside the client. Uninstall all of them, restart, and install only the HID Authentication Device Client.</li>
        </ul>
      </div>
    </div>
  );
}
