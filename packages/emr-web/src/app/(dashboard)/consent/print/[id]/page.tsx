"use client";
import { useParams, useRouter } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { consentApi } from "@/lib/api/consents";
import PrintableConsent from "@/components/print/PrintableConsent";
import { TopBar } from "@/components/TopBar";

export default function ConsentPrintPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack();
  const printRef = useRef<HTMLDivElement>(null);

  const { data: consent, isLoading } = useQuery({
    queryKey: ["consent", id],
    queryFn: () => consentApi.getOne(id),
  });

  const handlePrint = useReactToPrint({ contentRef: printRef, documentTitle: `Consent-${id}` });

  if (isLoading) {
    return (
      <>
        <TopBar title="Consent Document" />
        <div className="page-content" style={{ textAlign: "center", padding: 80, color: "var(--text-muted)" }}>
          Loading consent document...
        </div>
      </>
    );
  }

  if (!consent) {
    return (
      <>
        <TopBar title="Consent Document" />
        <div className="page-content" style={{ textAlign: "center", padding: 80, color: "var(--text-muted)" }}>
          Consent not found.
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar
        title={`Consent: ${consent.procedureName}`}
        subtitle={consent.patient ? `${consent.patient.firstName} ${consent.patient.lastName}` : consent.patientName}
      />
      <div className="page-content" style={{ paddingBottom: 60 }}>
        {/* Actions */}
        <div className="no-print" style={{ maxWidth: 820, margin: "0 auto 20px", display: "flex", gap: 12, justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={() => goBack(`/doctor/patients/${consent.patientId}`)}>
            ← Back
          </button>
          <button className="btn btn-primary" onClick={() => handlePrint()}>
            🖨️ Print Consent Form
          </button>
        </div>

        {/* Preview card */}
        <div
          className="glass"
          style={{ maxWidth: 820, margin: "0 auto", background: "#fff", borderRadius: 10, overflow: "hidden" }}
        >
          <PrintableConsent ref={printRef} consent={consent} />
        </div>
      </div>

      <style>{`
        @media print {
          .sidebar, .top-bar, .no-print { display: none !important; }
          .page-content { padding: 0 !important; margin: 0 !important; }
          .glass { border: none !important; box-shadow: none !important; border-radius: 0 !important; max-width: 100% !important; }
        }
      `}</style>
    </>
  );
}
