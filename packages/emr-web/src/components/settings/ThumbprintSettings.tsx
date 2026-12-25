"use client";
/** Settings tab: where to set up and test the thumbprint reader on each consent computer. */
import Link from "next/link";

export function ThumbprintSettings({ extra }: { extra?: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 760 }}>
      {extra}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 8 }}>
        <h3 style={{ margin: 0 }}>Thumbprint consent reader</h3>
        <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
          Patients can sign consent forms with a thumbprint using a DigitalPersona U.are.U 4500 reader. Each consent
          computer needs the free HID Authentication Device Client installed once. The setup page explains the steps and
          checks the reader on the computer you open it on.
        </p>
        <div><Link href="/consent/thumbprint-setup" className="btn btn-primary">Open reader setup &amp; test</Link></div>
      </div>
    </div>
  );
}
