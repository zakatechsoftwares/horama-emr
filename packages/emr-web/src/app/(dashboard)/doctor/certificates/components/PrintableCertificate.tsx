"use client";

import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useReactToPrint } from "react-to-print";
import { api } from "@/lib/api";

interface PrintableCertificateProps {
  type: "MEDICAL_REPORT" | "BIRTH" | "DEATH";
  data: any;
  onClose: () => void;
}

export function PrintableCertificate({ type, data, onClose }: PrintableCertificateProps) {
  const { data: settings } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((res) => res.data),
  });

  const hospitalName = settings?.HOSPITAL_NAME || "HORAMA SPECIALIST HOSPITAL";
  const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Official Clinical Certification Unit";
  const hospitalAddress = settings?.HOSPITAL_ADDRESS || "12 Hospital Road, Medical District, Ikeja, Lagos State";
  const hospitalPhone = settings?.HOSPITAL_PHONE || "+234 (0) 800 123 4567";
  const hospitalEmail = settings?.HOSPITAL_EMAIL || "contact@horamahospital.com";

  // Same printing mechanism as components/print/PrintableReceipt.tsx: react-to-print
  // prints only this ref's content directly, rather than calling window.print() on
  // the whole page and relying on a CSS class to hide everything else (the on-screen
  // control header below used exactly that — className="no-print" — and it printed
  // anyway for a while because nothing defined what that class should do). Ref'ing
  // just the document body makes the control header structurally unprintable rather
  // than dependent on a stylesheet rule staying correct.
  const bodyRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: bodyRef,
    documentTitle: `Certificate-${data?.certificateNo || "Print"}`,
  });

  if (!data) return null;

  return (
    <div className="modal-backdrop" style={{ background: "rgba(0,0,0,0.85)" }}>
      <div
        className="glass animate-fade-up"
        style={{
          width: "850px",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "#fff",
          color: "#1e293b",
          padding: 0,
          borderRadius: 12,
          boxShadow: "0 25px 50px -12px rgba(0,0,0,0.5)",
        }}
      >
        {/* On-screen-only control header — outside bodyRef, so react-to-print never
            sees it regardless of any CSS. className="no-print" kept as a harmless
            defensive backup in case anything else ever calls window.print() on this
            page. */}
        <div
          className="no-print"
          style={{
            padding: "16px 24px",
            background: "#0f172a",
            color: "#fff",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTopLeftRadius: 12,
            borderTopRightRadius: 12,
          }}
        >
          <div style={{ fontWeight: 600, fontSize: "1rem" }}>
            📄 Official Certificate Document Preview ({data.certificateNo})
          </div>
          <div style={{ display: "flex", gap: 12 }}>
            <button className="btn btn-secondary btn-sm" onClick={onClose}>
              Close
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => handlePrint()}>
              🖨️ Print Certificate
            </button>
          </div>
        </div>

        {/* PRINT DOCUMENT BODY — only this ref is sent to react-to-print. color is set
            explicitly here (like PrintableReceipt.tsx's own root does) rather than left
            to inherit from the "glass" wrapper above — most of the text below sets no
            color of its own, and inheriting through this app's global dark theme
            (body text defaults to white) left it invisible on this white background. */}
        <div ref={bodyRef} id="printable-certificate-body" style={{ padding: "40px 48px", fontFamily: "Georgia, serif", color: "#1e293b" }}>
          
          {/* Document Header */}
          <div style={{ borderBottom: "3px double #0f172a", paddingBottom: 20, marginBottom: 28 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16 }}>
              <img src="/logo.jpg" alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8, flexShrink: 0 }} />
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: "1.8rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1, color: "#0f172a" }}>
                  {hospitalName}
                </div>
                <div style={{ fontSize: "0.9rem", color: "#475569", marginTop: 4, fontFamily: "sans-serif" }}>
                  {hospitalAddress} · Tel: {hospitalPhone} · Email: {hospitalEmail}
                </div>
                <div style={{ fontSize: "0.85rem", color: "#0f172a", marginTop: 2, fontWeight: 600, fontFamily: "sans-serif" }}>
                  {hospitalTagline}
                </div>
              </div>
            </div>
          </div>

          {/* 1. MEDICAL REPORT DOCUMENT */}
          {type === "MEDICAL_REPORT" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20, fontSize: "0.85rem", fontFamily: "sans-serif" }}>
                <div><strong>Ref No:</strong> <span style={{ fontFamily: "monospace" }}>{data.certificateNo}</span></div>
                <div><strong>Date Issued:</strong> {new Date(data.createdAt).toLocaleDateString("en-GB")}</div>
              </div>

              <div style={{ textAlign: "center", fontSize: "1.4rem", fontWeight: 700, textDecoration: "underline", marginBottom: 24, textTransform: "uppercase" }}>
                OFFICIAL MEDICAL REPORT / CERTIFICATE
              </div>

              <div style={{ fontSize: "1rem", lineHeight: 1.8, marginBottom: 20 }}>
                This is to certify that patient <strong>{data.patient?.firstName} {data.patient?.lastName}</strong> (Hospital No: <code>{data.patient?.hospitalNumber}</code>, Gender: {data.patient?.gender || "—"}, DOB: {data.patient?.dob ? new Date(data.patient.dob).toLocaleDateString("en-GB") : "—"}) has been under medical evaluation at this healthcare facility.
              </div>

              <div style={{ background: "#f8fafc", borderLeft: "4px solid #0f172a", padding: 16, marginBottom: 20, fontFamily: "sans-serif" }}>
                <div style={{ fontSize: "0.8rem", fontWeight: 700, textTransform: "uppercase", color: "#475569" }}>Report Type:</div>
                <div style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a" }}>{data.reportType.replace(/_/g, " ")}</div>
              </div>

              <div style={{ marginBottom: 20 }}>
                <h4 style={{ fontSize: "1.05rem", fontWeight: 700, borderBottom: "1px solid #cbd5e1", paddingBottom: 4, marginBottom: 8, fontFamily: "sans-serif" }}>Clinical Findings & Summary</h4>
                <div style={{ whiteSpace: "pre-wrap", fontSize: "0.95rem" }}>{data.clinicalSummary}</div>
              </div>

              {data.diagnosis && (
                <div style={{ marginBottom: 20 }}>
                  <h4 style={{ fontSize: "1.05rem", fontWeight: 700, borderBottom: "1px solid #cbd5e1", paddingBottom: 4, marginBottom: 8, fontFamily: "sans-serif" }}>Diagnosis</h4>
                  <div style={{ fontSize: "0.95rem" }}>{data.diagnosis}</div>
                </div>
              )}

              {data.sickLeaveDays && (
                <div style={{ background: "#fef2f2", border: "1px solid #fecaca", padding: "12px 16px", borderRadius: 6, marginBottom: 20, fontFamily: "sans-serif" }}>
                  <strong style={{ color: "#991b1b" }}>Approved Sick Leave:</strong> Patient is granted <strong>{data.sickLeaveDays} days</strong> of sick leave starting from <strong>{data.startDate ? new Date(data.startDate).toLocaleDateString("en-GB") : "today"}</strong> to <strong>{data.endDate ? new Date(data.endDate).toLocaleDateString("en-GB") : "—"}</strong>.
                </div>
              )}

              {data.recommendations && (
                <div style={{ marginBottom: 24 }}>
                  <h4 style={{ fontSize: "1.05rem", fontWeight: 700, borderBottom: "1px solid #cbd5e1", paddingBottom: 4, marginBottom: 8, fontFamily: "sans-serif" }}>Doctor's Recommendations</h4>
                  <div style={{ whiteSpace: "pre-wrap", fontSize: "0.95rem" }}>{data.recommendations}</div>
                </div>
              )}

              {/* Signature Block */}
              <div style={{ marginTop: 60, display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontFamily: "sans-serif" }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ borderBottom: "1px solid #000", width: 220, marginBottom: 4, height: 40 }} />
                  <div style={{ fontSize: "0.8rem", color: "#64748b" }}>Official Hospital Stamp / Watermark</div>
                </div>

                <div style={{ textAlign: "center" }}>
                  <div style={{ borderBottom: "1px solid #000", width: 220, marginBottom: 4, height: 40, display: "flex", alignItems: "center", justifyContent: "center", fontStyle: "italic", fontFamily: "cursive", fontSize: "1.1rem" }}>
                    Dr. {data.doctor?.firstName} {data.doctor?.lastName}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>Dr. {data.doctor?.firstName} {data.doctor?.lastName}</div>
                  <div style={{ fontSize: "0.8rem", color: "#475569" }}>Attending Medical Officer</div>
                </div>
              </div>
            </div>
          )}

          {/* 2. BIRTH CERTIFICATE DOCUMENT */}
          {type === "BIRTH" && (
            <div style={{ border: "8px double #0284c7", padding: 24, borderRadius: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16, fontSize: "0.85rem", fontFamily: "sans-serif" }}>
                <div><strong>Cert No:</strong> <span style={{ fontFamily: "monospace" }}>{data.certificateNo}</span></div>
                <div><strong>Registration Date:</strong> {new Date(data.createdAt).toLocaleDateString("en-GB")}</div>
              </div>

              <div style={{ textAlign: "center", fontSize: "1.6rem", fontWeight: 800, color: "#0369a1", marginBottom: 24, letterSpacing: 2 }}>
                OFFICIAL CERTIFICATE OF BIRTH
              </div>

              <div style={{ fontSize: "1.05rem", lineHeight: 2, textAlign: "center", marginBottom: 28 }}>
                This is to certify that according to the hospital records, a baby named<br />
                <span style={{ fontSize: "1.4rem", fontWeight: 800, color: "#0f172a", borderBottom: "2px solid #0284c7", padding: "0 12px" }}>{data.childName}</span><br />
                was born at <strong>{data.placeOfBirth || "Horama Specialist Hospital"}</strong> on <strong>{new Date(data.dateOfBirth).toLocaleDateString("en-GB")}</strong> at <strong>{data.timeOfBirth || "—"}</strong>.
              </div>

              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, background: "#f0f9ff", padding: 20, borderRadius: 8, marginBottom: 28, fontFamily: "sans-serif", fontSize: "0.9rem" }}>
                <div><strong>Sex / Gender:</strong> {data.sex}</div>
                <div><strong>Birth Weight:</strong> {data.birthWeightKg ? `${data.birthWeightKg} kg` : "—"}</div>
                <div><strong>Mother's Full Name:</strong> {data.motherName}</div>
                <div><strong>Father's Full Name:</strong> {data.fatherName || "Not stated"}</div>
                <div><strong>Mode of Delivery:</strong> {data.deliveryMode || "SVD"}</div>
                <div><strong>Mother's Hospital No:</strong> {data.motherPatient?.hospitalNumber || "—"}</div>
              </div>

              {/* Signature Block */}
              <div style={{ marginTop: 40, display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontFamily: "sans-serif" }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ borderBottom: "1px solid #000", width: 200, marginBottom: 4, height: 40 }} />
                  <div style={{ fontSize: "0.8rem", color: "#64748b" }}>Official Seal</div>
                </div>

                <div style={{ textAlign: "center" }}>
                  <div style={{ borderBottom: "1px solid #000", width: 220, marginBottom: 4, height: 40, display: "flex", alignItems: "center", justifyContent: "center", fontStyle: "italic", fontFamily: "cursive" }}>
                    Dr. {data.attendingDoctor?.firstName || "Doctor"} {data.attendingDoctor?.lastName || ""}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>Attending Medical Practitioner / Midwife</div>
                </div>
              </div>
            </div>
          )}

          {/* 3. DEATH CERTIFICATE DOCUMENT */}
          {type === "DEATH" && (
            <div style={{ border: "4px solid #1e293b", padding: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16, fontSize: "0.85rem", fontFamily: "sans-serif" }}>
                <div><strong>Reg No:</strong> <span style={{ fontFamily: "monospace" }}>{data.certificateNo}</span></div>
                <div><strong>Issuance Date:</strong> {new Date(data.createdAt).toLocaleDateString("en-GB")}</div>
              </div>

              <div style={{ textAlign: "center", fontSize: "1.4rem", fontWeight: 800, color: "#0f172a", marginBottom: 24, letterSpacing: 1, textTransform: "uppercase" }}>
                MEDICAL CERTIFICATE OF CAUSE OF DEATH
              </div>

              <div style={{ fontSize: "1rem", lineHeight: 1.8, marginBottom: 20 }}>
                This is to certify that <strong>{data.patient?.firstName} {data.patient?.lastName}</strong> (Hospital No: <code>{data.patient?.hospitalNumber}</code>, Gender: {data.patient?.gender || "—"}, DOB: {data.patient?.dob ? new Date(data.patient.dob).toLocaleDateString("en-GB") : "—"}) passed away at this hospital on <strong>{new Date(data.dateOfDeath).toLocaleDateString("en-GB")}</strong> at <strong>{data.timeOfDeath || "—"}</strong>.
              </div>

              <div style={{ background: "#f8fafc", border: "1px solid #cbd5e1", padding: 20, borderRadius: 6, marginBottom: 24, fontFamily: "sans-serif" }}>
                <h4 style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0f172a", marginBottom: 12, borderBottom: "1px solid #cbd5e1", paddingBottom: 4 }}>Causes of Death Assessment</h4>
                <div style={{ marginBottom: 10 }}>
                  <strong style={{ fontSize: "0.85rem", color: "#475569" }}>1. Immediate Cause of Death:</strong>
                  <div style={{ fontSize: "0.95rem", fontWeight: 600, color: "#991b1b" }}>{data.immediateCause}</div>
                </div>
                {data.antecedentCauses && (
                  <div style={{ marginBottom: 10 }}>
                    <strong style={{ fontSize: "0.85rem", color: "#475569" }}>2. Antecedent Causes (due to or as a consequence of):</strong>
                    <div style={{ fontSize: "0.9rem" }}>{data.antecedentCauses}</div>
                  </div>
                )}
                {data.underlyingCauses && (
                  <div style={{ marginBottom: 10 }}>
                    <strong style={{ fontSize: "0.85rem", color: "#475569" }}>3. Underlying Conditions:</strong>
                    <div style={{ fontSize: "0.9rem" }}>{data.underlyingCauses}</div>
                  </div>
                )}
                <div style={{ marginTop: 12, paddingTop: 8, borderTop: "1px dashed #cbd5e1" }}>
                  <strong style={{ fontSize: "0.85rem", color: "#475569" }}>Manner of Death:</strong> <span style={{ fontWeight: 700 }}>{data.mannerOfDeath}</span>
                </div>
              </div>

              {/* Signature Block */}
              <div style={{ marginTop: 40, display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontFamily: "sans-serif" }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ borderBottom: "1px solid #000", width: 200, marginBottom: 4, height: 40 }} />
                  <div style={{ fontSize: "0.8rem", color: "#64748b" }}>Hospital Stamp & Registration</div>
                </div>

                <div style={{ textAlign: "center" }}>
                  <div style={{ borderBottom: "1px solid #000", width: 220, marginBottom: 4, height: 40, display: "flex", alignItems: "center", justifyContent: "center", fontStyle: "italic", fontFamily: "cursive" }}>
                    Dr. {data.certifyingDoctor?.firstName} {data.certifyingDoctor?.lastName}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>Certifying Medical Practitioner</div>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
