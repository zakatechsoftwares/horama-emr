"use client";
import React, { useState, useCallback } from "react";
import { captureThumbprint, SCANNER_NAMES, type ScannerKind } from "@/lib/fingerprintScanners";

interface BiometricCaptureProps {
  onCapture: (dataUrl: string | null) => void;
}

type Status = "idle" | "capturing" | "captured" | "error" | "unavailable";

const TIMEOUT_MS = 20000;

export default function BiometricCapture({ onCapture }: BiometricCaptureProps) {
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [scanner, setScanner] = useState<ScannerKind | null>(null);
  const [ready, setReady] = useState(false);

  // Horama's DigitalPersona U.are.U 4500 reader, through HID's program on this computer
  // (see lib/fingerprintScanners.ts).
  const handleCapture = useCallback(async () => {
    setStatus("capturing");
    setReady(false);
    setErrorMsg("");
    setPreview(null);
    try {
      const capture = await captureThumbprint({
        timeoutMs: TIMEOUT_MS,
        onReady: (kind) => { setScanner(kind); setReady(true); },
      });
      setPreview(capture.dataUrl);
      setScanner(capture.scanner);
      setStatus("captured");
      onCapture(capture.dataUrl);
    } catch (err: any) {
      setReady(false);
      if (err?.unavailable) {
        setStatus("unavailable");
        setErrorMsg(err?.message || "No fingerprint reader found on this computer.");
      } else {
        setStatus("error");
        setErrorMsg(err?.message || "Capture failed");
      }
      onCapture(null);
    }
  }, [onCapture]);

  const handleClear = () => {
    setStatus("idle");
    setPreview(null);
    setErrorMsg("");
    setScanner(null);
    onCapture(null);
  };

  const statusColor: Record<Status, string> = {
    idle: "#888",
    capturing: "#f59e0b",
    captured: "#22c55e",
    error: "#ef4444",
    unavailable: "#ef4444",
  };

  const statusLabel: Record<Status, string> = {
    idle: "Ready",
    capturing: "Capturing...",
    captured: "Captured ✓",
    error: "Error",
    unavailable: "Device Not Found",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Status bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 16px",
          borderRadius: 8,
          border: `1.5px solid ${statusColor[status]}`,
          background: `${statusColor[status]}11`,
        }}
      >
        <div
          style={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: statusColor[status],
            animation: status === "capturing" ? "pulse 1s infinite" : "none",
          }}
        />
        <span style={{ fontSize: "0.9rem", fontWeight: 600, color: statusColor[status] }}>
          {statusLabel[status]}
        </span>
        {status === "capturing" && (
          <span style={{ fontSize: "0.8rem", color: ready ? "#16a34a" : "#888", marginLeft: 4, fontWeight: ready ? 600 : 400 }}>
            {ready ? "Place your thumb on the scanner now" : "Preparing the reader… keep your thumb off"}
          </span>
        )}
        {status === "captured" && scanner && (
          <span style={{ fontSize: "0.8rem", color: "#888", marginLeft: 4 }}>
            {SCANNER_NAMES[scanner]}
          </span>
        )}
      </div>

      {/* Error message */}
      {(status === "error" || status === "unavailable") && errorMsg && (
        <div
          style={{
            padding: "10px 14px",
            background: "#fef2f2",
            border: "1px solid #fca5a5",
            borderRadius: 8,
            fontSize: "0.82rem",
            color: "#b91c1c",
            lineHeight: 1.5,
          }}
        >
          ⚠️ {errorMsg}
          {status === "unavailable" && (
            <div style={{ marginTop: 6, color: "#666" }}>
              💡 Plug in the <strong>DigitalPersona U.are.U 4500</strong> reader, and make sure the
              <strong> HID Authentication Device Client</strong> (and no other DigitalPersona software) is installed on this computer.
              <div style={{ marginTop: 4 }}>If the browser asks to allow access to devices on this computer, choose Allow. Otherwise use paper consent.</div>
            </div>
          )}
        </div>
      )}

      <div style={{ fontSize: "0.72rem", marginTop: 4 }}>
        <a href="/consent/thumbprint-setup" target="_blank" rel="noopener" style={{ color: "#0d9488" }}>Set up or test the fingerprint reader ↗</a>
      </div>

      {/* Thumbprint preview */}
      {preview && status === "captured" && (
        <div
          style={{
            border: "2px solid #22c55e",
            borderRadius: 8,
            overflow: "hidden",
            width: 140,
            height: 180,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#f0fdf4",
          }}
        >
          <img
            src={preview}
            alt="Thumbprint"
            style={{ width: "100%", height: "100%", objectFit: "contain", filter: "contrast(1.3)" }}
          />
        </div>
      )}

      {/* Placeholder when idle */}
      {status === "idle" && (
        <div
          style={{
            border: "2px dashed #ccc",
            borderRadius: 8,
            width: 140,
            height: 180,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            color: "#bbb",
            gap: 8,
          }}
        >
          <span style={{ fontSize: "3rem" }}>👍</span>
          <span style={{ fontSize: "0.75rem", textAlign: "center" }}>Thumbprint will appear here</span>
        </div>
      )}

      {/* Action buttons */}
      <div style={{ display: "flex", gap: 8 }}>
        {status !== "idle" && (
          <button
            type="button"
            onClick={handleClear}
            style={{
              flex: 1,
              padding: "8px 16px",
              borderRadius: 6,
              border: "1px solid #ccc",
              background: "#fff",
              cursor: "pointer",
              fontSize: "0.85rem",
            }}
          >
            🗑️ Clear
          </button>
        )}
        <button
          type="button"
          onClick={handleCapture}
          disabled={status === "capturing"}
          style={{
            flex: 2,
            padding: "8px 16px",
            borderRadius: 6,
            border: "1px solid #6366f1",
            background: status === "capturing" ? "#a5b4fc" : "#6366f1",
            color: "#fff",
            cursor: status === "capturing" ? "not-allowed" : "pointer",
            fontWeight: 600,
            fontSize: "0.85rem",
          }}
        >
          {status === "capturing" ? "⏳ Scanning..." : "👍 Scan Thumbprint"}
        </button>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
      `}</style>
    </div>
  );
}
