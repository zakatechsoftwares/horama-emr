"use client";
import { useState, useEffect, useMemo } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { PrintableLabReport } from "@/components/print/PrintableLabReport";

const LAB_TEMPLATES: Record<string, { key: string; label: string; unit: string; refRange: string }[]> = {
  "Full Blood Count (FBC)": [
    { key: "wbc", label: "White Blood Cells (WBC)", unit: "× 10⁹/L", refRange: "4.0 – 11.0" },
    { key: "rbc", label: "Red Blood Cells (RBC)", unit: "× 10¹²/L", refRange: "4.2 – 5.4" },
    { key: "hb", label: "Hemoglobin (Hb)", unit: "g/dL", refRange: "12.0 – 16.0" },
    { key: "pcv", label: "Packed Cell Volume (PCV)", unit: "%", refRange: "37 – 47" },
    { key: "mcv", label: "Mean Corpuscular Volume (MCV)", unit: "fL", refRange: "80 – 100" },
    { key: "mch", label: "Mean Corpuscular Hemoglobin (MCH)", unit: "pg", refRange: "27 – 33" },
    { key: "plt", label: "Platelets", unit: "× 10⁹/L", refRange: "150 – 400" },
  ],
  "Basic Metabolic Panel (BMP)": [
    { key: "sodium", label: "Sodium (Na+)", unit: "mmol/L", refRange: "135 – 145" },
    { key: "potassium", label: "Potassium (K+)", unit: "mmol/L", refRange: "3.5 – 5.0" },
    { key: "chloride", label: "Chloride (Cl-)", unit: "mmol/L", refRange: "98 – 106" },
    { key: "bicarb", label: "Bicarbonate (HCO3-)", unit: "mmol/L", refRange: "22 – 28" },
    { key: "bun", label: "Blood Urea Nitrogen (BUN)", unit: "mg/dL", refRange: "7 – 20" },
    { key: "creatinine", label: "Creatinine", unit: "mg/dL", refRange: "0.6 – 1.2" },
    { key: "glucose", label: "Glucose", unit: "mg/dL", refRange: "70 – 100" },
  ],
  "Liver Function Test (LFT)": [
    { key: "alt", label: "ALT (SGPT)", unit: "U/L", refRange: "7 – 56" },
    { key: "ast", label: "AST (SGOT)", unit: "U/L", refRange: "10 – 40" },
    { key: "alp", label: "Alkaline Phosphatase (ALP)", unit: "U/L", refRange: "44 – 147" },
    { key: "bil_total", label: "Total Bilirubin", unit: "mg/dL", refRange: "0.1 – 1.2" },
    { key: "bil_direct", label: "Direct Bilirubin", unit: "mg/dL", refRange: "0.0 – 0.3" },
    { key: "albumin", label: "Albumin", unit: "g/dL", refRange: "3.4 – 5.4" },
    { key: "total_protein", label: "Total Protein", unit: "g/dL", refRange: "6.0 – 8.3" },
  ],
  "Urinalysis": [
    { key: "color", label: "Color", unit: "", refRange: "Pale Yellow" },
    { key: "appearance", label: "Appearance", unit: "", refRange: "Clear" },
    { key: "ph", label: "pH", unit: "", refRange: "4.5 – 8.0" },
    { key: "sg", label: "Specific Gravity", unit: "", refRange: "1.005 – 1.030" },
    { key: "protein", label: "Protein", unit: "", refRange: "Negative" },
    { key: "glucose_urine", label: "Glucose", unit: "", refRange: "Negative" },
    { key: "ketones", label: "Ketones", unit: "", refRange: "Negative" },
    { key: "blood", label: "Blood", unit: "", refRange: "Negative" },
    { key: "leukocytes", label: "Leukocytes", unit: "", refRange: "Negative" },
    { key: "nitrites", label: "Nitrites", unit: "", refRange: "Negative" },
  ],
  "Malaria Parasite (MP)": [
    { key: "mp", label: "Malaria Parasite", unit: "", refRange: "Negative" },
  ]
};

function getTemplateForService(serviceName: string) {
  if (!serviceName) return null;
  const name = serviceName.toLowerCase();
  if (name.includes("full blood count") || name.includes("fbc") || name.includes("cbc")) return { name: "Full Blood Count (FBC)", fields: LAB_TEMPLATES["Full Blood Count (FBC)"] };
  if (name.includes("basic metabolic") || name.includes("bmp") || name.includes("eucr") || name.includes("e,u&cr")) return { name: "Basic Metabolic Panel (BMP)", fields: LAB_TEMPLATES["Basic Metabolic Panel (BMP)"] };
  if (name.includes("liver function") || name.includes("lft")) return { name: "Liver Function Test (LFT)", fields: LAB_TEMPLATES["Liver Function Test (LFT)"] };
  if (name.includes("urinalysis") || name.includes("urine")) return { name: "Urinalysis", fields: LAB_TEMPLATES["Urinalysis"] };
  if (name.includes("malaria") || name.includes("mp")) return { name: "Malaria Parasite (MP)", fields: LAB_TEMPLATES["Malaria Parasite (MP)"] };
  return null;
}

export default function LabResultPage() {
  const { invId } = useParams<{ invId: string }>();
  const router = useRouter();
  
  const [result, setResult] = useState("");
  const [useStructured, setUseStructured] = useState(false);
  const [parameters, setParameters] = useState<{ name: string; value: string; unit: string; refRange: string; isCustom?: boolean }[]>([]);
  const [rawTextData, setRawTextData] = useState("");
  const [selectedParamKey, setSelectedParamKey] = useState("");
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const { data: inv } = useQuery({
    queryKey: ["investigation", invId],
    queryFn: () => api.get(`/investigations/${invId}`).then((r) => r.data),
  });

  const template = useMemo(() => inv?.service?.name ? getTemplateForService(inv.service.name) : null, [inv?.service?.name]);

  const { data: dbParams = [] } = useQuery<{ id: string; name: string; unit: string; refRange: string }[]>({
    queryKey: ["lab-parameters"],
    queryFn: () => api.get("/investigations/parameters").then((r) => r.data),
  });

  const ALL_STANDARD_PARAMS = useMemo(() => {
    return dbParams.map(p => ({
      key: p.id,
      label: p.name,
      unit: p.unit || "",
      refRange: p.refRange || ""
    })).sort((a, b) => a.label.localeCompare(b.label));
  }, [dbParams]);

  useEffect(() => {
    if (template && ALL_STANDARD_PARAMS.length > 0) {
      setUseStructured(true);
      setParameters((prev) => {
        if (prev.length > 0) return prev;
        return template.fields.map((f) => {
          const dbMatch = ALL_STANDARD_PARAMS.find(db => db.label.toLowerCase() === f.label.toLowerCase());
          return {
            name: f.label,
            value: "",
            unit: dbMatch ? dbMatch.unit : f.unit,
            refRange: dbMatch ? dbMatch.refRange : f.refRange,
          };
        });
      });
    }
  }, [template, ALL_STANDARD_PARAMS]);

  const handleSelectParam = (paramKey: string) => {
    if (!paramKey) return;
    const field = ALL_STANDARD_PARAMS.find((f) => f.key === paramKey || f.label === paramKey);
    if (field) {
      if (!parameters.some((p) => p.name === field.label)) {
        setParameters((prev) => [
          ...prev,
          { name: field.label, value: "", unit: field.unit, refRange: field.refRange },
        ]);
      }
    }
    setSelectedParamKey("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result.trim()) {
      setError("Result summary is required");
      return;
    }
    
    let finalResultData: any = rawTextData;

    if (useStructured) {
      if (parameters.length === 0) {
        setError("Please add at least one parameter or switch off structured mode");
        return;
      }

      const dataDict: Record<string, string> = {};
      parameters.forEach((p) => {
        const key = p.name.toLowerCase().replace(/[^a-z0-9]/g, "_");
        dataDict[key] = p.value ? `${p.value} ${p.unit}`.trim() : "";
      });

      finalResultData = {
        template: template?.name || "Custom Parameters",
        data: dataDict,
        parameters: parameters.map((p) => ({
          name: p.name,
          value: p.value || "",
          unit: p.unit,
          refRange: p.refRange,
          isCustom: p.isCustom
        }))
      };
    }

    setLoading(true);
    setError("");
    try {
      await api.patch(`/investigations/${invId}/result`, { result, resultData: finalResultData });
      router.push("/laboratory/queue");
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save result");
    } finally {
      setLoading(false);
    }
  };

  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `LabReport-${inv?.invoiceNo || invId}`,
  });

  const [sharingDoc, setSharingDoc] = useState(false);
  const handleShareWhatsappDocument = async () => {
    const patient = inv?.encounter?.patient || inv?.invoice?.patient;
    if (!patient?.phone) {
      alert("Patient does not have a phone number registered.");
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
        filename:     `LabReport-${inv?.invoiceNo || invId}.pdf`,
        image:        { type: 'jpeg' as const, quality: 0.98 },
        html2canvas:  { scale: 2, useCORS: true },
        jsPDF:        { unit: 'mm' as const, format: 'a4' as const, orientation: 'portrait' as const }
      };
  
      const pdfBase64 = await html2pdf().set(opt).from(clone).outputPdf('datauristring');
      document.body.removeChild(clone);
  
      await api.post("/whatsapp/send-document", {
        phone: patient.phone,
        base64: pdfBase64,
        filename: `LabReport-${inv?.invoiceNo || invId}.pdf`,
        caption: `Hello ${patient.firstName}, please find attached your Laboratory Report from Horama Specialist Hospital.`
      });
  
      alert("Lab Report PDF sent successfully via WhatsApp!");
    } catch (error: any) {
      alert("Failed to send document: " + (error.response?.data?.error || error.message));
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
        title={isCompleted ? "Completed Investigation Result" : "Enter Investigation Result"}
        subtitle={inv ? `${inv.service?.name} — ${inv.encounter?.patient ? inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName : ''}` : "Loading..."}
      />
      <div className="page-content">

        {isCompleted && (
          <div style={{ display: "none" }}>
            <PrintableLabReport ref={printRef} labResult={inv} />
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
                      📝 {inv.notes}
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
              <label className="form-label">Result Summary *</label>
              <input
                className="form-control"
                value={isCompleted ? inv.result : result}
                onChange={(e) => setResult(e.target.value)}
                placeholder="e.g. Negative / Within normal limits / Abnormal FBC..."
                required
                disabled={isCompleted}
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <label className="form-label" style={{ margin: 0 }}>Detailed Parameters / Findings</label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.8rem", cursor: "pointer", color: "var(--teal-400)", fontWeight: 600 }}>
                  <input type="checkbox" checked={useStructured} onChange={(e) => setUseStructured(e.target.checked)} />
                  Use Structured Parameters
                </label>
              </div>

              {useStructured ? (
                <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", overflow: "hidden", padding: 20 }}>
                  
                  {/* Parameter Controls */}
                  <div style={{ display: "flex", gap: 16, marginBottom: 20, flexWrap: "wrap", alignItems: "flex-end" }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <label className="form-label">Select Standard Parameter</label>
                      <select 
                        className="form-control" 
                        value={selectedParamKey} 
                        onChange={(e) => handleSelectParam(e.target.value)}
                      >
                        <option value="">-- Choose standard parameter --</option>
                        {ALL_STANDARD_PARAMS
                          .filter((f) => !parameters.some((p) => p.name === f.label))
                          .map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label} {f.unit && `(${f.unit})`}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div style={{ display: "flex", alignItems: "flex-end", flex: 1, minWidth: 200 }}>
                      <button 
                        type="button" 
                        className="btn btn-secondary" 
                        onClick={() => router.push("/laboratory/parameters")}
                        style={{ width: "100%", justifyContent: "center" }}
                      >
                        ➕ Manage / Add Standard Parameters
                      </button>
                    </div>
                  </div>

                  {parameters.length === 0 ? (
                    <div style={{ padding: "32px 0", textAlign: "center", color: "var(--text-muted)", border: "1px dashed var(--border-color)", borderRadius: "var(--radius-md)" }}>
                      No parameters added yet. Select from the dropdown above.
                    </div>
                  ) : (
                    <div style={{ overflowX: "auto" }}>
                      <table className="emr-table" style={{ margin: 0 }}>
                        <thead>
                          <tr>
                            <th>Parameter</th>
                            <th style={{ width: 140 }}>Value</th>
                            <th style={{ width: 110 }}>Unit</th>
                            <th style={{ width: 130 }}>Ref. Range</th>
                            <th style={{ width: 50 }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {parameters.map((p, idx) => (
                            <tr key={idx}>
                              <td>
                                <span style={{ fontWeight: 600 }}>{p.name}</span>
                              </td>
                              <td>
                                <input 
                                  type="text" 
                                  className="form-control" 
                                  style={{ padding: "6px 10px", fontSize: "0.875rem" }}
                                  value={p.value}
                                  onChange={(e) => setParameters(prev => prev.map((x, j) => j === idx ? { ...x, value: e.target.value } : x))}
                                  placeholder="Value"
                                  required
                                />
                              </td>
                              <td>
                                <input 
                                  type="text" 
                                  className="form-control" 
                                  style={{ padding: "6px 10px", fontSize: "0.875rem" }}
                                  value={p.unit}
                                  onChange={(e) => setParameters(prev => prev.map((x, j) => j === idx ? { ...x, unit: e.target.value } : x))}
                                  placeholder="Unit"
                                />
                              </td>
                              <td>
                                <input 
                                  type="text" 
                                  className="form-control" 
                                  style={{ padding: "6px 10px", fontSize: "0.875rem" }}
                                  value={p.refRange}
                                  onChange={(e) => setParameters(prev => prev.map((x, j) => j === idx ? { ...x, refRange: e.target.value } : x))}
                                  placeholder="Ref. Range"
                                />
                              </td>
                              <td>
                                <button 
                                  type="button" 
                                  className="btn btn-danger btn-sm" 
                                  style={{ padding: "6px 10px" }}
                                  onClick={() => setParameters(prev => prev.filter((_, j) => j !== idx))}
                                >
                                  ✕
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <textarea
                  className="form-control"
                  rows={10}
                  value={rawTextData}
                  onChange={(e) => setRawTextData(e.target.value)}
                  placeholder={`Enter detailed lab findings, parameters, or paste report here...`}
                />
              )}
            </div>

            <div style={{ display: "flex", gap: 12 }}>
              {!isCompleted && (
                <button
                  type="submit"
                  className="btn btn-primary btn-lg"
                  disabled={loading}
                >
                  {loading ? "Saving..." : "✅ Submit Result & Notify Doctor"}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => router.back()}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
