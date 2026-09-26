"use client";

import React, { useState, useEffect, useRef } from "react";
import { ZoomIn, ZoomOut, RotateCw, FlipHorizontal, Sun, RefreshCw, X, Download, Info, ChevronLeft, ChevronRight, Eye, AlertTriangle } from "lucide-react";
import dicomParser from "dicom-parser";
import { fetchScanBuffer } from "@/lib/driveFile";
import { ScanImage } from "@/components/ScanImage";

// Transfer syntaxes whose pixel data is stored uncompressed and contiguous —
// the only two we can read directly with a typed-array view into the raw
// bytes. Everything else (JPEG Baseline/Lossless, JPEG 2000, RLE, ...) stores
// pixel data as encapsulated, per-frame-compressed fragments that would need
// a real decoder (not attempted here — see the "unsupported" fallback below).
const RENDERABLE_TRANSFER_SYNTAXES = new Set([
  "1.2.840.10008.1.2",   // Implicit VR Little Endian
  "1.2.840.10008.1.2.1", // Explicit VR Little Endian
]);
const TRANSFER_SYNTAX_NAMES: Record<string, string> = {
  "1.2.840.10008.1.2": "Implicit VR Little Endian",
  "1.2.840.10008.1.2.1": "Explicit VR Little Endian",
  "1.2.840.10008.1.2.2": "Explicit VR Big Endian",
};

export interface RadiologyImageItem {
  id: string;
  url: string;
  name: string;
  caption?: string;
  mimeType?: string;
  isDicom?: boolean;
  uploadedAt?: string;
  biometrics?: any;
}

interface RadiologyImageViewerProps {
  images: RadiologyImageItem[];
  initialIndex?: number;
  onClose: () => void;
  title?: string;
  patientName?: string;
}

export function RadiologyImageViewer({ images = [], initialIndex = 0, onClose, title, patientName }: RadiologyImageViewerProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isInverted, setIsInverted] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [showMetadata, setShowMetadata] = useState(false);
  const [dicomTags, setDicomTags] = useState<Record<string, string>>({});
  const [isLoadingDicom, setIsLoadingDicom] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentImg = images[currentIndex] || null;

  // Reset transforms on image change
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setIsInverted(false);
    setIsFlipped(false);
    setPan({ x: 0, y: 0 });
    setDicomTags({});
    setRenderError(null);

    if (currentImg && (currentImg.isDicom || currentImg.name?.toLowerCase().endsWith(".dcm"))) {
      parseAndRenderDicom(currentImg.url);
    }
  }, [currentIndex, currentImg]);

  // Real DICOM parser & canvas renderer (dicom-parser) — reads the file's
  // actual pixel data and tags rather than faking a placeholder. Only the two
  // uncompressed transfer syntaxes are rendered directly (see
  // RENDERABLE_TRANSFER_SYNTAXES above); anything else surfaces a clear
  // "can't preview, use Download" error instead of guessing at compressed
  // pixel bytes.
  const parseAndRenderDicom = async (url: string) => {
    setIsLoadingDicom(true);
    setRenderError(null);
    try {
      const buffer = await fetchScanBuffer(url);

      const byteArray = new Uint8Array(buffer);
      const dataSet = dicomParser.parseDicom(byteArray);

      const transferSyntax = dataSet.string("x00020010") || "";
      if (transferSyntax && !RENDERABLE_TRANSFER_SYNTAXES.has(transferSyntax)) {
        throw new Error(
          `This scan uses a compressed transfer syntax (${TRANSFER_SYNTAX_NAMES[transferSyntax] || transferSyntax}) that isn't supported for in-browser preview. Use Download to open it in a dedicated DICOM viewer.`
        );
      }

      const rows = dataSet.uint16("x00280010");
      const columns = dataSet.uint16("x00280011");
      if (!rows || !columns) {
        throw new Error("This DICOM file has no viewable image (it may be a report-only object with no pixel data).");
      }

      const pixelDataElement = dataSet.elements.x7fe00010;
      if (!pixelDataElement) {
        throw new Error("No pixel data found in this DICOM file.");
      }

      const bitsAllocated = dataSet.uint16("x00280100") || 8;
      const samplesPerPixel = dataSet.uint16("x00280002") || 1;
      const photometricInterpretation = (dataSet.string("x00280004") || "MONOCHROME2").trim().toUpperCase();
      const pixelRepresentation = dataSet.uint16("x00280103") || 0;
      const planarConfiguration = dataSet.uint16("x00280006") || 0;
      const windowCenter = dataSet.floatString("x00281050");
      const windowWidth = dataSet.floatString("x00281051");
      const rescaleIntercept = dataSet.floatString("x00281052") || 0;
      const rescaleSlope = dataSet.floatString("x00281053") || 1;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) {
        throw new Error("The image canvas isn't ready — please close and reopen the viewer.");
      }
      canvas.width = columns;
      canvas.height = rows;
      const imgData = ctx.createImageData(columns, rows);
      const out = imgData.data;
      const numPixels = rows * columns;
      const byteOffset = byteArray.byteOffset + pixelDataElement.dataOffset;

      if (samplesPerPixel >= 3) {
        // Color (RGB or YBR_FULL/YBR_FULL_422) — GE Voluson "secondary
        // capture" screenshots (the common case for a still B-mode frame)
        // are typically stored this way.
        const isYbr = photometricInterpretation.startsWith("YBR");
        const pixels = new Uint8Array(buffer, byteOffset, numPixels * 3);
        for (let p = 0; p < numPixels; p++) {
          let r: number, g: number, b: number;
          if (planarConfiguration === 1) {
            r = pixels[p];
            g = pixels[numPixels + p];
            b = pixels[numPixels * 2 + p];
          } else {
            r = pixels[p * 3];
            g = pixels[p * 3 + 1];
            b = pixels[p * 3 + 2];
          }
          if (isYbr) {
            const y = r, cb = g, cr = b;
            r = Math.max(0, Math.min(255, y + 1.402 * (cr - 128)));
            g = Math.max(0, Math.min(255, y - 0.344136 * (cb - 128) - 0.714136 * (cr - 128)));
            b = Math.max(0, Math.min(255, y + 1.772 * (cb - 128)));
          }
          out[p * 4] = r;
          out[p * 4 + 1] = g;
          out[p * 4 + 2] = b;
          out[p * 4 + 3] = 255;
        }
      } else {
        // Grayscale — windowed to Window Center/Width if present, otherwise
        // auto-stretched to the data's own min/max.
        const raw: ArrayLike<number> =
          bitsAllocated === 8
            ? new Uint8Array(buffer, byteOffset, numPixels)
            : pixelRepresentation === 1
              ? new Int16Array(buffer, byteOffset, numPixels)
              : new Uint16Array(buffer, byteOffset, numPixels);

        let center = windowCenter;
        let width = windowWidth;
        if (center === undefined || width === undefined) {
          let min = Infinity, max = -Infinity;
          for (let i = 0; i < numPixels; i++) {
            const v = raw[i] * rescaleSlope + rescaleIntercept;
            if (v < min) min = v;
            if (v > max) max = v;
          }
          center = (min + max) / 2;
          width = Math.max(1, max - min);
        }
        const low = center - width / 2;
        const high = center + width / 2;
        const invert = photometricInterpretation === "MONOCHROME1";

        for (let i = 0; i < numPixels; i++) {
          const v = raw[i] * rescaleSlope + rescaleIntercept;
          let norm = ((v - low) / (high - low)) * 255;
          norm = Math.max(0, Math.min(255, norm));
          if (invert) norm = 255 - norm;
          out[i * 4] = norm;
          out[i * 4 + 1] = norm;
          out[i * 4 + 2] = norm;
          out[i * 4 + 3] = 255;
        }
      }

      ctx.putImageData(imgData, 0, 0);

      setDicomTags({
        "Patient Name": dataSet.string("x00100010") || patientName || "ANONYMIZED",
        "Modality": dataSet.string("x00080060") || "US",
        "Study/Series Description": dataSet.string("x0008103e") || dataSet.string("x00081030") || title || "Ultrasound Scan",
        "Image Size": `${columns} × ${rows}`,
        "Photometric Interpretation": photometricInterpretation,
        "Transfer Syntax": TRANSFER_SYNTAX_NAMES[transferSyntax] || transferSyntax || "Unknown",
        "File Size": `${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB`,
      });
    } catch (err: any) {
      console.error("Error parsing DICOM:", err);
      // dicom-parser throws plain strings rather than Error objects, which used to
      // fall through to the generic message and hide the real reason.
      if (typeof err === "string") {
        setRenderError(`Couldn't read this file as DICOM (${err})`);
      } else {
        setRenderError(err?.message || "Couldn't render a preview of this DICOM file.");
      }
    } finally {
      setIsLoadingDicom(false);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
  };

  const handleMouseUp = () => setIsDragging(false);

  const resetTransforms = () => {
    setZoom(1);
    setRotation(0);
    setIsInverted(false);
    setIsFlipped(false);
    setPan({ x: 0, y: 0 });
  };

  // Goes through the same fetch path as the preview (Drive files are private and
  // only readable via the API), then saves the bytes as a normal file download.
  const handleDownload = async () => {
    if (!currentImg) return;
    try {
      const buffer = await fetchScanBuffer(currentImg.url);
      const isDicomFile = currentImg.isDicom || currentImg.name?.toLowerCase().endsWith(".dcm");
      const filename = isDicomFile && !/\.dcm$/i.test(currentImg.name || "") ? `${currentImg.name || "scan"}.dcm` : currentImg.name || "scan";
      const objectUrl = URL.createObjectURL(new Blob([buffer], { type: currentImg.mimeType || "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      console.error("Error downloading scan:", err);
      window.alert("Couldn't download this file. Please try again.");
    }
  };

  if (images.length === 0 || !currentImg) return null;

  const isDicom = currentImg.isDicom || currentImg.name?.toLowerCase().endsWith(".dcm");

  return (
    <div className="modal-backdrop">
      <div 
        style={{ 
          width: "100vw", 
          height: "100vh", 
          display: "flex", 
          flexDirection: "column", 
          color: "#ffffff", 
          userSelect: "none" 
        }}
      >
        {/* Viewer Top Navigation Bar */}
        <div 
          style={{ 
            padding: "14px 24px", 
            background: "rgba(15, 23, 42, 0.9)", 
            borderBottom: "1px solid rgba(255,255,255,0.1)", 
            display: "flex", 
            justifyContent: "space-between", 
            alignItems: "center" 
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: "1.1rem", display: "flex", alignItems: "center", gap: 10 }}>
              <span>🩻 {title || "Diagnostic Radiology Viewer"}</span>
              {isDicom && (
                <span className="badge badge-teal" style={{ fontSize: "0.72rem", background: "#0d9488", color: "#fff" }}>
                  DICOM .DCM
                </span>
              )}
            </div>
            {patientName && (
              <div style={{ fontSize: "0.8rem", color: "#94a3b8", marginTop: 2 }}>
                Patient: <b>{patientName}</b> • Scan {currentIndex + 1} of {images.length}
              </div>
            )}
          </div>

          {/* Action Toolbar */}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={() => setZoom((z) => Math.min(z + 0.25, 5))}
              title="Zoom In (+)"
              style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <ZoomIn size={16} />
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={() => setZoom((z) => Math.max(z - 0.25, 0.5))}
              title="Zoom Out (-)"
              style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <ZoomOut size={16} />
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={() => setRotation((r) => (r + 90) % 360)}
              title="Rotate 90°"
              style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <RotateCw size={16} />
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={() => setIsFlipped((f) => !f)}
              title="Flip Horizontal"
              style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <FlipHorizontal size={16} />
            </button>
            <button 
              className={`btn btn-secondary btn-sm ${isInverted ? "active" : ""}`} 
              onClick={() => setIsInverted((i) => !i)}
              title="Invert Density / Contrast"
              style={{ background: isInverted ? "#ca8a04" : "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <Sun size={16} />
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={resetTransforms}
              title="Reset View"
              style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <RefreshCw size={16} />
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={() => setShowMetadata((m) => !m)}
              title="Toggle DICOM Headers"
              style={{ background: showMetadata ? "#0284c7" : "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <Info size={16} />
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleDownload}
              title="Download Scan"
              style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none" }}
            >
              <Download size={16} />
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={onClose}
              style={{ background: "#ef4444", color: "#fff", border: "none", marginLeft: 8 }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Main Canvas / Image Viewing Stage */}
        <div 
          style={{ 
            flex: 1, 
            position: "relative", 
            overflow: "hidden", 
            display: "flex", 
            alignItems: "center", 
            justifyContent: "center",
            cursor: isDragging ? "grabbing" : "grab",
            background: "#020617"
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          {/* Navigation Arrows */}
          {images.length > 1 && (
            <>
              <button 
                onClick={(e) => { e.stopPropagation(); setCurrentIndex((i) => (i > 0 ? i - 1 : images.length - 1)); }}
                style={{ 
                  position: "absolute", left: 24, top: "50%", transform: "translateY(-50%)", 
                  background: "rgba(0,0,0,0.6)", border: "1px solid rgba(255,255,255,0.2)", 
                  color: "#fff", padding: 12, borderRadius: "50%", cursor: "pointer", zIndex: 10 
                }}
              >
                <ChevronLeft size={24} />
              </button>

              <button 
                onClick={(e) => { e.stopPropagation(); setCurrentIndex((i) => (i < images.length - 1 ? i + 1 : 0)); }}
                style={{ 
                  position: "absolute", right: 24, top: "50%", transform: "translateY(-50%)", 
                  background: "rgba(0,0,0,0.6)", border: "1px solid rgba(255,255,255,0.2)", 
                  color: "#fff", padding: 12, borderRadius: "50%", cursor: "pointer", zIndex: 10 
                }}
              >
                <ChevronRight size={24} />
              </button>
            </>
          )}

          {/* Render Stage */}
          <div 
            style={{ 
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg) scaleX(${isFlipped ? -1 : 1})`, 
              filter: isInverted ? "invert(1) hue-rotate(180deg)" : "none",
              transition: isDragging ? "none" : "transform 0.15s ease-out, filter 0.2s ease",
              transformOrigin: "center center",
              maxHeight: "85vh",
              maxWidth: "85vw",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}
          >
            {isDicom ? (
              <>
                {isLoadingDicom && (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, color: "#94a3b8" }}>
                    <RefreshCw size={32} style={{ animation: "dicom-spin 1s linear infinite" }} />
                    <span style={{ fontSize: "0.85rem" }}>Decoding DICOM pixel data…</span>
                    <style>{`@keyframes dicom-spin { to { transform: rotate(360deg); } }`}</style>
                  </div>
                )}
                {!isLoadingDicom && renderError && (
                  <div
                    style={{
                      display: "flex", flexDirection: "column", alignItems: "center", gap: 12,
                      maxWidth: 420, textAlign: "center", padding: 24, color: "#fca5a5",
                      background: "rgba(127,29,29,0.15)", border: "1px solid rgba(248,113,113,0.3)", borderRadius: 8,
                    }}
                  >
                    <AlertTriangle size={32} />
                    <span style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>{renderError}</span>
                  </div>
                )}
                {/* Always mounted (just hidden while loading / on error): the decoder
                    draws into canvasRef.current, which must exist by the time the
                    file has loaded — unmounting it behind the spinner left it null
                    and the render silently did nothing. */}
                <canvas
                  ref={canvasRef}
                  style={{
                    display: isLoadingDicom || renderError ? "none" : "block",
                    maxWidth: "82vw",
                    maxHeight: "82vh",
                    borderRadius: 8,
                    boxShadow: "0 0 30px rgba(0,0,0,0.8)",
                  }}
                />
              </>
            ) : (
              <ScanImage
                src={currentImg.url}
                mimeType={currentImg.mimeType}
                alt={currentImg.name}
                style={{ 
                  maxHeight: "82vh", 
                  maxWidth: "82vw", 
                  objectFit: "contain", 
                  borderRadius: 8, 
                  boxShadow: "0 0 40px rgba(0,0,0,0.8)" 
                }} 
              />
            )}
          </div>

          {/* DICOM Header Overlay Drawer */}
          {showMetadata && (
            <div 
              style={{ 
                position: "absolute", right: 24, top: 24, bottom: 24, width: 320, 
                background: "rgba(15,23,42,0.95)", border: "1px solid rgba(255,255,255,0.15)", 
                borderRadius: "var(--radius-md)", padding: 20, overflowY: "auto", zIndex: 20 
              }}
            >
              <div style={{ fontWeight: 700, fontSize: "0.95rem", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: 10, marginBottom: 14 }}>
                📄 DICOM Metadata Attributes
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: "0.82rem" }}>
                {Object.entries(dicomTags).map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: 4 }}>
                    <span style={{ color: "#94a3b8" }}>{k}:</span>
                    <span style={{ fontWeight: 600, color: "#38bdf8" }}>{v}</span>
                  </div>
                ))}
                {currentImg.caption && (
                  <div style={{ marginTop: 10, padding: 10, background: "rgba(255,255,255,0.05)", borderRadius: 6 }}>
                    <span style={{ color: "#94a3b8", display: "block", fontSize: "0.75rem" }}>Technician Caption:</span>
                    <span style={{ color: "#f8fafc" }}>{currentImg.caption}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Thumbnail Series Bar */}
        <div 
          style={{ 
            padding: "12px 24px", 
            background: "rgba(15, 23, 42, 0.95)", 
            borderTop: "1px solid rgba(255,255,255,0.1)", 
            display: "flex", 
            alignItems: "center", 
            gap: 12, 
            overflowX: "auto" 
          }}
        >
          {images.map((img, idx) => (
            <div 
              key={img.id} 
              onClick={() => setCurrentIndex(idx)}
              style={{ 
                width: 60, height: 60, borderRadius: 6, overflow: "hidden", 
                border: idx === currentIndex ? "2px solid #0d9488" : "1px solid rgba(255,255,255,0.2)", 
                cursor: "pointer", opacity: idx === currentIndex ? 1 : 0.6, 
                position: "relative", flexShrink: 0 
              }}
            >
              {img.isDicom || img.name?.toLowerCase().endsWith(".dcm") ? (
                <div style={{ width: "100%", height: "100%", background: "#1e293b", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.65rem", fontWeight: 700, color: "#38bdf8" }}>
                  DICOM
                </div>
              ) : (
                <ScanImage src={img.url} mimeType={img.mimeType} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              )}
            </div>
          ))}
          {currentImg?.caption && (
            <div style={{ marginLeft: 16, fontSize: "0.82rem", color: "#94a3b8" }}>
              Caption: <b style={{ color: "#fff" }}>{currentImg.caption}</b>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
