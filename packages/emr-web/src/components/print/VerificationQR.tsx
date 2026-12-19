"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { hospitalCode } from "@/lib/hospital";

export type VerifyDocType =
  | "MEDICAL_REPORT"
  | "BIRTH_CERTIFICATE"
  | "DEATH_CERTIFICATE"
  | "INVOICE"
  | "RECEIPT"
  | "INVESTIGATION"
  | "LAB_REPORT"
  | "CONSENT"
  | "DISCHARGE_SUMMARY";

interface VerificationQRProps {
  type: VerifyDocType;
  id: string | undefined | null;
  size?: number;
}

// Links a printed document to its public verification page (app/verify/[type]/[id])
// via a scannable QR code, so whoever holds the paper — an employer, a registry, an
// HMO desk — can confirm it matches a genuine hospital record without needing an EMR
// login. Generated client-side (no round trip to the server beyond the print data
// the component already has) from the document's own id, which every consumer here
// already holds at render time.
export function VerificationQR({ type, id, size = 128 }: VerificationQRProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !id) {
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    // Cloud: the link names the issuing hospital so the public check looks in the right hospital.
    const code = hospitalCode();
    const url = `${window.location.origin}/verify/${type}/${id}${code ? `?hospital=${encodeURIComponent(code)}` : ""}`;
    // margin is in QR "modules" (blocks), not pixels — the spec requires at least a
    // 4-module quiet zone around the code for scanners to even detect it; the
    // library's own default is 4. An earlier margin:1 + size:76 here rendered a QR
    // too small and too tight for a phone camera to reliably lock onto on a printed
    // page, even though it looked fine on screen. Sized up to 128px (a printed A4 at
    // 96dpi puts this at ~3.4cm — comfortably scannable at arm's length) and bumped
    // to errorCorrectionLevel "H" (~30% damage tolerance) so toner fade, a fold, or a
    // hospital stamp landing near the code doesn't break the scan.
    QRCode.toDataURL(url, { width: size, margin: 4, errorCorrectionLevel: "H" })
      .then((d) => { if (!cancelled) setDataUrl(d); })
      .catch(() => { if (!cancelled) setDataUrl(null); });
    return () => { cancelled = true; };
  }, [type, id, size]);

  // Reserve the QR's space while it's being generated, so a print layout measured
  // in the meantime (see lib/printLayout) doesn't shift once it appears.
  if (!dataUrl) {
    return (
      <div style={{ textAlign: "center", flexShrink: 0 }} data-qr-pending="">
        <div style={{ width: size, height: size }} />
        <div style={{ fontSize: "0.6rem", marginTop: 2, visibility: "hidden" }}>Scan to verify</div>
      </div>
    );
  }

  return (
    <div style={{ textAlign: "center", flexShrink: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={dataUrl} alt="Scan to verify this document" width={size} height={size} />
      <div style={{ fontSize: "0.6rem", color: "#64748b", marginTop: 2, fontFamily: "sans-serif" }}>Scan to verify</div>
    </div>
  );
}
