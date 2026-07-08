"use client";
import { useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { PrintableRadiologyReport } from "@/components/print/PrintableRadiologyReport";
import toast from "react-hot-toast";

export default function RadiologyResultPage() {
  const { invId } = useParams<{ invId: string }>();
  const router = useRouter();
  
  const [findings, setFindings] = useState("");
  const [impression, setImpression] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const { data: inv } = useQuery({
    queryKey: ["investigation", invId],
    queryFn: () => api.get(`/investigations/${invId}`).then((r) => r.data),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!findings.trim() || !impression.trim()) {
      setError("Findings and Impression are required");
      return;
    }
    
    setLoading(true);
    setError("");
    try {
      await api.patch(`/investigations/${invId}/result`, { 
        result: impression, // High level summary goes to the main 'result' column
        resultData: { 
          findings, 
          impression 
        } 
      });
      router.push("/radiology/queue");
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save report");
    } finally {
      setLoading(false);
    }
  };

  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `RadiologyReport-${inv?.invoiceNo || invId}`,
  });

  const [sharingDoc, setSharingDoc] = useState(false);
  const handleShareWhatsappDocument = async () => {
    const patient = inv?.encounter?.patient || inv?.invoice?.patient;
    if (!patient?.phone) {
      toast("Patient does not have a phone number registered.");
      return;
    }
    
    try {
      setSharingDoc(true);
      const html2pdf = (await import("html2pdf.js")).default;
      const element = printRef.current;
      if (!element) throw new Error("Document not ready");
  
      const clone = element.cloneNode(true) as HTMLElement;
      clone.style.display = "block";
      clone.style.position = "absolute";
      clone.style.left = "-9999px";
      document.body.appendChild(clone);
  
      const opt = {
        margin:       10,
        filename:     `RadiologyReport-${inv?.invoiceNo || invId}.pdf`,
        image:        { type: 'jpeg' as const, quality: 0.98 },
        html2canvas:  { scale: 2, useCORS: true },
        jsPDF:        { unit: 'mm' as const, format: 'a4' as const, orientation: 'portrait' as const }
      };
  
      const pdfBase64 = await html2pdf().set(opt).from(clone).outputPdf('datauristring');
      document.body.removeChild(clone);
  
      await api.post("/whatsapp/send-document", {
        phone: patient.phone,
        base64: pdfBase64,
        filename: `RadiologyReport-${inv?.invoiceNo || invId}.pdf`,
        caption: `Hello ${patient.firstName}, please find attached your Radiology Report from Horama Specialist Hospital.`
      });
  
      toast.success("Radiology Report PDF sent successfully via WhatsApp!");
    } catch (error: any) {
      toast.error("Failed to send document: " + (error.response?.data?.error || error.message));
    } finally {
      setSharingDoc(false);
    }
  };

  const urgencyColor: Record<string, string> = {
    STAT: "badge-red",
    URGENT: "badge-amber",
    ROUTINE: "badge-slate",
  };

  const isCompleted = inv?.status === "COMPLETED";

  return (
    <>
      <TopBar
        title={isCompleted ? "Diagnostic Imaging Report" : "Enter Diagnostic Imaging Report"}
        subtitle={inv ? `${inv.service?.name} — ${inv.encounter?.patient ? inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName : ''}` : "Loading..."}
      />
      <div className="page-content">

        {isCompleted && (
          <div style={{ display: "none" }}>
            <PrintableRadiologyReport ref={printRef} radResult={inv} />
          </div>
        )}

        {isCompleted && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16, gap: 12 }}>
            <button className="btn btn-secondary" onClick={() => handlePrint()} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)" }}>
              🖨️ Print / Save PDF
            </button>
            <button className="btn btn-secondary" onClick={handleShareWhatsappDocument} disabled={sharingDoc} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)", color: "var(--teal-400)" }}>
              {sharingDoc ? "⏳ Sending..." : "📱 Share via WhatsApp"}
            </button>
          </div>
        )}

        <div className="glass animate-fade-up" style={{ maxWidth: 800, padding: 28 }}>
          {/* Investigation info */}
          {inv && (
            <div
              style={{
                padding: "16px 20px",
                borderRadius: "var(--radius-md)",
                background: "rgba(26,94,140,0.07)",
                border: "1px solid rgba(26,94,140,0.2)",
                marginBottom: 24,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 4 }}>
                    {inv.service?.name}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    Patient: {inv.encounter?.patient ? inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName : ''} (
                    {inv.encounter?.patient?.hospitalNumber})
                  </div>
                  {inv.encounter?.doctor && (
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      Requesting doctor: Dr. {inv.encounter.doctor.firstName + ' ' + inv.encounter.doctor.lastName}
                    </div>
                  )}
                  {inv.notes && (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: "0.8rem",
                        color: "var(--text-secondary)",
                        padding: "6px 10px",
                        background: "rgba(255,255,255,0.04)",
                        borderRadius: "var(--radius-sm)",
                      }}
                    >
                      📝 Indications/Notes: {inv.notes}
                    </div>
                  )}
                </div>
                <span
                  className={`badge ${urgencyColor[inv.urgency] || "badge-slate"}`}
                >
                  {inv.urgency}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div
              style={{
                padding: "12px 16px",
                background: "rgba(239,68,68,0.12)",
                border: "1px solid rgba(239,68,68,0.2)",
                borderRadius: "var(--radius-md)",
                color: "var(--red-400)",
                marginBottom: 20,
                fontSize: "0.875rem",
              }}
            >
              ⚠️ {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 24 }}>
              <label className="form-label" style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Radiological Findings *</span>
              </label>
              <textarea
                className="form-control"
                rows={10}
                value={isCompleted ? inv.resultData?.findings : findings}
                onChange={(e) => setFindings(e.target.value)}
                placeholder="Detailed description of observations, measurements, and anatomical findings..."
                required
                disabled={isCompleted}
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <label className="form-label">Impression / Conclusion *</label>
              <textarea
                className="form-control"
                rows={4}
                value={isCompleted ? inv.resultData?.impression : impression}
                onChange={(e) => setImpression(e.target.value)}
                placeholder="Final diagnosis, impression, or summary..."
                required
                disabled={isCompleted}
              />
            </div>

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => router.push("/radiology/queue")}
              >
                Cancel
              </button>
              {!isCompleted && (
                <button type="submit" className="btn btn-primary" disabled={loading || !inv}>
                  {loading ? "Saving..." : "Submit Report"}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
