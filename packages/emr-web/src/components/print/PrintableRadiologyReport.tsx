import React from 'react';
import { useAuthStore } from '@/store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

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

    const hospitalName = settings?.HOSPITAL_NAME || "Horama Specialist Hospital";
    const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
    const hospitalPhone = settings?.HOSPITAL_PHONE || "+234 800 000 0000";
    const hospitalEmail = settings?.HOSPITAL_EMAIL || "contact@horamahospital.com";

    return (
      <div ref={ref} style={{ padding: "40px 50px", fontFamily: "'Inter', sans-serif", color: "#000", background: "#fff", minHeight: "100vh" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 30 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <img src="/logo.jpg" alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8 }} />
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
          <h2 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#111", borderBottom: "2px solid #000", paddingBottom: 8, textTransform: "uppercase" }}>{radResult.service?.name}</h2>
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
          <div style={{ marginBottom: 40 }}>
            <h3 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: 12 }}>Findings</h3>
            <div style={{ 
              fontSize: "0.95rem", 
              lineHeight: "1.6", 
              whiteSpace: "pre-wrap",
              padding: "16px",
              background: "#fafafa",
              borderLeft: "4px solid #333"
            }}>
              {typeof radResult.resultData === 'object' && radResult.resultData !== null 
                ? JSON.stringify(radResult.resultData, null, 2) 
                : (radResult.result || "No structured findings recorded.")}
            </div>
          </div>
        ) : (
          <div style={{ padding: 20, border: "1px dashed #ccc", marginBottom: 40, textAlign: "center", color: "#666" }}>
            <p style={{ margin: 0, fontSize: "0.9rem" }}>This scan is currently pending or the report has not been finalized.</p>
          </div>
        )}

        {/* Radiologist Signature */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 40 }}>
          <div style={{ textAlign: "center", width: "250px" }}>
            <div style={{ borderBottom: "1px solid #000", height: 40, marginBottom: 8 }}></div>
            <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{radResult.performedBy?.firstName} {radResult.performedBy?.lastName}</div>
            <div style={{ fontSize: "0.8rem", color: "#555" }}>Consultant Radiologist</div>
          </div>
        </div>
        
        {/* Footer */}
        <div style={{ marginTop: 60, fontSize: "0.8rem", color: "#555", textAlign: "center", borderTop: "1px solid #eee", paddingTop: 20 }}>
          <p>Please consult your physician for interpretation of this report.</p>
          <p>Generated by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
        </div>
      </div>
    );
  }
);
PrintableRadiologyReport.displayName = 'PrintableRadiologyReport';
