"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

export type VerifyDocType =
  | "MEDICAL_REPORT"
  | "BIRTH_CERTIFICATE"
  | "DEATH_CERTIFICATE"
  | "INVOICE"
  | "RECEIPT"
  | "INVESTIGATION"
  | "CONSENT";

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
export function VerificationQR({ type, id, size = 76 }: VerificationQRProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !id) {
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    const url = `${window.location.origin}/verify/${type}/${id}`;
    QRCode.toDataURL(url, { width: size, margin: 1 })
      .then((d) => { if (!cancelled) setDataUrl(d); })
      .catch(() => { if (!cancelled) setDataUrl(null); });
    return () => { cancelled = true; };
  }, [type, id, size]);

  if (!dataUrl) return null;

  return (
    <div style={{ textAlign: "center", flexShrink: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={dataUrl} alt="Scan to verify this document" width={size} height={size} />
      <div style={{ fontSize: "0.6rem", color: "#64748b", marginTop: 2, fontFamily: "sans-serif" }}>Scan to verify</div>
    </div>
  );
}
