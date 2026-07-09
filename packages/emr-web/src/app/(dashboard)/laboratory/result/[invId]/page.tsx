"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useReactToPrint } from "react-to-print";
import { PrintableLabReport } from "@/components/print/PrintableLabReport";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";
import toast from "react-hot-toast";

// ... (keep the same LAB_TEMPLATES and getTemplateForService)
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
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  
  const [result, setResult] = useState("");
  const [useStructured, setUseStructured] = useState(false);
  const [parameters, setParameters] = useState<{ name: string; value: string; unit: string; refRange: string; isCustom?: boolean }[]>([]);
  const [rawTextData, setRawTextData] = useState("");
  const [selectedParamKey, setSelectedParamKey] = useState("");
  const [reviewRequested, setReviewRequested] = useState(false);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const [reRunReason, setReRunReason] = useState("");
  const [showReRunModal, setShowReRunModal] = useState(false);

  const [disputeReply, setDisputeReply] = useState("");
  const [replyingToDispute, setReplyingToDispute] = useState(false);

  const { data: inv, refetch } = useQuery({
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

  const originallyFilledKeys = useMemo(() => {
    if (!inv?.resultData?.parameters) return [];
    return inv.resultData.parameters
      .filter((p: any) => p.value && p.value.trim() !== "")
      .map((p: any) => p.name);
  }, [inv?.resultData]);

  const isLockedForTech = (paramName: string) => {
    if (user?.role !== UserRole.LAB_TECHNICIAN) return false;
    if (inv?.reRunRequested) return false;
    return originallyFilledKeys.includes(paramName);
  };

  const isTextLockedForTech = user?.role === UserRole.LAB_TECHNICIAN && !inv?.reRunRequested && !!inv?.resultData && typeof inv.resultData === 'string' && inv.resultData.trim() !== "";

  useEffect(() => {
    if (inv) {
      if (inv.result) setResult(inv.result);
      if (inv.reviewRequested) setReviewRequested(inv.reviewRequested);
      if (inv.resultData) {
        if (typeof inv.resultData === 'string') {
          setUseStructured(false);
          setRawTextData(inv.resultData);
        } else if (inv.resultData.parameters) {
          setUseStructured(true);
          setParameters(inv.resultData.parameters);
        }
      } else if (template && ALL_STANDARD_PARAMS.length > 0) {
        setUseStructured(true);
        setParameters(template.fields.map((f) => {
          const dbMatch = ALL_STANDARD_PARAMS.find(db => db.label.toLowerCase() === f.label.toLowerCase());
          return {
            name: f.label,
            value: "",
            unit: dbMatch ? dbMatch.unit : f.unit,
            refRange: dbMatch ? dbMatch.refRange : f.refRange,
          };
        }));
      }
    }
  }, [inv, template, ALL_STANDARD_PARAMS]);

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

  const isPartial = useMemo(() => {
    if (!useStructured) return !rawTextData.trim();
    return parameters.some(p => !p.value || p.value.trim() === "");
  }, [useStructured, parameters, rawTextData]);

  const confirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!result.trim() && !useStructured && !rawTextData.trim()) {
      setError("Result summary or details must be provided");
      return;
    }
    setShowConfirmModal(true);
  };

  const submitFinalResult = async () => {
    let finalResultData: any = rawTextData;

    if (useStructured) {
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
      await api.patch(`/investigations/${invId}/result`, { 
        result, 
        resultData: finalResultData,
        isPartial,
        reviewRequested 
      });
      setShowConfirmModal(false);
      queryClient.invalidateQueries({ queryKey: ["lab-queue"] });
      router.push("/laboratory/queue");
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save result");
      setShowConfirmModal(false);
    } finally {
      setLoading(false);
    }
  };

  const handleDisputeReply = async () => {
    if (!disputeReply.trim()) return;
    setReplyingToDispute(true);
    try {
      await api.post(`/investigations/${invId}/reply-dispute`, { reply: disputeReply });
      refetch();
      setDisputeReply("");
    } catch (err: any) {
      toast.error("Failed to reply to dispute");
    } finally {
      setReplyingToDispute(false);
    }
  };

  const handleRequestReRun = async () => {
    if (!reRunReason.trim()) return;
    setLoading(true);
    try {
      await api.post(`/investigations/${invId}/re-run`, { reason: reRunReason });
      setShowReRunModal(false);
      toast.success("Re-run requested successfully");
      router.push("/laboratory/queue");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to request re-run");
    } finally {
      setLoading(false);
    }
  };

  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `LabReport-${inv?.invoiceNo || invId}`,
  });

  const isCompleted = inv?.status === "COMPLETED";
  const canEdit = !isCompleted || inv?.isDisputed || user?.role === "ADMIN" || user?.role === "DOCTOR";

  return (
    <>
      <TopBar
        title={isCompleted && !inv?.isDisputed ? "Completed Investigation Result" : "Enter Investigation Result"}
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
          </div>
        )}

        {inv?.isDisputed && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24, borderLeft: "4px solid var(--red-400)" }}>
            <h3 style={{ color: "var(--red-400)", marginTop: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <span>⚠️</span> Result Disputed by Doctor
            </h3>
            
            <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 20 }}>
              {/* Doctor's Dispute Reason */}
              <div style={{ alignSelf: "flex-start", background: "rgba(239, 68, 68, 0.1)", padding: "12px 16px", borderRadius: "12px 12px 12px 0", maxWidth: "80%", border: "1px solid rgba(239, 68, 68, 0.2)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--red-400)", fontWeight: 700, marginBottom: 4 }}>DOCTOR ({inv.encounter?.doctor?.firstName} {inv.encounter?.doctor?.lastName})</div>
                <div style={{ color: "var(--text-primary)" }}>{inv.disputeReason}</div>
              </div>

              {/* Lab's Reply */}
              {inv.disputeReply && (
                <div style={{ alignSelf: "flex-end", background: "rgba(20, 184, 166, 0.1)", padding: "12px 16px", borderRadius: "12px 12px 0 12px", maxWidth: "80%", border: "1px solid rgba(20, 184, 166, 0.2)" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", fontWeight: 700, marginBottom: 4 }}>LABORATORY</div>
                  <div style={{ color: "var(--text-primary)" }}>{inv.disputeReply}</div>
                </div>
              )}
            </div>

            {canEdit && (
              <div style={{ marginTop: 24, borderTop: "1px solid rgba(255,255,255,0.05)", paddingTop: 16 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <input 
                    className="form-control" 
                    placeholder="Type a reply to the doctor..." 
                    value={disputeReply} 
                    onChange={e => setDisputeReply(e.target.value)} 
                    style={{ flex: 1 }}
                  />
                  <button className="btn btn-primary" onClick={handleDisputeReply} disabled={replyingToDispute}>
                    {replyingToDispute ? "Sending..." : "Send Reply"}
                  </button>
                </div>
                <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 8 }}>Or update the result below to automatically clear the dispute.</p>
              </div>
            )}
          </div>
        )}

        {inv?.reRunRequested && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24, borderLeft: "4px solid var(--amber-500)" }}>
            <h3 style={{ color: "var(--amber-500)", marginTop: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <span>🔄</span> Re-run Requested by Scientist
            </h3>
            <div style={{ background: "rgba(245, 158, 11, 0.1)", padding: "12px 16px", borderRadius: "12px", border: "1px solid rgba(245, 158, 11, 0.2)", marginTop: 16 }}>
              <div style={{ color: "var(--text-primary)" }}>{inv.reRunReason}</div>
            </div>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 12 }}>Please update the result parameters to automatically clear this request.</p>
          </div>
        )}

        <div className="glass animate-fade-up" style={{ maxWidth: 800, padding: 28 }}>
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
                </div>
                <span className={`badge badge-slate`}>{inv.urgency}</span>
              </div>
            </div>
          )}

          {error && (
            <div style={{ padding: 16, background: "rgba(239,68,68,0.12)", color: "var(--red-400)", marginBottom: 20 }}>
              ⚠️ {error}
            </div>
          )}

          <form onSubmit={confirmSubmit}>
            <div style={{ marginBottom: 24 }}>
              <label className="form-label">Result Summary</label>
              <input
                className="form-control"
                value={result}
                onChange={(e) => setResult(e.target.value)}
                placeholder="e.g. Negative / Within normal limits"
                disabled={!canEdit}
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <label className="form-label" style={{ margin: 0 }}>Detailed Parameters / Findings</label>
                {canEdit && (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.8rem", cursor: "pointer", color: "var(--teal-400)", fontWeight: 600 }}>
                    <input type="checkbox" checked={useStructured} onChange={(e) => setUseStructured(e.target.checked)} />
                    Use Structured Parameters
                  </label>
                )}
              </div>

              {useStructured ? (
                <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                  {canEdit && (
                    <div style={{ display: "flex", gap: 16, marginBottom: 20 }}>
                      <select className="form-control" value={selectedParamKey} onChange={(e) => handleSelectParam(e.target.value)}>
                        <option value="">-- Add standard parameter --</option>
                        {ALL_STANDARD_PARAMS.filter(f => !parameters.some(p => p.name === f.label)).map(f => (
                          <option key={f.key} value={f.key}>{f.label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <table className="emr-table">
                    <thead><tr><th>Parameter</th><th>Value</th><th>Unit</th><th>Range</th>{canEdit && <th></th>}</tr></thead>
                    <tbody>
                      {parameters.map((p, idx) => (
                        <tr key={idx}>
                          <td>{p.name}</td>
                          <td>
                            <input 
                              type="text" className="form-control" value={p.value}
                              onChange={e => setParameters(prev => prev.map((x, j) => j === idx ? { ...x, value: e.target.value } : x))}
                              disabled={!canEdit || isLockedForTech(p.name)}
                            />
                          </td>
                          <td>{p.unit}</td>
                          <td>{p.refRange}</td>
                          {canEdit && <td><button type="button" className="btn btn-danger btn-sm" onClick={() => setParameters(prev => prev.filter((_, j) => j !== idx))} disabled={isLockedForTech(p.name)}>✕</button></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <textarea
                  className="form-control" rows={10} value={rawTextData}
                  onChange={(e) => setRawTextData(e.target.value)} disabled={!canEdit || isTextLockedForTech}
                />
              )}
            </div>

            {canEdit && (
              <>
                {user?.role === "LAB_TECHNICIAN" && (
                  <div style={{ marginBottom: 24 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input type="checkbox" checked={reviewRequested} onChange={e => setReviewRequested(e.target.checked)} />
                      Request review from Lab Scientist
                    </label>
                  </div>
                )}

                <div style={{ display: "flex", gap: 12 }}>
                  <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
                    {isPartial ? "💾 Save Partial Result" : "✅ Submit Completed Result"}
                  </button>
                  {inv?.reviewRequested && user?.role === "LAB_SCIENTIST" && (
                    <button type="button" className="btn btn-danger btn-lg" onClick={() => setShowReRunModal(true)} disabled={loading}>
                      🔄 Request Re-run
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-lg" onClick={() => router.back()}>Cancel</button>
                </div>
              </>
            )}
          </form>
        </div>
      </div>

      {showConfirmModal && (
        <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div style={{ background: "var(--bg-primary)", padding: 32, borderRadius: 12, maxWidth: 500, width: "100%" }}>
            <h3 style={{ marginTop: 0 }}>Confirm Result Submission</h3>
            <p>You are about to save this result. {isPartial ? "It will be saved as PARTIAL." : "It will be marked as COMPLETED and sent to the doctor."}</p>
            {reviewRequested && <p style={{ color: "var(--amber-400)" }}>⚠️ You have requested a review from a Lab Scientist.</p>}
            
            <div style={{ background: "var(--bg-tertiary)", padding: 16, borderRadius: 8, margin: "20px 0", maxHeight: 200, overflowY: "auto" }}>
              <strong>Summary:</strong> {result || "N/A"}<br/><br/>
              {useStructured ? parameters.map(p => <div key={p.name}>{p.name}: {p.value || "(empty)"} {p.unit}</div>) : rawTextData}
            </div>

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowConfirmModal(false)}>Back to Edit</button>
              <button className="btn btn-primary" onClick={submitFinalResult}>Confirm & Submit</button>
            </div>
          </div>
        </div>
      )}

      {showReRunModal && (
        <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div style={{ background: "var(--bg-primary)", padding: 32, borderRadius: 12, maxWidth: 500, width: "100%" }}>
            <h3 style={{ marginTop: 0 }}>Request Re-run</h3>
            <p>Please provide a reason for requesting a re-run. This will send the result back to the lab technician and unlock the fields.</p>
            
            <textarea
              className="form-control"
              rows={4}
              placeholder="Reason for re-run..."
              value={reRunReason}
              onChange={(e) => setReRunReason(e.target.value)}
              style={{ width: "100%", marginBottom: 20 }}
            />

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowReRunModal(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleRequestReRun} disabled={!reRunReason.trim() || loading}>
                {loading ? "Requesting..." : "Request Re-run"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
