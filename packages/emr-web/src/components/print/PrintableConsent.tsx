"use client";
import React, { forwardRef, useEffect, useState } from "react";
import { demoThumbprint } from "@/lib/demoThumbprint";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { ProcedureConsent } from "@/lib/api/consents";
import { VerificationQR } from "./VerificationQR";

interface Props {
  consent: ProcedureConsent;
}

const PrintableConsent = forwardRef<HTMLDivElement, Props>(({ consent }, ref) => {
  const { user } = useAuthStore();
  const { data: settings } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((r) => r.data),
  });

  // Sample hospital: the scan exists only in the browser tab that took it (see lib/demoThumbprint).
  const [demoThumb, setDemoThumb] = useState<string | null>(null);
  useEffect(() => {
    setDemoThumb((consent as any).fingerprintStatus === "DEMO" ? demoThumbprint(consent.id) : null);
  }, [consent.id, (consent as any).fingerprintStatus]);

  const hospitalName = settings?.HOSPITAL_NAME || "Sample Specialist Hospital";
  const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
  const hospitalPhone = settings?.HOSPITAL_PHONE || "";
  const hospitalEmail = settings?.HOSPITAL_EMAIL || "";
  const hospitalAddress = settings?.HOSPITAL_ADDRESS || "";

  const captureLabel: Record<string, string> = {
    DIGITAL_SIGNATURE: "Digital Signature",
    BIOMETRIC_THUMB: "Biometric Thumbprint",
    UNSIGNED: "Physical Signature (Paper Only)",
  };

  return (
    <div
      ref={ref}
      style={{
        fontFamily: "'Times New Roman', serif",
        fontSize: "12pt",
        lineHeight: 1.6,
        color: "#000",
        background: "#fff",
        padding: "40px 60px",
        minHeight: "100vh",
        maxWidth: 800,
        margin: "0 auto",
      }}
    >
      {/* Hospital Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          borderBottom: "3px solid #000",
          paddingBottom: 16,
          marginBottom: 24,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img
            src="/logo.jpg"
            alt="Logo"
            width={70}
            height={70}
            style={{ objectFit: "contain" }}
          />
          <div>
            <div style={{ fontSize: "1.5rem", fontWeight: 900, letterSpacing: 0.5 }}>{hospitalName}</div>
            {hospitalTagline && (
              <div style={{ fontSize: "0.9rem", fontStyle: "italic", color: "#444" }}>{hospitalTagline}</div>
            )}
            {hospitalAddress && <div style={{ fontSize: "0.8rem", color: "#555" }}>{hospitalAddress}</div>}
            {(hospitalPhone || hospitalEmail) && (
              <div style={{ fontSize: "0.8rem", color: "#555" }}>
                {hospitalPhone && `Tel: ${hospitalPhone}`}
                {hospitalPhone && hospitalEmail && " | "}
                {hospitalEmail && `Email: ${hospitalEmail}`}
              </div>
            )}
          </div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              border: "2px solid #000",
              padding: "8px 20px",
              fontWeight: 900,
              fontSize: "1rem",
              textTransform: "uppercase",
              letterSpacing: 2,
            }}
          >
            CONSENT FORM
          </div>
          <div style={{ fontSize: "0.8rem", marginTop: 6, color: "#444" }}>
            Date: {new Date(consent.consentDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
          </div>
          <div style={{ fontSize: "0.8rem", color: "#444" }}>
            Ref: CNS-{consent.id.slice(-8).toUpperCase()}
          </div>
        </div>
      </div>

      {/* Patient Details */}
      <div style={{ marginBottom: 20, padding: "12px 16px", border: "1px solid #ccc", background: "#fafafa" }}>
        <div
          style={{ fontWeight: 700, marginBottom: 8, fontSize: "0.95rem", textTransform: "uppercase", borderBottom: "1px solid #ccc", paddingBottom: 4 }}
        >
          Patient Information
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            <tr>
              <td style={{ padding: "3px 0", width: "35%", fontWeight: 600 }}>Patient Name:</td>
              <td style={{ padding: "3px 0" }}>
                {consent.patient
                  ? `${consent.patient.firstName} ${consent.patient.lastName}`
                  : consent.patientName}
              </td>
              <td style={{ padding: "3px 0", width: "30%", fontWeight: 600 }}>Hospital No:</td>
              <td style={{ padding: "3px 0" }}>{consent.patient?.hospitalNumber || "—"}</td>
            </tr>
            {consent.patient?.gender && (
              <tr>
                <td style={{ padding: "3px 0", fontWeight: 600 }}>Gender:</td>
                <td>{consent.patient.gender}</td>
                <td style={{ fontWeight: 600 }}>Date of Birth:</td>
                <td>
                  {consent.patient?.dob
                    ? new Date(consent.patient.dob).toLocaleDateString("en-GB")
                    : "—"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Procedure Details */}
      <div style={{ marginBottom: 18 }}>
        <div style={{ fontWeight: 700, fontSize: "1rem", textTransform: "uppercase", marginBottom: 8, borderBottom: "1.5px solid #000", paddingBottom: 4 }}>
          1. Nature of Procedure
        </div>
        <p style={{ margin: "0 0 4px" }}>
          <strong>Procedure:</strong> {consent.procedureName}
        </p>
        <p style={{ margin: "0 0 4px" }}>
          <strong>Anaesthesia Type(s):</strong> {consent.anaesthesiaTypes?.length > 0 ? consent.anaesthesiaTypes.join(", ") : "None / Not Specified"}
        </p>
        <div style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{consent.procedureDetails}</div>
      </div>

      <div style={{ marginBottom: 18 }}>
        <div style={{ fontWeight: 700, fontSize: "1rem", textTransform: "uppercase", marginBottom: 8, borderBottom: "1.5px solid #000", paddingBottom: 4 }}>
          2. Risks & Possible Complications
        </div>
        <div style={{ whiteSpace: "pre-wrap" }}>{consent.risksAndComplications}</div>
      </div>

      {consent.alternatives && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontWeight: 700, fontSize: "1rem", textTransform: "uppercase", marginBottom: 8, borderBottom: "1.5px solid #000", paddingBottom: 4 }}>
            3. Alternative Treatments
          </div>
          <div style={{ whiteSpace: "pre-wrap" }}>{consent.alternatives}</div>
        </div>
      )}

      {/* Declaration */}
      <div style={{ marginBottom: 24, padding: "14px 16px", border: "2px solid #000", background: "#fffbeb" }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>DECLARATION</div>
        <p style={{ margin: 0, lineHeight: 1.7 }}>
          I, <strong>{consent.patientName}</strong>
          {consent.relationship && consent.relationship !== "Self"
            ? `, acting as ${consent.relationship} of the above-named patient,`
            : ","}{" "}
          hereby voluntarily give my consent to the performance of the above-described procedure. I confirm that the
          nature of the procedure, its risks, complications, and alternatives have been explained to me in a language I
          understand, and I have had the opportunity to ask questions.
        </p>
        <div style={{ marginTop: 10, fontWeight: 600, color: consent.consentGiven ? "#15803d" : "#b45309" }}>
          Consent Status: {consent.consentGiven ? "✅ CONSENT GIVEN" : "⚠️ CONSENT PENDING / NOT YET CONFIRMED"}
        </div>
      </div>

      {/* Signature area */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 24, marginBottom: 32 }}>
        {/* Patient/Relative signature */}
        <div style={{ textAlign: "center" }}>
          <div style={{ border: "1px solid #000", height: 90, marginBottom: 6, display: "flex", alignItems: "center", justifyContent: "center", background: "#fafafa" }}>
            {consent.captureMethod === "DIGITAL_SIGNATURE" && consent.signatureImage ? (
              <img
                src={consent.signatureImage}
                alt="Patient Signature"
                style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
              />
            ) : consent.captureMethod === "BIOMETRIC_THUMB" ? (
              demoThumb ? (
                <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <img src={demoThumb} alt="Thumbprint (demo)" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", filter: "contrast(1.2)" }} />
                  <span style={{ position: "absolute", bottom: 2, left: 0, right: 0, fontSize: "0.6rem", color: "#b45309", background: "rgba(255,255,255,0.8)" }}>DEMO · shown from this browser, not saved</span>
                </div>
              ) : (
                <small>DEMO ONLY · {({SEALED:"Encrypted record",DEMO:"Test marker only",LEGACY:"Legacy record",CHECK_REQUIRED:"Review required"} as Record<string,string>)[(consent as any).fingerprintStatus] || "Unavailable"}<br/>{consent.id}</small>
              )
            ) : (
              <span style={{ fontSize: "0.75rem", color: "#aaa" }}>Physical signature only</span>
            )}
          </div>
          <div style={{ fontSize: "0.82rem", fontWeight: 600 }}>
            {consent.patientName}
            {consent.relationship && consent.relationship !== "Self" && (
              <div style={{ fontWeight: 400, color: "#666" }}>({consent.relationship})</div>
            )}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#666" }}>
            Patient / Consenting Relative
          </div>
          <div style={{ fontSize: "0.72rem", color: "#666", marginTop: 2 }}>
            Capture: {captureLabel[consent.captureMethod]}
          </div>
        </div>

        {/* Witness */}
        <div style={{ textAlign: "center" }}>
          <div style={{ border: consent.witnessSignatureImage ? "1px solid #000" : "none", borderBottom: "1px solid #000", height: 90, marginBottom: 6, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {consent.witnessSignatureImage && (
              <img
                src={consent.witnessSignatureImage}
                alt="Witness Signature"
                style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
              />
            )}
          </div>
          <div style={{ fontSize: "0.82rem", fontWeight: 600 }}>
            {consent.witnessName || "______________________"}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#666" }}>Witness</div>
        </div>

        {/* Doctor */}
        <div style={{ textAlign: "center" }}>
          <div style={{ border: consent.captureMethod !== "UNSIGNED" ? "1px solid #000" : "none", borderBottom: "1px solid #000", height: 90, marginBottom: 6, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {consent.captureMethod !== "UNSIGNED" && (
              <div style={{ color: "#16a34a", fontSize: "0.75rem", border: "2px dashed #16a34a", padding: "4px 8px", borderRadius: 4, transform: "rotate(-5deg)", fontWeight: 700 }}>
                ELECTRONICALLY SIGNED<br/>
                {new Date(consent.createdAt).toLocaleDateString("en-GB")}
              </div>
            )}
          </div>
          <div style={{ fontSize: "0.82rem", fontWeight: 600 }}>
            {consent.createdBy
              ? `Dr. ${consent.createdBy.firstName} ${consent.createdBy.lastName}`
              : "______________________"}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#666" }}>Attending Doctor</div>
        </div>
      </div>

      {/* Footer */}
      <div
        style={{
          borderTop: "1px solid #ccc",
          paddingTop: 12,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 16,
        }}
      >
        <VerificationQR type="CONSENT" id={consent.id} />
        <div style={{ fontSize: "0.75rem", color: "#777", textAlign: "center" }}>
          <p style={{ margin: 0 }}>
            This consent form was generated electronically by {hospitalName}.
          </p>
          <p style={{ margin: "4px 0 0" }}>
            Printed by {user ? `${user.firstName} ${user.lastName}` : "System"} on{" "}
            {new Date().toLocaleString("en-GB")}
          </p>
        </div>
      </div>
    </div>
  );
});

PrintableConsent.displayName = "PrintableConsent";
export default PrintableConsent;
