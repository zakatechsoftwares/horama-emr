"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { hospitalLogo } from "@/lib/hospital";

interface VerifyResult {
  valid: boolean;
  hospitalName?: string;
  documentType?: string;
  referenceNo?: string;
  issuedAt?: string;
  status?: string;
  patientName?: string;
  hospitalNumber?: string;
  issuedBy?: string;
  detail?: string;
  error?: string;
}

// Public, unauthenticated page — reached by scanning a printed document's QR code.
// Lives outside the (dashboard) route group on purpose, so it renders with no login
// gate for whoever is holding the paper.
export default function VerifyPage() {
  const params = useParams<{ type: string; id: string }>();

  const { data, isLoading, isError } = useQuery<VerifyResult>({
    queryKey: ["verify", params.type, params.id],
    queryFn: async () => {
      try {
        const hospital = new URLSearchParams(window.location.search).get("hospital");
        const res = await api.get(`/verify/${params.type}/${params.id}`, hospital ? { params: { hospital } } : undefined);
        return res.data;
      } catch (err: any) {
        if (err.response?.data) return err.response.data;
        throw err;
      }
    },
  });

  const valid = data?.valid === true;

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="glass" style={{ width: "100%", maxWidth: 460, padding: 32, borderRadius: 16, textAlign: "center" }}>
        <img src={hospitalLogo()} alt="Hospital Logo" width={64} height={64} style={{ objectFit: "contain", borderRadius: 8, marginBottom: 16 }} />

        {isLoading && (
          <div style={{ color: "var(--text-muted)", padding: "24px 0" }}>Checking document…</div>
        )}

        {!isLoading && isError && (
          <>
            <div style={{ fontSize: "2.5rem" }}>⚠️</div>
            <h1 style={{ fontSize: "1.2rem", margin: "12px 0 4px" }}>Could Not Verify</h1>
            <p style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              Something went wrong while checking this document. Please try again shortly.
            </p>
          </>
        )}

        {!isLoading && !isError && !valid && (
          <>
            <div style={{ fontSize: "2.5rem" }}>✗</div>
            <h1 style={{ fontSize: "1.2rem", margin: "12px 0 4px", color: "var(--red-400)" }}>Document Not Found</h1>
            <p style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              This QR code doesn&apos;t match any document on record. It may be invalid, or the document may have been withdrawn.
            </p>
          </>
        )}

        {!isLoading && valid && data && (
          <>
            <div style={{ fontSize: "2.5rem" }}>✓</div>
            <h1 style={{ fontSize: "1.2rem", margin: "12px 0 4px", color: "var(--green-400)" }}>Genuine Document</h1>
            <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 20 }}>
              This matches an official record at {data.hospitalName}.
            </p>

            <div style={{ textAlign: "left", background: "rgba(255,255,255,0.04)", border: "1px solid var(--border-color)", borderRadius: 10, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
              <Row label="Document Type" value={data.documentType} />
              <Row label="Reference No" value={data.referenceNo} mono />
              {data.patientName && <Row label="Patient" value={data.patientName} />}
              {data.hospitalNumber && <Row label="Hospital No" value={data.hospitalNumber} mono />}
              {data.detail && <Row label="Details" value={data.detail} />}
              {data.issuedBy && <Row label="Issued By" value={data.issuedBy} />}
              {data.issuedAt && <Row label="Date" value={new Date(data.issuedAt).toLocaleDateString("en-GB")} />}
              {data.status && <Row label="Status" value={data.status.replace(/_/g, " ")} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: "0.85rem" }}>
      <span style={{ color: "var(--text-muted)" }}>{label}</span>
      <span style={{ fontWeight: 600, textAlign: "right", fontFamily: mono ? "monospace" : undefined }}>{value}</span>
    </div>
  );
}
