"use client";
import React, { useRef, useEffect, useCallback } from "react";
import SignaturePad from "signature_pad";

interface SignaturePadComponentProps {
  onCapture: (dataUrl: string | null) => void;
  width?: number;
  height?: number;
}

export default function SignaturePadComponent({ onCapture, width = 500, height = 200 }: SignaturePadComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<SignaturePad | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const pad = new SignaturePad(canvasRef.current, {
      backgroundColor: "rgba(255, 255, 255, 0)",
      penColor: "#000",
    });
    padRef.current = pad;

    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      canvas.width = canvas.offsetWidth * ratio;
      canvas.height = canvas.offsetHeight * ratio;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.scale(ratio, ratio);
      pad.clear();
    };

    window.addEventListener("resize", resize);
    resize();

    return () => {
      window.removeEventListener("resize", resize);
      pad.off();
    };
  }, []);

  const handleClear = useCallback(() => {
    padRef.current?.clear();
    onCapture(null);
  }, [onCapture]);

  const handleDone = useCallback(() => {
    if (!padRef.current || padRef.current.isEmpty()) {
      onCapture(null);
      return;
    }
    onCapture(padRef.current.toDataURL("image/png"));
  }, [onCapture]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div
        style={{
          border: "2px dashed #999",
          borderRadius: 8,
          background: "#fafafa",
          position: "relative",
          overflow: "hidden",
          height: height,
          width: "100%",
        }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: "100%", height: "100%", touchAction: "none", cursor: "crosshair" }}
        />
        <div
          style={{
            position: "absolute",
            bottom: 8,
            left: 0,
            right: 0,
            textAlign: "center",
            color: "#bbb",
            fontSize: "0.8rem",
            pointerEvents: "none",
          }}
        >
          Sign here
        </div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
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
        <button
          type="button"
          onClick={handleDone}
          style={{
            flex: 2,
            padding: "8px 16px",
            borderRadius: 6,
            border: "1px solid #22c55e",
            background: "#22c55e",
            color: "#fff",
            cursor: "pointer",
            fontWeight: 600,
            fontSize: "0.85rem",
          }}
        >
          ✅ Capture Signature
        </button>
      </div>
    </div>
  );
}
