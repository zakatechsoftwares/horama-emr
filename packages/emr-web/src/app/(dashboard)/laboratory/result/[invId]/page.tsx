"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useReactToPrint } from "react-to-print";
import { PrintableLabReport } from "@/components/print/PrintableLabReport";
import { useAuthStore } from "@/store/authStore";
import { UserRole, McsSpecimenType, SensitivityResult, BloodGroup } from "@emr/shared";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { formatExponents } from "@/lib/labFormat";
import { bloodGroupLabel } from "@/lib/bloodLabels";

interface NamedRange { label: string; rangeText: string }

interface McsSensitivityRow { antibioticId: string; antibioticName: string; result: "S" | "I" | "R" }
interface McsCulturedOrganism { organism: string; colonyCount: string }
interface McsData {
  specimenType: string;
  microscopy: { appearance: string; wbcPusCells: string; rbc: string; epithelialCells: string; casts: string; organismsSeen: string; otherFindings: string };
  culture: { growth: "" | "Yes" | "No"; organisms: McsCulturedOrganism[]; cultureNotes: string };
  sensitivity: McsSensitivityRow[];
}

const EMPTY_MCS: McsData = {
  specimenType: "",
  microscopy: { appearance: "", wbcPusCells: "", rbc: "", epithelialCells: "", casts: "", organismsSeen: "", otherFindings: "" },
  culture: { growth: "", organisms: [], cultureNotes: "" },
  sensitivity: [],
};

interface BgData {
  forwardGrouping: { antiA: "" | "Positive" | "Negative"; antiB: "" | "Positive" | "Negative"; antiD: "" | "Positive" | "Negative" };
  reverseGrouping: { aCells: "" | "Positive" | "Negative"; bCells: "" | "Positive" | "Negative" };
  interpretedGroup: string; // BloodGroup enum value, e.g. "A_POSITIVE"
  method: string;
  remarks: string;
}

const EMPTY_BG: BgData = {
  forwardGrouping: { antiA: "", antiB: "", antiD: "" },
  reverseGrouping: { aCells: "", bCells: "" },
  interpretedGroup: "",
  method: "",
  remarks: "",
};

const BG_METHODS = ["Slide/Tile Method", "Tube Method", "Gel Card Method", "Column Agglutination"];

const MICROSCOPY_FIELDS: { key: keyof McsData["microscopy"]; label: string }[] = [
  { key: "wbcPusCells", label: "Pus Cells" },
  { key: "rbc", label: "RBC" },
  { key: "epithelialCells", label: "Epithelial Cells" },
  { key: "casts", label: "Casts" },
  { key: "organismsSeen", label: "Organisms Seen" },
  { key: "otherFindings", label: "Other Findings" },
];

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
  const [parameters, setParameters] = useState<{ name: string; value: string; unit: string; refRange: string; referenceRanges?: NamedRange[]; isCustom?: boolean }[]>([]);
  const [rawTextData, setRawTextData] = useState("");
  const [mcsData, setMcsData] = useState<McsData>(EMPTY_MCS);
  const [bgData, setBgData] = useState<BgData>(EMPTY_BG);
  const [selectedParamKey, setSelectedParamKey] = useState("");
  const [reviewRequested, setReviewRequested] = useState(false);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const [disputeReply, setDisputeReply] = useState("");
  const [replyingToDispute, setReplyingToDispute] = useState(false);

  const { data: inv, refetch } = useQuery({
    queryKey: ["investigation", invId],
    queryFn: () => api.get(`/investigations/${invId}`).then((r) => r.data),
  });

  const isMcs = inv?.service?.resultTemplate === "MCS";
  const isBg = inv?.service?.resultTemplate === "BLOOD_GROUPING";

  const template = useMemo(() => inv?.service?.name ? getTemplateForService(inv.service.name) : null, [inv?.service?.name]);

  const { data: antibiotics = [] } = useQuery<{ id: string; name: string; class: string | null }[]>({
    queryKey: ["antibiotics"],
    queryFn: () => api.get("/investigations/antibiotics").then((r) => r.data),
    enabled: isMcs,
  });

  const { data: dbParams = [] } = useQuery<{ id: string; name: string; unit: string; refRange: string; referenceRanges?: NamedRange[] }[]>({
    queryKey: ["lab-parameters"],
    queryFn: () => api.get("/investigations/parameters").then((r) => r.data),
  });

  // Parameters a lab scientist has explicitly attached to this test on /laboratory/parameters —
  // takes priority over the hardcoded name-matched templates below, since it's an exact,
  // deliberate mapping rather than a guess from the service name.
  const { data: testParams = [] } = useQuery<{ id: string; name: string; unit: string; refRange: string; referenceRanges?: NamedRange[] }[]>({
    queryKey: ["test-lab-parameters", inv?.service?.id],
    queryFn: () => api.get(`/investigations/parameters/by-service/${inv.service.id}`).then((r) => r.data),
    enabled: !!inv?.service?.id,
  });

  const ALL_STANDARD_PARAMS = useMemo(() => {
    return dbParams.map(p => ({
      key: p.id,
      label: p.name,
      unit: p.unit || "",
      refRange: p.refRange || "",
      referenceRanges: p.referenceRanges || [],
    })).sort((a, b) => a.label.localeCompare(b.label));
  }, [dbParams]);

  useEffect(() => {
    if (inv) {
      if (inv.result) setResult(inv.result);
      if (inv.reviewRequested) setReviewRequested(inv.reviewRequested);
      if (inv.resultData) {
        if (typeof inv.resultData === 'string') {
          setUseStructured(false);
          setRawTextData(inv.resultData);
        } else if (inv.resultData.mcs) {
          setMcsData({ ...EMPTY_MCS, ...inv.resultData.mcs });
        } else if (inv.resultData.bloodGrouping) {
          setBgData({ ...EMPTY_BG, ...inv.resultData.bloodGrouping });
        } else if (inv.resultData.parameters) {
          setUseStructured(true);
          setParameters(inv.resultData.parameters);
        }
      } else if (testParams.length > 0) {
        setUseStructured(true);
        setParameters(testParams.map((p) => ({
          name: p.name,
          value: "",
          unit: p.unit || "",
          refRange: p.refRange || "",
          referenceRanges: p.referenceRanges || [],
        })));
      } else if (template && ALL_STANDARD_PARAMS.length > 0) {
        setUseStructured(true);
        setParameters(template.fields.map((f) => {
          const dbMatch = ALL_STANDARD_PARAMS.find(db => db.label.toLowerCase() === f.label.toLowerCase());
          return {
            name: f.label,
            value: "",
            unit: dbMatch ? dbMatch.unit : f.unit,
            refRange: dbMatch ? dbMatch.refRange : f.refRange,
            referenceRanges: dbMatch ? dbMatch.referenceRanges : [],
          };
        }));
      }
    }
  }, [inv, template, ALL_STANDARD_PARAMS, testParams]);

  const handleSelectParam = (paramKey: string) => {
    if (!paramKey) return;
    const field = ALL_STANDARD_PARAMS.find((f) => f.key === paramKey || f.label === paramKey);
    if (field) {
      if (!parameters.some((p) => p.name === field.label)) {
        setParameters((prev) => [
          ...prev,
          { name: field.label, value: "", unit: field.unit, refRange: field.refRange, referenceRanges: field.referenceRanges },
        ]);
      }
    }
    setSelectedParamKey("");
  };

  const addSensitivityRow = () => {
    if (antibiotics.length === 0) return;
    const used = new Set(mcsData.sensitivity.map((s) => s.antibioticId));
    const next = antibiotics.find((a) => !used.has(a.id)) || antibiotics[0];
    setMcsData((prev) => ({
      ...prev,
      sensitivity: [...prev.sensitivity, { antibioticId: next.id, antibioticName: next.name, result: SensitivityResult.SENSITIVE }],
    }));
  };

  const updateSensitivityRow = (idx: number, field: "antibioticId" | "result", value: string) => {
    setMcsData((prev) => ({
      ...prev,
      sensitivity: prev.sensitivity.map((row, i) => {
        if (i !== idx) return row;
        if (field === "antibioticId") {
          const ab = antibiotics.find((a) => a.id === value);
          return { ...row, antibioticId: value, antibioticName: ab?.name || row.antibioticName };
        }
        return { ...row, result: value as McsSensitivityRow["result"] };
      }),
    }));
  };

  const removeSensitivityRow = (idx: number) => {
    setMcsData((prev) => ({ ...prev, sensitivity: prev.sensitivity.filter((_, i) => i !== idx) }));
  };

  const addOrganismRow = () => {
    setMcsData((prev) => ({
      ...prev,
      culture: { ...prev.culture, organisms: [...prev.culture.organisms, { organism: "", colonyCount: "" }] },
    }));
  };

  const updateOrganismRow = (idx: number, field: keyof McsCulturedOrganism, value: string) => {
    setMcsData((prev) => ({
      ...prev,
      culture: {
        ...prev.culture,
        organisms: prev.culture.organisms.map((row, i) => (i === idx ? { ...row, [field]: value } : row)),
      },
    }));
  };

  const removeOrganismRow = (idx: number) => {
    setMcsData((prev) => ({
      ...prev,
      culture: { ...prev.culture, organisms: prev.culture.organisms.filter((_, i) => i !== idx) },
    }));
  };

  const isPartial = useMemo(() => {
    if (isMcs) return !mcsData.specimenType || !mcsData.culture.growth;
    if (isBg) return !bgData.interpretedGroup;
    if (!useStructured) return !rawTextData.trim();
    return parameters.some(p => !p.value || p.value.trim() === "");
  }, [isMcs, mcsData, isBg, bgData, useStructured, parameters, rawTextData]);

  const confirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isMcs && !mcsData.specimenType) {
      setError("Specimen type must be provided");
      return;
    }
    if (isBg && !bgData.interpretedGroup) {
      setError("Interpreted blood group must be provided");
      return;
    }
    if (!isMcs && !isBg && !result.trim() && !useStructured && !rawTextData.trim()) {
      setError("Result summary or details must be provided");
      return;
    }
    setShowConfirmModal(true);
  };

  const submitFinalResult = async () => {
    // Each resultData shape branched here needs a matching rendering block in
    // BOTH components/PatientHistoryModal.tsx's "Structured resultData" section
    // (Investigations & Diagnostic Results) AND doctor/results/page.tsx — neither
    // view has a readable generic fallback for an unrecognized shape, so a new
    // format added only here (or only to VALID_RESULT_TEMPLATES in
    // servicesController.ts) will show nothing (or raw JSON) there until both are
    // updated too.
    let finalResultData: any = rawTextData;

    if (isMcs) {
      finalResultData = { mcs: mcsData };
    } else if (isBg) {
      finalResultData = { bloodGrouping: bgData };
    } else if (useStructured) {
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
          referenceRanges: p.referenceRanges,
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

  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `LabReport-${inv?.invoiceNo || invId}`,
  });

  const handleRerunTest = async () => {
    const reason = prompt("Enter a reason for requesting a re-run:");
    if (reason === null) return; // User cancelled
    
    setLoading(true);
    try {
      await api.post(`/investigations/${invId}/rerun`, { reason });
      toast.success("Test sent back for re-run");
      queryClient.invalidateQueries({ queryKey: ["lab-queue"] });
      router.push("/laboratory/queue");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to request re-run");
      setLoading(false);
    }
  };

  const isCompleted = inv?.status === "COMPLETED";
  const isScientistReviewing = user?.role === "LAB_SCIENTIST" && inv?.reviewRequested;
  const canEdit = !isCompleted || inv?.isDisputed || user?.role === "ADMIN" || user?.role === "DOCTOR" || isScientistReviewing;
  // Once an MCS result has been saved as PARTIAL, lock it for anyone but the reviewing
  // scientist — same convention as the free-text/structured-parameter modes above.
  const mcsLocked = !isScientistReviewing && inv?.status === "PARTIAL" && !!inv?.resultData?.mcs?.specimenType;
  // Same locking convention for a saved-partial Blood Grouping result.
  const bgLocked = !isScientistReviewing && inv?.status === "PARTIAL" && !!inv?.resultData?.bloodGrouping?.interpretedGroup;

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
                disabled={!canEdit || (!isScientistReviewing && inv?.status === "PARTIAL" && !!inv?.result?.trim())}
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <label className="form-label" style={{ margin: 0 }}>{isMcs ? "Microscopy, Culture & Sensitivity" : isBg ? "Blood Grouping" : "Detailed Parameters / Findings"}</label>
                {canEdit && !isMcs && !isBg && (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.8rem", cursor: "pointer", color: "var(--teal-400)", fontWeight: 600 }}>
                    <input type="checkbox" checked={useStructured} onChange={(e) => setUseStructured(e.target.checked)} />
                    Use Structured Parameters
                  </label>
                )}
              </div>

              {isMcs ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                  <div>
                    <label className="form-label">Specimen Type</label>
                    <SearchableSelect
                      className="form-control"
                      value={mcsData.specimenType}
                      onChange={(e) => setMcsData((prev) => ({ ...prev, specimenType: e.target.value }))}
                      disabled={!canEdit || mcsLocked}
                    >
                      <option value="">-- Select specimen type --</option>
                      {Object.values(McsSpecimenType).map((t) => <option key={t} value={t}>{t}</option>)}
                    </SearchableSelect>
                  </div>

                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                    <div style={{ fontWeight: 700, marginBottom: 16 }}>Microscopy</div>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                      {MICROSCOPY_FIELDS.map((f) => (
                        <div key={f.key}>
                          <label className="form-label">{f.label}</label>
                          <input
                            className="form-control"
                            value={mcsData.microscopy[f.key]}
                            onChange={(e) => setMcsData((prev) => ({ ...prev, microscopy: { ...prev.microscopy, [f.key]: e.target.value } }))}
                            disabled={!canEdit || mcsLocked}
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                    <div style={{ fontWeight: 700, marginBottom: 16 }}>Culture</div>
                    <div style={{ marginBottom: 16, maxWidth: 260 }}>
                      <label className="form-label">Growth</label>
                      <SearchableSelect
                        className="form-control"
                        value={mcsData.culture.growth}
                        onChange={(e) => setMcsData((prev) => ({ ...prev, culture: { ...prev.culture, growth: e.target.value as McsData["culture"]["growth"] } }))}
                        disabled={!canEdit || mcsLocked}
                      >
                        <option value="">-- Select --</option>
                        <option value="Yes">Yes</option>
                        <option value="No">No</option>
                      </SearchableSelect>
                    </div>

                    <div style={{ marginBottom: 16 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                        <label className="form-label" style={{ margin: 0 }}>Organisms Isolated</label>
                        {canEdit && !mcsLocked && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={addOrganismRow}>
                            + Add Organism
                          </button>
                        )}
                      </div>
                      {mcsData.culture.organisms.length === 0 ? (
                        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          {mcsData.culture.growth === "No" ? "No growth." : "No organisms added."}
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {mcsData.culture.organisms.map((row, idx) => (
                            <div key={idx} style={{ display: "flex", gap: 8 }}>
                              <input
                                className="form-control"
                                style={{ flex: 2 }}
                                value={row.organism}
                                onChange={(e) => updateOrganismRow(idx, "organism", e.target.value)}
                                disabled={!canEdit || mcsLocked}
                                placeholder="e.g. Escherichia coli"
                              />
                              <input
                                className="form-control"
                                style={{ flex: 1 }}
                                value={row.colonyCount}
                                onChange={(e) => updateOrganismRow(idx, "colonyCount", e.target.value)}
                                disabled={!canEdit || mcsLocked}
                                placeholder="e.g. 10^5 CFU/mL"
                              />
                              {canEdit && !mcsLocked && (
                                <button type="button" className="btn btn-danger btn-sm" onClick={() => removeOrganismRow(idx)}>✕</button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="form-label">Culture Notes</label>
                      <textarea
                        className="form-control" rows={3}
                        value={mcsData.culture.cultureNotes}
                        onChange={(e) => setMcsData((prev) => ({ ...prev, culture: { ...prev.culture, cultureNotes: e.target.value } }))}
                        disabled={!canEdit || mcsLocked}
                      />
                    </div>
                  </div>

                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                      <div style={{ fontWeight: 700 }}>Antibiotic Sensitivity</div>
                      {canEdit && !mcsLocked && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={addSensitivityRow} disabled={antibiotics.length === 0}>
                          + Add Antibiotic
                        </button>
                      )}
                    </div>
                    {antibiotics.length === 0 ? (
                      <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                        No antibiotics in the sensitivity panel yet — add some via Laboratory &gt; Antibiotic Sensitivity Panel.
                      </div>
                    ) : mcsData.sensitivity.length === 0 ? (
                      <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No sensitivity rows added.</div>
                    ) : (
                      <div className="overflow-x-auto"><table className="emr-table">
                        <thead><tr><th>Antibiotic</th><th>Result</th>{canEdit && !mcsLocked && <th></th>}</tr></thead>
                        <tbody>
                          {mcsData.sensitivity.map((row, idx) => (
                            <tr key={idx}>
                              <td>
                                <SearchableSelect
                                  className="form-control"
                                  value={row.antibioticId}
                                  onChange={(e) => updateSensitivityRow(idx, "antibioticId", e.target.value)}
                                  disabled={!canEdit || mcsLocked}
                                >
                                  {antibiotics.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                </SearchableSelect>
                              </td>
                              <td>
                                <SearchableSelect
                                  className="form-control"
                                  value={row.result}
                                  onChange={(e) => updateSensitivityRow(idx, "result", e.target.value)}
                                  disabled={!canEdit || mcsLocked}
                                >
                                  <option value={SensitivityResult.SENSITIVE}>Susceptible (S)</option>
                                  <option value={SensitivityResult.INTERMEDIATE}>Intermediate (I)</option>
                                  <option value={SensitivityResult.RESISTANT}>Resistant (R)</option>
                                </SearchableSelect>
                              </td>
                              {canEdit && !mcsLocked && (
                                <td><button type="button" className="btn btn-danger btn-sm" onClick={() => removeSensitivityRow(idx)}>✕</button></td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table></div>
                    )}
                  </div>
                </div>
              ) : isBg ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                    <div style={{ fontWeight: 700, marginBottom: 16 }}>Forward (Cell) Grouping</div>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
                      {([["antiA", "Anti-A"], ["antiB", "Anti-B"], ["antiD", "Anti-D (Rh)"]] as const).map(([key, label]) => (
                        <div key={key}>
                          <label className="form-label">{label}</label>
                          <SearchableSelect
                            className="form-control"
                            value={bgData.forwardGrouping[key]}
                            onChange={(e) => setBgData((prev) => ({ ...prev, forwardGrouping: { ...prev.forwardGrouping, [key]: e.target.value } }))}
                            disabled={!canEdit || bgLocked}
                          >
                            <option value="">-- Select --</option>
                            <option value="Positive">Positive</option>
                            <option value="Negative">Negative</option>
                          </SearchableSelect>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                    <div style={{ fontWeight: 700, marginBottom: 16 }}>Reverse (Serum) Grouping</div>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                      {([["aCells", "A-Cells"], ["bCells", "B-Cells"]] as const).map(([key, label]) => (
                        <div key={key}>
                          <label className="form-label">{label}</label>
                          <SearchableSelect
                            className="form-control"
                            value={bgData.reverseGrouping[key]}
                            onChange={(e) => setBgData((prev) => ({ ...prev, reverseGrouping: { ...prev.reverseGrouping, [key]: e.target.value } }))}
                            disabled={!canEdit || bgLocked}
                          >
                            <option value="">-- Select --</option>
                            <option value="Positive">Positive</option>
                            <option value="Negative">Negative</option>
                          </SearchableSelect>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                    <div style={{ fontWeight: 700, marginBottom: 16 }}>Interpretation</div>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                      <div>
                        <label className="form-label">Interpreted Blood Group</label>
                        <SearchableSelect
                          className="form-control"
                          value={bgData.interpretedGroup}
                          onChange={(e) => setBgData((prev) => ({ ...prev, interpretedGroup: e.target.value }))}
                          disabled={!canEdit || bgLocked}
                        >
                          <option value="">-- Select --</option>
                          {Object.values(BloodGroup).map((g) => <option key={g} value={g}>{bloodGroupLabel(g)}</option>)}
                        </SearchableSelect>
                      </div>
                      <div>
                        <label className="form-label">Method</label>
                        <SearchableSelect
                          className="form-control"
                          value={bgData.method}
                          onChange={(e) => setBgData((prev) => ({ ...prev, method: e.target.value }))}
                          disabled={!canEdit || bgLocked}
                        >
                          <option value="">-- Select --</option>
                          {BG_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                        </SearchableSelect>
                      </div>
                    </div>
                    <div>
                      <label className="form-label">Remarks</label>
                      <textarea
                        className="form-control" rows={3}
                        value={bgData.remarks}
                        onChange={(e) => setBgData((prev) => ({ ...prev, remarks: e.target.value }))}
                        disabled={!canEdit || bgLocked}
                        placeholder="e.g. Forward/reverse grouping discrepancy noted, repeat sample requested..."
                      />
                    </div>
                  </div>
                </div>
              ) : useStructured ? (
                <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", padding: 20 }}>
                  {canEdit && (
                    <div style={{ display: "flex", gap: 16, marginBottom: 20 }}>
                      <SearchableSelect className="form-control" value={selectedParamKey} onChange={(e) => handleSelectParam(e.target.value)}>
                        <option value="">-- Add standard parameter --</option>
                        {ALL_STANDARD_PARAMS.filter(f => !parameters.some(p => p.name === f.label)).map(f => (
                          <option key={f.key} value={f.key}>{f.label}</option>
                        ))}
                      </SearchableSelect>
                    </div>
                  )}

                  <div className="overflow-x-auto"><table className="emr-table">
                    <thead><tr><th>Parameter</th><th>Value</th><th>Unit</th><th>Range</th>{canEdit && <th></th>}</tr></thead>
                    <tbody>
                      {parameters.map((p, idx) => {
                        const alreadySaved = !isScientistReviewing && inv?.status === "PARTIAL" && inv?.resultData?.parameters?.find((x: any) => x.name === p.name)?.value?.trim();
                        return (
                          <tr key={idx}>
                            <td>{p.name}</td>
                            <td>
                              <input
                                type="text" className="form-control"
                                value={!isCompleted && canEdit && !alreadySaved ? p.value : formatExponents(p.value)}
                                onChange={e => setParameters(prev => prev.map((x, j) => j === idx ? { ...x, value: e.target.value } : x))}
                                disabled={!canEdit || !!alreadySaved}
                              />
                            </td>
                            <td>{p.unit}</td>
                            <td>
                              {p.referenceRanges && p.referenceRanges.length > 0 ? (
                                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                  {p.referenceRanges.map((r, ri) => (
                                    <div key={ri} style={{ fontSize: "0.82rem", display: "flex", alignItems: "center", gap: 6 }}>
                                      <span><strong>{r.label}:</strong> {formatExponents(r.rangeText)}</span>
                                      {canEdit && !alreadySaved && (
                                        <button
                                          type="button"
                                          onClick={() => setParameters(prev => prev.map((x, j) => j === idx
                                            ? { ...x, referenceRanges: (x.referenceRanges || []).filter((_, rj) => rj !== ri) }
                                            : x
                                          ))}
                                          title={`Remove "${r.label}" reference — not applicable to this result`}
                                          style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "0.7rem", padding: 0, lineHeight: 1 }}
                                        >
                                          ✕
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                formatExponents(p.refRange)
                              )}
                            </td>
                            {canEdit && <td>{!alreadySaved && <button type="button" className="btn btn-danger btn-sm" onClick={() => setParameters(prev => prev.filter((_, j) => j !== idx))}>✕</button>}</td>}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></div>
                </div>
              ) : (
                <textarea
                  className="form-control" rows={10} value={rawTextData}
                  onChange={(e) => setRawTextData(e.target.value)} 
                  disabled={!canEdit || (!isScientistReviewing && inv?.status === "PARTIAL" && typeof inv?.resultData === 'string' && !!inv?.resultData.trim())}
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
                  {isScientistReviewing && (
                    <button type="button" className="btn btn-danger btn-lg" onClick={handleRerunTest} disabled={loading}>
                      🔄 Request Re-run
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-lg" onClick={() => router.back()}>Cancel</button>
                </div>
              </>
            )}
          </form>
        </div>
        
        {inv?.activityLogs && Array.isArray(inv.activityLogs) && inv.activityLogs.length > 0 && (
          <div className="glass animate-fade-up" style={{ maxWidth: 800, padding: 24, marginTop: 24, borderTop: "1px solid rgba(255,255,255,0.05)" }}>
            <h3 style={{ marginTop: 0, fontSize: "1.1rem" }}>📋 Audit History</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {inv.activityLogs.map((log: any, idx: number) => (
                <div key={idx} style={{ background: "rgba(255,255,255,0.03)", padding: 12, borderRadius: 8, fontSize: "0.85rem", borderLeft: "3px solid var(--primary-color)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                    <strong style={{ color: "var(--primary-light)" }}>{log.action}</strong>
                    <span style={{ color: "var(--text-muted)" }}>{new Date(log.date).toLocaleString("en-GB")}</span>
                  </div>
                  <div>By: {log.userName} ({log.userRole})</div>
                  {log.reason && <div style={{ marginTop: 4, fontStyle: "italic", color: "var(--text-muted)" }}>Reason: {log.reason}</div>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {showConfirmModal && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ padding: 32, maxWidth: 500, width: "100%" }}>
            <h3 style={{ marginTop: 0 }}>Confirm Result Submission</h3>
            <p>You are about to save this result. {isPartial ? "It will be saved as PARTIAL." : "It will be marked as COMPLETED and sent to the doctor."}</p>
            {reviewRequested && <p style={{ color: "var(--amber-400)" }}>⚠️ You have requested a review from a Lab Scientist.</p>}
            
            <div style={{ background: "var(--bg-tertiary)", padding: 16, borderRadius: 8, margin: "20px 0", maxHeight: 340, overflowY: "auto" }}>
              <strong>Summary:</strong> {result || "N/A"}<br/><br/>
              {isMcs ? (
                <>
                  <div><strong>Specimen:</strong> {mcsData.specimenType || "N/A"}</div>

                  {MICROSCOPY_FIELDS.some((f) => mcsData.microscopy[f.key]) && (
                    <>
                      <div style={{ marginTop: 10 }}><strong>Microscopy:</strong></div>
                      {MICROSCOPY_FIELDS.filter((f) => mcsData.microscopy[f.key]).map((f) => (
                        <div key={f.key} style={{ paddingLeft: 12 }}>{f.label}: {mcsData.microscopy[f.key]}</div>
                      ))}
                    </>
                  )}

                  <div style={{ marginTop: 10 }}><strong>Culture:</strong> {mcsData.culture.growth || "N/A"}</div>
                  {mcsData.culture.organisms.length > 0 && (
                    <div style={{ paddingLeft: 12 }}>
                      {mcsData.culture.organisms.map((o, i) => (
                        <div key={i}>{o.organism || "(unnamed)"}{o.colonyCount ? ` — ${o.colonyCount}` : ""}</div>
                      ))}
                    </div>
                  )}
                  {mcsData.culture.cultureNotes && (
                    <div style={{ paddingLeft: 12 }}>Notes: {mcsData.culture.cultureNotes}</div>
                  )}

                  {mcsData.sensitivity.length > 0 && (
                    <>
                      <div style={{ marginTop: 10 }}><strong>Sensitivity:</strong></div>
                      {mcsData.sensitivity.map((row, i) => (
                        <div key={i} style={{ paddingLeft: 12 }}>{row.antibioticName || "(unnamed)"}: {row.result || "—"}</div>
                      ))}
                    </>
                  )}
                </>
              ) : isBg ? (
                <>
                  <div><strong>Forward Grouping:</strong> Anti-A {bgData.forwardGrouping.antiA || "—"}, Anti-B {bgData.forwardGrouping.antiB || "—"}, Anti-D {bgData.forwardGrouping.antiD || "—"}</div>
                  <div style={{ marginTop: 6 }}><strong>Reverse Grouping:</strong> A-Cells {bgData.reverseGrouping.aCells || "—"}, B-Cells {bgData.reverseGrouping.bCells || "—"}</div>
                  <div style={{ marginTop: 6 }}><strong>Interpreted Blood Group:</strong> {bgData.interpretedGroup ? bloodGroupLabel(bgData.interpretedGroup) : "N/A"}</div>
                  {bgData.method && <div style={{ marginTop: 6 }}><strong>Method:</strong> {bgData.method}</div>}
                  {bgData.remarks && <div style={{ marginTop: 6 }}><strong>Remarks:</strong> {bgData.remarks}</div>}
                </>
              ) : useStructured ? parameters.map(p => <div key={p.name}>{p.name}: {p.value ? formatExponents(p.value) : "(empty)"} {p.unit}</div>) : rawTextData}
            </div>

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowConfirmModal(false)}>Back to Edit</button>
              <button className="btn btn-primary" onClick={submitFinalResult}>Confirm & Submit</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
