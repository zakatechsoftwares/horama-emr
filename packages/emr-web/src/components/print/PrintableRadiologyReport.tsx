import React from 'react';
import { useAuthStore } from '@/store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { VerificationQR } from './VerificationQR';
import { ScanImage } from '../ScanImage';
import { hospitalName as defaultHospitalName, hospitalLogo, hospitalDetail } from "@/lib/hospital";

interface PrintableRadiologyReportProps {
  radResult: any;
}

export const PrintableRadiologyReport = React.forwardRef<HTMLDivElement, PrintableRadiologyReportProps>(
  ({ radResult }, ref) => {
    const { user } = useAuthStore();
    const { data: settings } = useQuery({
      queryKey: ["app-settings"],
      queryFn: () => api.get("/settings").then((res) => res.data),
    });

    const inv = radResult.invoice;
    const patient = inv?.patient || radResult.encounter?.patient;
    const isCompleted = radResult.status === "COMPLETED";

    if (!patient) return null;

    const hospitalName = settings?.HOSPITAL_NAME || defaultHospitalName();
    const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
    const hospitalPhone = settings?.HOSPITAL_PHONE || hospitalDetail("phone", "+234 800 000 0000");
    const hospitalEmail = settings?.HOSPITAL_EMAIL || hospitalDetail("email", "contact@horamahospital.com");

    const findingsText = radResult.resultData?.findings || radResult.result || "No detailed findings recorded.";
    const impressionText = radResult.resultData?.impression || "";
    const imagesList = Array.isArray(radResult.resultData?.images) ? radResult.resultData.images : [];

    return (
      <div ref={ref} style={{ padding: "40px 50px", fontFamily: "'Inter', sans-serif", color: "#000", background: "#fff", minHeight: "100vh" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 30 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <img src={hospitalLogo()} alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8 }} />
            <div>
              <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800, color: "#111" }}>{hospitalName}</h1>
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "#555" }}>{hospitalTagline}</p>
              <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#555" }}>Email: {hospitalEmail} | Tel: {hospitalPhone}</p>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>Radiology Report</h2>
            {inv && <div style={{ fontSize: "1rem", fontWeight: 600, marginTop: 8 }}>#{inv.invoiceNo}</div>}
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Report Date: {new Date(radResult.completedAt || radResult.createdAt).toLocaleDateString()}</div>
          </div>
        </div>

        {/* Patient Details */}
        <div style={{ marginBottom: 30, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Patient Information</h3>
            <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{patient.firstName} {patient.lastName}</div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Hospital No: {patient.hospitalNumber}</div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Gender: {patient.gender} | DOB: {new Date(patient.dob).toLocaleDateString()}</div>
          </div>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Clinical Information</h3>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Test Status: <span style={{ fontWeight: "bold", color: isCompleted ? "#059669" : "#e11d48" }}>{radResult.status}</span></div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Authorized By: {radResult.performedBy?.firstName} {radResult.performedBy?.lastName}</div>
            {radResult.encounter?.doctor && (
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Referring Doctor: Dr. {radResult.encounter.doctor.firstName} {radResult.encounter.doctor.lastName}</div>
            )}
          </div>
        </div>

        {/* Scan Name */}
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#111", borderBottom: "2px solid #000", paddingBottom: 8, textTransform: "uppercase" }}>🩻 {radResult.service?.name}</h2>
        </div>

        {/* Clinical Notes / Indication */}
        {radResult.notes && (
          <div style={{ marginBottom: 20 }}>
            <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: 6 }}>Clinical Indication</h3>
            <p style={{ margin: 0, fontSize: "0.95rem", lineHeight: "1.5" }}>{radResult.notes}</p>
          </div>
        )}

        {/* Findings */}
        {isCompleted ? (
          <>
            <div style={{ marginBottom: 24 }}>
              <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Radiological Findings</h3>
              <div style={{ 
                fontSize: "0.95rem", 
                lineHeight: "1.6", 
                whiteSpace: "pre-wrap",
                padding: "16px",
                background: "#f8fafc",
                borderRadius: 6,
                borderLeft: "4px solid #0f172a"
              }}>
                {findingsText}
              </div>
            </div>

            {impressionText && (
              <div style={{ marginBottom: 28 }}>
                <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Impression / Conclusion</h3>
                <div style={{ 
                  fontSize: "0.95rem", 
                  lineHeight: "1.6", 
                  whiteSpace: "pre-wrap",
                  padding: "14px 16px",
                  background: "#f1f5f9",
                  borderRadius: 6,
                  borderLeft: "4px solid #0284c7"
                }}>
                  {impressionText}
                </div>
              </div>
            )}

            {/* Attached Key Scan Images */}
            {imagesList.length > 0 && (
              <div style={{ marginBottom: 30, pageBreakInside: "avoid" }}>
                <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: 12, textTransform: "uppercase", letterSpacing: 0.5 }}>Attached Diagnostic Scans ({imagesList.length})</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
                  {imagesList.map((img: any) => (
                    <div key={img.id} style={{ border: "1px solid #cbd5e1", borderRadius: 6, padding: 8, textAlign: "center", background: "#f8fafc" }}>
                      {img.isDicom || img.name?.toLowerCase().endsWith(".dcm") ? (
                        <div style={{ height: 120, background: "#0f172a", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", color: "#38bdf8", fontWeight: 700, fontSize: "0.8rem" }}>
                          🩻 DICOM SCAN DATA
                        </div>
                      ) : (
                        <ScanImage src={img.url} mimeType={img.mimeType} alt={img.name} style={{ height: 120, width: "100%", objectFit: "contain", borderRadius: 4, background: "#000" }} />
                      )}
                      <div style={{ fontSize: "0.75rem", color: "#475569", marginTop: 6, fontWeight: 600 }}>{img.caption || img.name}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div style={{ padding: 20, border: "1px dashed #ccc", marginBottom: 40, textAlign: "center", color: "#666" }}>
            <p style={{ margin: 0, fontSize: "0.9rem" }}>This scan is currently pending or the report has not been finalized.</p>
          </div>
        )}

        {/* Radiologist Signature */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 40, pageBreakInside: "avoid" }}>
          <div style={{ textAlign: "center", width: "250px" }}>
            <div style={{ borderBottom: "1px solid #000", height: 40, marginBottom: 8 }}></div>
            <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{radResult.performedBy?.firstName || "Consultant"} {radResult.performedBy?.lastName || "Radiologist"}</div>
            <div style={{ fontSize: "0.8rem", color: "#555" }}>Department of Radiology & Imaging</div>
          </div>
        </div>
        
        {/* Footer */}
        <div style={{ marginTop: 40, display: "flex", justifyContent: "center", alignItems: "center", gap: 16, borderTop: "1px solid #eee", paddingTop: 20 }}>
          <VerificationQR type="INVESTIGATION" id={radResult.id} />
          <div style={{ fontSize: "0.8rem", color: "#555", textAlign: "center" }}>
            <p style={{ margin: 0 }}>Please consult your physician for clinical correlation and interpretation of this diagnostic report.</p>
            <p style={{ margin: "4px 0 0" }}>Generated by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
          </div>
        </div>
      </div>
    );
  }
);
PrintableRadiologyReport.displayName = 'PrintableRadiologyReport';
