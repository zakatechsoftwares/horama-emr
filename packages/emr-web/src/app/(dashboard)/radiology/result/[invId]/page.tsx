"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useReactToPrint } from "react-to-print";
import { PrintableRadiologyReport } from "@/components/print/PrintableRadiologyReport";
import { RadiologyImageViewer, RadiologyImageItem } from "@/components/radiology/RadiologyImageViewer";
import toast from "react-hot-toast";
import { Upload, Trash2, Eye, FileText, Image as ImageIcon } from "lucide-react";

export default function RadiologyResultPage() {
  const { invId } = useParams<{ invId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const [findings, setFindings] = useState("");
  const [impression, setImpression] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState("");
  const [captionInput, setCaptionInput] = useState("");

  // Viewer Modal State
  const [viewerOpen, setViewerOpen] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  const { data: inv, refetch } = useQuery({
    queryKey: ["investigation", invId],
    queryFn: () => api.get(`/investigations/${invId}`).then((r) => r.data),
  });

  const isCompleted = inv?.status === "COMPLETED";

  // Pre-fill findings and impression if editing or viewing
  useEffect(() => {
    if (inv?.resultData) {
      if (inv.resultData.findings) setFindings(inv.resultData.findings);
      if (inv.resultData.impression) setImpression(inv.resultData.impression);
    }
  }, [inv]);

  const attachedImages: RadiologyImageItem[] = Array.isArray(inv?.resultData?.images) ? inv.resultData.images : [];

  // File Upload Handler for DICOM & Scan Images
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingImage(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const isDicom = file.name.toLowerCase().endsWith(".dcm") || file.type.includes("dicom");

        const reader = new FileReader();
        const base64Promise = new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
        });
        reader.readAsDataURL(file);

        const base64Data = await base64Promise;

        await api.post(`/investigations/${invId}/upload-image`, {
          base64Data,
          mimeType: file.type || (isDicom ? "application/dicom" : "image/png"),
          filename: file.name,
          caption: captionInput || file.name,
        });
      }

      toast.success("Radiology scan image(s) uploaded successfully!");
      setCaptionInput("");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to upload image");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleDeleteImage = async (imageId: string) => {
    if (!window.confirm("Are you sure you want to remove this scan image from the report?")) return;
    try {
      await api.delete(`/investigations/${invId}/image/${imageId}`);
      toast.success("Image removed.");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete image");
    }
  };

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
        result: impression,
        resultData: { 
          findings, 
          impression,
          images: attachedImages,
        } 
      });
      toast.success("Radiology report saved!");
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

  return (
    <>
      <TopBar
        title={isCompleted ? "Diagnostic Imaging Report" : "Enter Diagnostic Imaging Report"}
        subtitle={inv ? `${inv.service?.name} — ${inv.encounter?.patient ? inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName : ''}` : "Loading..."}
      />
      <div className="page-content" style={{ overflowY: "auto", paddingBottom: 60 }}>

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

        <div className="glass animate-fade-up" style={{ maxWidth: 880, margin: "0 auto", padding: 28 }}>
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
                  justify: "space-between",
                  alignItems: "flex-start",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: "1.05rem", marginBottom: 4 }}>
                    🩻 {inv.service?.name}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                    Patient: <b>{inv.encounter?.patient ? inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName : ''}</b> (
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

          {/* Radiology Image / DICOM Attachments Section */}
          <div style={{ marginBottom: 28, padding: 20, borderRadius: "var(--radius-md)", background: "rgba(0,0,0,0.02)", border: "1px solid var(--border-color)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: "0.95rem", display: "flex", alignItems: "center", gap: 8 }}>
                  <ImageIcon size={18} color="#0284c7" /> Diagnostic Imaging & DICOM Attachments ({attachedImages.length})
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                  Upload X-Ray, Ultrasound, CT, MRI scans or DICOM (.dcm) files
                </div>
              </div>

              {attachedImages.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setActiveImageIndex(0);
                    setViewerOpen(true);
                  }}
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <Eye size={14} /> Open Medical Viewer
                </button>
              )}
            </div>

            {/* Image Gallery Cards */}
            {attachedImages.length > 0 ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 12, marginBottom: 16 }}>
                {attachedImages.map((img, idx) => (
                  <div 
                    key={img.id}
                    style={{ 
                      borderRadius: "var(--radius-sm)", 
                      overflow: "hidden", 
                      border: "1px solid var(--border-color)", 
                      background: "var(--bg-card)",
                      position: "relative",
                      display: "flex",
                      flexDirection: "column"
                    }}
                  >
                    <div 
                      onClick={() => {
                        setActiveImageIndex(idx);
                        setViewerOpen(true);
                      }}
                      style={{ height: 100, cursor: "pointer", position: "relative", overflow: "hidden", background: "#0f172a" }}
                    >
                      {img.isDicom || img.name?.toLowerCase().endsWith(".dcm") ? (
                        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.75rem", fontWeight: 700, color: "#38bdf8", flexDirection: "column", gap: 4 }}>
                          <span>🩻</span>
                          <span>DICOM .DCM</span>
                        </div>
                      ) : (
                        <img src={img.url} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      )}
                      <span className="badge badge-teal" style={{ position: "absolute", bottom: 4, right: 4, fontSize: "0.65rem", background: "rgba(0,0,0,0.7)" }}>
                        👁️ View
                      </span>
                    </div>

                    <div style={{ padding: "6px 8px", fontSize: "0.72rem", color: "var(--text-muted)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap", maxWidth: 90 }} title={img.name}>
                        {img.name}
                      </span>
                      {!isCompleted && (
                        <button 
                          type="button" 
                          onClick={() => handleDeleteImage(img.id)}
                          style={{ background: "none", border: "none", color: "var(--red-400)", cursor: "pointer", padding: 2 }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: "20px 0", textAlign: "center", color: "var(--text-muted)", fontSize: "0.82rem", fontStyle: "italic" }}>
                📷 No scan images or DICOM files attached to this report yet.
              </div>
            )}

            {/* Upload Selector */}
            {!isCompleted && (
              <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12 }}>
                <input 
                  type="text"
                  className="form-control"
                  placeholder="Optional caption for scan..."
                  value={captionInput}
                  onChange={(e) => setCaptionInput(e.target.value)}
                  style={{ flex: 1, fontSize: "0.82rem" }}
                />

                <label 
                  className="btn btn-secondary" 
                  style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 6, fontSize: "0.82rem", whiteSpace: "nowrap" }}
                >
                  <Upload size={14} /> {uploadingImage ? "Uploading..." : "Upload Scan / DICOM"}
                  <input 
                    type="file" 
                    accept="image/*,.dcm,application/dicom" 
                    multiple 
                    onChange={handleFileUpload} 
                    disabled={uploadingImage}
                    style={{ display: "none" }} 
                  />
                </label>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <label className="form-label" style={{ marginBottom: 0 }}>Radiological Findings *</label>
                
                {/* GE Voluson Biometrics Auto-Fill */}
                {!isCompleted && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: "0.78rem", color: "#0d9488", borderColor: "#0d9488", display: "flex", alignItems: "center", gap: 4 }}
                    onClick={() => {
                      const bio = inv?.resultData?.volusonBiometrics || attachedImages.find(i => (i as any).biometrics)?.biometrics;
                      if (bio && Object.keys(bio).length > 0) {
                        const bioText = `OBSTETRIC ULTRASOUND BIOMETRICS (GE VOLUSON SCANNER):\n` +
                          (bio.bpd ? `• Biparietal Diameter (BPD): ${bio.bpd}\n` : "") +
                          (bio.fl ? `• Femur Length (FL): ${bio.fl}\n` : "") +
                          (bio.ac ? `• Abdominal Circumference (AC): ${bio.ac}\n` : "") +
                          (bio.hc ? `• Head Circumference (HC): ${bio.hc}\n` : "") +
                          (bio.ga ? `• Gestational Age (GA): ${bio.ga}\n` : "") +
                          (bio.edd ? `• Estimated Date of Delivery (EDD): ${bio.edd}\n` : "") +
                          (bio.afi ? `• Amniotic Fluid Index (AFI): ${bio.afi}\n` : "");
                        
                        setFindings((prev) => prev ? `${prev}\n\n${bioText}` : bioText);
                        toast.success("GE Voluson biometrics auto-filled into findings!");
                      } else {
                        // Sample template fallback for GE Voluson OB/GYN Ultrasound
                        const templateText = `OBSTETRIC ULTRASOUND BIOMETRICS (GE VOLUSON SCANNER):\n• Single live intrauterine fetus in cephalic presentation.\n• Biparietal Diameter (BPD): 78.4 mm\n• Femur Length (FL): 58.2 mm\n• Abdominal Circumference (AC): 264.1 mm\n• Head Circumference (HC): 282.5 mm\n• Gestational Age (GA): 31w+4d\n• Estimated Date of Delivery (EDD): 2026-09-24\n• Amniotic Fluid Index (AFI): 14.2 cm (Normal)\n• Placenta: Posterior, High-lying, Grade II maturation.\n• Fetal Heart Rate: 142 bpm (Regular rhythm).`;
                        setFindings((prev) => prev ? `${prev}\n\n${templateText}` : templateText);
                        toast.success("GE Voluson Obstetric Scan template loaded!");
                      }
                    }}
                  >
                    📡 Auto-Fill Voluson Biometrics
                  </button>
                )}
              </div>
              <textarea
                className="form-control"
                rows={10}
                value={isCompleted ? inv?.resultData?.findings : findings}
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

      {/* Interactive Medical Viewer Modal */}
      {viewerOpen && (
        <RadiologyImageViewer 
          images={attachedImages}
          initialIndex={activeImageIndex}
          onClose={() => setViewerOpen(false)}
          title={inv?.service?.name}
          patientName={inv?.encounter?.patient ? `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}` : ""}
        />
      )}
    </>
  );
}
