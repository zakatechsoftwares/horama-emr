"use client";
import { formatAge } from "@emr/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useParams, useRouter } from "next/navigation";
import { hospitalDetail } from "@/lib/hospital";
import { VerificationQR } from "@/components/print/VerificationQR";

export default function DischargeSummaryDocumentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const { data: admission, isLoading } = useQuery({
    queryKey: ["admission", id],
    queryFn: () => api.get(`/inpatient/admissions/${id}`).then((r) => r.data),
  });

  const { data: settings } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((res) => res.data),
  });

  const hospitalName = settings?.HOSPITAL_NAME || "HORAMA SPECIALIST HOSPITAL";
  const hospitalAddress = settings?.HOSPITAL_ADDRESS || hospitalDetail("address", "12 Hospital Road, Medical District, Ikeja, Lagos State");
  const hospitalPhone = settings?.HOSPITAL_PHONE || hospitalDetail("phone", "+234 (0) 800 123 4567");

  if (isLoading || !admission) {
    return (
      <>
        <TopBar title="Discharge Document" />
        <div className="page-content" style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
          <span style={{ color: "var(--text-muted)" }}>Loading document...</span>
        </div>
      </>
    );
  }

  if (admission.status !== "DISCHARGED" || !admission.dischargeSummary) {
    return (
      <>
        <TopBar title="Discharge Document" />
        <div className="page-content">
          <div className="glass" style={{ padding: 40, textAlign: "center", maxWidth: 600, margin: "0 auto" }}>
            <h2 style={{ color: "var(--text-primary)" }}>Not Discharged</h2>
            <p style={{ color: "var(--text-muted)", marginBottom: 24 }}>This patient has not been formally discharged yet.</p>
            <button className="btn btn-primary" onClick={() => router.push(`/inpatient/${id}/discharge`)}>
              Write Discharge Summary
            </button>
          </div>
        </div>
      </>
    );
  }

  let summary: any = {};
  try {
    summary = JSON.parse(admission.dischargeSummary);
  } catch (e) {
    summary = { clinicalSummary: admission.dischargeSummary }; // Fallback for legacy text
  }

  // Recorded server-side at discharge (POST /inpatient/admissions/:id/discharge);
  // absent on summaries written before that, which print with a blank name.
  const dischargedBy: string = summary.dischargedBy?.name
    ? `${summary.dischargedBy.role === "DOCTOR" ? "Dr. " : ""}${summary.dischargedBy.name}`
    : "";

  return (
    <>
      <TopBar 
        title="Discharge Document" 
        subtitle={`${admission.patient?.firstName} ${admission.patient?.lastName}`} 
      />
      
      <div className="page-content" style={{ paddingBottom: 60 }}>
        
        {/* Actions Bar */}
        <div className="no-print" style={{ maxWidth: 800, margin: "0 auto 20px", display: "flex", justifyContent: "space-between" }}>
          <button className="btn btn-secondary" onClick={() => router.back()}>← Back</button>
          <button className="btn btn-primary" onClick={() => window.print()}>🖨️ Print Document</button>
        </div>

        {/* Printable Document Sheet */}
        <div className="glass printable-sheet" style={{ 
          maxWidth: 800, 
          margin: "0 auto", 
          padding: "40px 60px",
          background: "#fff",
          color: "#000",
          borderRadius: 8
        }}>
          
          {/* Header */}
          <div style={{ textAlign: "center", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 24 }}>
            <h1 style={{ margin: "0 0 8px", fontSize: "1.8rem", color: "#000" }}>{hospitalName}</h1>
            <div style={{ fontSize: "0.9rem", color: "#333" }}>{hospitalAddress} • Contact: {hospitalPhone}</div>
            <h2 style={{ margin: "20px 0 0", fontSize: "1.4rem", color: "#000", textTransform: "uppercase" }}>Medical Discharge Summary</h2>
          </div>

          {/* Patient Demographics */}
          <div className="overflow-x-auto"><table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 24, fontSize: "0.9rem" }}>
            <tbody>
              <tr>
                <td style={{ padding: "6px 0", width: "15%" }}><strong>Patient Name:</strong></td>
                <td style={{ padding: "6px 0", width: "35%" }}>{admission.patient?.firstName} {admission.patient?.lastName}</td>
                <td style={{ padding: "6px 0", width: "20%" }}><strong>Hospital No:</strong></td>
                <td style={{ padding: "6px 0", width: "30%" }}>{admission.patient?.hospitalNumber}</td>
              </tr>
              <tr>
                <td style={{ padding: "6px 0" }}><strong>Age/Gender:</strong></td>
                <td style={{ padding: "6px 0" }}>
                  {admission.patient?.dob ? formatAge(admission.patient.dob, { estimated: admission.patient.dobEstimated }) + " / " : ""}
                  {admission.patient?.gender}
                </td>
                <td style={{ padding: "6px 0" }}><strong>Payment Type:</strong></td>
                <td style={{ padding: "6px 0" }}>{admission.patient?.paymentType?.replace("_", " ")}</td>
              </tr>
              <tr>
                <td style={{ padding: "6px 0" }}><strong>Admission Date:</strong></td>
                <td style={{ padding: "6px 0" }}>{new Date(admission.admissionDate).toLocaleDateString("en-GB")}</td>
                <td style={{ padding: "6px 0" }}><strong>Discharge Date:</strong></td>
                <td style={{ padding: "6px 0" }}>{admission.dischargeDate ? new Date(admission.dischargeDate).toLocaleDateString("en-GB") : ""}</td>
              </tr>
              <tr>
                <td style={{ padding: "6px 0" }}><strong>Ward/Bed:</strong></td>
                <td style={{ padding: "6px 0" }}>{admission.ward?.name} (Bed {admission.bed?.bedNo})</td>
                <td style={{ padding: "6px 0" }}><strong>Discharged By:</strong></td>
                <td style={{ padding: "6px 0" }}>{dischargedBy || "—"}</td>
              </tr>
            </tbody>
          </table></div>

          {/* Clinical Content */}
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            
            {summary.admissionDiagnosis && (
              <div>
                <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Admission Diagnosis</h4>
                <div style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>{summary.admissionDiagnosis}</div>
              </div>
            )}

            {summary.principalDiagnosis && (
              <div>
                <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Principal Discharge Diagnosis</h4>
                <div style={{ fontSize: "0.9rem", lineHeight: 1.5, fontWeight: "bold" }}>{summary.principalDiagnosis}</div>
              </div>
            )}

            <div>
              <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Clinical Summary & Hospital Course</h4>
              <div style={{ fontSize: "0.9rem", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                {summary.clinicalSummary}
              </div>
            </div>

            {summary.keyInvestigations && (
              <div>
                <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Key Investigations & Results</h4>
                <div style={{ fontSize: "0.9rem", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                  {summary.keyInvestigations}
                </div>
              </div>
            )}

            {summary.ttoMedications && (
              <div>
                <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Discharge Medications (TTO)</h4>
                <div style={{ fontSize: "0.9rem", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                  {summary.ttoMedications}
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: 40 }}>
              {summary.dischargeCondition && (
                <div style={{ flex: 1 }}>
                  <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Condition on Discharge</h4>
                  <div style={{ fontSize: "0.9rem" }}>{summary.dischargeCondition}</div>
                </div>
              )}
              {summary.followUpPlan && (
                <div style={{ flex: 1 }}>
                  <h4 style={{ margin: "0 0 4px", fontSize: "1rem", color: "#000", textDecoration: "underline" }}>Follow-up Plan</h4>
                  <div style={{ fontSize: "0.9rem" }}>{summary.followUpPlan}</div>
                </div>
              )}
            </div>

          </div>

          {/* Signatures */}
          <div style={{ marginTop: 60, display: "flex", justifyContent: "space-between" }}>
            <div style={{ width: 250, textAlign: "center" }}>
              <div style={{ borderBottom: "1px solid #000", height: 40, marginBottom: 8 }}></div>
              <div style={{ fontSize: "0.85rem", fontWeight: "bold" }}>Discharging Doctor</div>
              {dischargedBy && <div style={{ fontSize: "0.85rem", marginTop: 2 }}>{dischargedBy}</div>}
            </div>
            <div style={{ width: 250, textAlign: "center" }}>
              <div style={{ borderBottom: "1px solid #000", height: 40, marginBottom: 8 }}></div>
              <div style={{ fontSize: "0.85rem", fontWeight: "bold" }}>Patient / Relative</div>
            </div>
          </div>

          {/* Scan to confirm this summary matches a genuine hospital record (no clinical details on the check page). */}
          <div style={{ marginTop: 32, display: "flex", alignItems: "center", gap: 14, pageBreakInside: "avoid" }}>
            <VerificationQR type="DISCHARGE_SUMMARY" id={admission.id} />
            <div style={{ fontSize: "0.75rem", color: "#444", lineHeight: 1.4 }}>
              <div style={{ fontWeight: 700 }}>Verify this document</div>
              <div>Scan the QR code to confirm this discharge summary was issued by the hospital.</div>
              <div>Reference: ADM-{String(admission.id).slice(0, 8).toUpperCase()}</div>
            </div>
          </div>

        </div>
      </div>
      <style dangerouslySetInnerHTML={{__html: `
        @media print {
          body { background: white; }
          .sidebar, .top-bar, .no-print { display: none !important; }
          .page-content { padding: 0 !important; margin: 0 !important; }
          .printable-sheet { padding: 0 !important; border: none !important; box-shadow: none !important; max-width: 100% !important; }
        }
      `}} />
    </>
  );
}
