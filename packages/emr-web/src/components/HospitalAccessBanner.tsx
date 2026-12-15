"use client";

import { useEffect, useState } from "react";
import { CLOUD } from "@/lib/hospital";
import { onHospitalAccess, readHospitalAccess, type HospitalAccess } from "@/lib/hospitalAccess";

// Zakatech EMR Cloud: a quiet banner instead of a pop-up — red when the hospital is read-only,
// amber when a trial, plan or grace period is about to end.
export function HospitalAccessBanner() {
  const [access, setAccess] = useState<HospitalAccess>({ mode: "full", notice: "" });
  useEffect(() => {
    if (!CLOUD) return;
    setAccess(readHospitalAccess());
    return onHospitalAccess(() => setAccess(readHospitalAccess()));
  }, []);
  if (!CLOUD || (access.mode === "full" && !access.notice)) return null;
  const readOnly = access.mode === "read-only";
  return (
    <div role="status" style={{
      padding: "10px 16px", fontSize: "0.88rem", lineHeight: 1.45,
      background: readOnly ? "rgba(220, 38, 38, 0.14)" : "rgba(245, 158, 11, 0.14)",
      borderBottom: `1px solid ${readOnly ? "rgba(220, 38, 38, 0.45)" : "rgba(245, 158, 11, 0.45)"}`,
      color: "var(--text-primary)",
    }}>
      <strong>{readOnly ? "Read-only: " : "Renewal due: "}</strong>
      {access.notice}
    </div>
  );
}
