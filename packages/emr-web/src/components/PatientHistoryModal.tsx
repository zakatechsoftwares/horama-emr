"use client";
import { paediatricHistorySummary } from "@/lib/paediatrics";
import { useAuthStore } from "@/store/authStore";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { bloodGroupLabel } from "@/lib/bloodLabels";
import { RadiologyImageViewer, RadiologyImageItem } from "@/components/radiology/RadiologyImageViewer";
import { ScanImage } from "@/components/ScanImage";
import { formatCalendarDate } from "@/lib/pregnancy";

const statusBadge = (status: string) => {
  const colors: any = {
    PENDING: "rgba(245,158,11,0.2)",
    COMPLETED: "rgba(16,185,129,0.2)",
    GIVEN: "rgba(16,185,129,0.2)",
    REJECTED: "rgba(239,68,68,0.2)",
    CANCELLED: "rgba(239,68,68,0.2)",
    LOCKED: "rgba(99,102,241,0.2)",
    SUBMITTED: "rgba(26,94,140,0.2)",
  };
  const textColors: any = {
    PENDING: "var(--amber-400)",
    COMPLETED: "var(--teal-400)",
    GIVEN: "var(--teal-400)",
    REJECTED: "#f87171",
    CANCELLED: "#f87171",
    LOCKED: "#a5b4fc",
    SUBMITTED: "var(--teal-400)",
  };
  return (
    <span style={{ padding: "2px 8px", borderRadius: 4, background: colors[status] || "rgba(255,255,255,0.05)", color: textColors[status] || "var(--text-muted)", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
      {status}
    </span>
  );
};

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--teal-400)", marginBottom: 8, paddingBottom: 6, borderBottom: "1px solid var(--border-color)" }}>
        {title}
      </div>
      <div style={{ fontSize: "0.9rem" }}>{children}</div>
    </div>
  );
}

const NestedObjectRenderer = ({ data }: { data: any }) => {
  if (Array.isArray(data)) {
    // If it's a list of medical/clinical history items or exams
    if (data.length > 0 && typeof data[0] === "object" && data[0] !== null && (
      "present" in data[0] || 
      "label" in data[0] || 
      "procedure" in data[0] || 
      "diagnosis" in data[0] || 
      "problem" in data[0] || 
      "complaint" in data[0]
    )) {
      // Two different shapes share this branch: checklist items (present: true/false, e.g.
      // past medical conditions) and free-text entry rows with no present flag at all (e.g.
      // past surgical history, presenting complaints) that default to a single blank
      // {procedure: "", ...} template row until the doctor actually fills one in. A
      // checklist item is excluded when explicitly unchecked; a free-text row has no such
      // flag, so it's excluded instead when it has no real content to show — otherwise an
      // untouched blank row rendered as raw JSON (there's nothing else to display it as).
      const present = data.filter((x: any) => {
        if (x.present === false) return false;
        const eventName = x.label || x.diagnosis || x.procedure || x.problem || x.complaint;
        if (x.present === undefined && !eventName) return false;
        return true;
      });
      if (present.length === 0) return <span style={{ color: "var(--text-muted)", fontStyle: "italic", fontSize: "0.85rem" }}>No significant findings</span>;
      return (
        <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
          {present.map((f: any, i: number) => {
            const eventName = f.label || f.diagnosis || f.procedure || f.problem || f.complaint;
            if (!eventName) return null;
            const extraDetails = f.details || f.treatment;
            return (
              <li key={i}>
                <strong>{eventName}</strong>
                {f.duration ? ` — ${f.duration}` : ""}
                {f.date ? ` (${f.date})` : ""}
                {extraDetails ? ` — ${extraDetails}` : ""}
              </li>
            );
          })}
        </ul>
      );
    }


    // Generic array
    const validItems = data.filter((item: any) => {
      if (item === null || item === undefined || item === "" || item === false) return false;
      if (typeof item === "object" && Object.keys(item).length === 0) return false;
      return true;
    });

    if (validItems.length === 0) return null;

    return (
      <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
        {validItems.map((item: any, idx: number) => {
          const rendered = typeof item === "object" ? <NestedObjectRenderer data={item} /> : String(item);
          if (!rendered) return null;
          return <li key={idx}>{rendered}</li>;
        })}
      </ul>
    );
  }

  if (typeof data === "object" && data !== null) {
    const validKeys = Object.keys(data).filter(k => {
      const val = data[k];
      // Basic check: ignore false, null, undefined, empty string
      if (val === false || val === null || val === undefined || val === "") return false;
      // If it's an array, ignore if it's empty
      if (Array.isArray(val) && val.length === 0) return false;
      return true;
    });

    if (validKeys.length === 0) return null;
    
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4, marginBottom: 4 }}>
        {validKeys.map(k => {
          const val = data[k];
          return (
             <div key={k} style={{ paddingLeft: 10, borderLeft: "2px solid rgba(255,255,255,0.1)", fontSize: "0.85rem" }}>
               <strong style={{ color: "var(--text-secondary)", marginRight: 6 }}>{k.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase())}:</strong>
               {typeof val === "object" ? <NestedObjectRenderer data={val} /> : (val === true ? "Yes" : String(val))}
             </div>
          );
        })}
      </div>
    );
  }

  return <span style={{ fontSize: "0.85rem" }}>{String(data)}</span>;
}

const renderJSONExam = (data: any) => {
  if (!data) return null;
  let parsed = data;
  if (typeof data === "string") {
    try { parsed = JSON.parse(data); } catch { return <div style={{ whiteSpace: "pre-wrap", fontSize: "0.85rem" }}>{data}</div>; }
  }
  return <NestedObjectRenderer data={parsed} />;
};

const renderGeneralExam = (data: any) => {
  if (!data) return null;
  let parsed = data;
  if (typeof data === "string") {
    try { parsed = JSON.parse(data); } catch { return <div style={{ whiteSpace: "pre-wrap", fontSize: "0.85rem" }}>{data}</div>; }
  }

  let examObj = parsed;
  let vitalsObj = null;

  if (parsed && typeof parsed === "object" && ("appearance" in parsed || "vitals" in parsed)) {
    if (parsed.appearance) {
      if (typeof parsed.appearance === "string") {
         try { examObj = JSON.parse(parsed.appearance); } catch { examObj = { appearance: parsed.appearance }; }
      } else {
         examObj = parsed.appearance;
      }
    } else {
      examObj = {};
    }
    vitalsObj = parsed.vitals;
  }

  if (typeof examObj !== "object" || Array.isArray(examObj)) return renderJSONExam(examObj);

  const elements = [];
  const mentalState = ["conscious", "alert", "oriented"];
  const mentalArr = [];
  
  for (const ms of mentalState) {
    if (examObj[ms] === true) mentalArr.push(ms);
    else if (examObj[ms] === false) mentalArr.push(`not ${ms}`);
  }
  if (mentalArr.length > 0) {
    elements.push(<span key="mental" style={{ fontWeight: 600 }}>{mentalArr.join(", ").replace(/^./, s => s.toUpperCase())}</span>);
  }

  const others = [];
  for (const k of Object.keys(examObj)) {
    if (mentalState.includes(k)) continue;
    const val = examObj[k];
    if (typeof val === "boolean") {
       const readableKey = k.replace(/([A-Z])/g, ' $1').toLowerCase();
       if (val) others.push(readableKey);
       else others.push(`no ${readableKey}`);
    } else if (val) {
       others.push(String(val));
    }
  }

  if (others.length > 0) {
    elements.push(<span key="others">{others.join(", ")}</span>);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", fontSize: "0.85rem" }}>
        {elements.map((el, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center" }}>
            {el}
            {i < elements.length - 1 && <span style={{ margin: "0 10px", color: "var(--teal-500)" }}>•</span>}
          </div>
        ))}
      </div>
      {vitalsObj && (
         <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
           <strong>Vitals:</strong> {typeof vitalsObj === "string" ? vitalsObj : JSON.stringify(vitalsObj)}
         </div>
      )}
    </div>
  );
};

const renderROS = (rosData: any) => {
  if (!rosData) return null;
  let obj = rosData;
  if (typeof rosData === "string") {
    try { obj = JSON.parse(rosData); } catch { return <div>{rosData}</div>; }
  }
  const { _otherBySystem, ...systemsObj } = obj || {};
  const systems = Object.keys(systemsObj);
  if (systems.length === 0) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {systems.map(sys => {
        const symptoms = systemsObj[sys];
        const other = _otherBySystem?.[sys];
        if ((!symptoms || symptoms.length === 0) && !other) return null;
        const parts = [
          Array.isArray(symptoms) ? symptoms.join(", ") : symptoms ? String(symptoms) : "",
          other ? `Other: ${other}` : "",
        ].filter(Boolean);
        return (
          <div key={sys}>
            <strong style={{ color: "var(--text-secondary)" }}>{sys}:</strong> {parts.join(", ")}
          </div>
        );
      })}
    </div>
  );
};

const DataSection = ({ title, data, renderFn = renderJSONExam, fullWidth = false }: { title: string, data: any, renderFn?: any, fullWidth?: boolean }) => {
  if (!data) return null;
  const content = renderFn(data);
  if (!content) return null;
  return (
    <div style={{ background: "rgba(0,0,0,0.15)", padding: 12, borderRadius: 8, gridColumn: fullWidth ? "1 / -1" : undefined }}>
      <strong style={{ color: "var(--teal-400)", display: "block", marginBottom: 8 }}>{title}</strong>
      {content}
    </div>
  );
};

const ExamSection = ({ title, data, renderFn = renderJSONExam }: { title: string, data: any, renderFn?: any }) => {
  if (!data) return null;
  const content = renderFn(data);
  if (!content) return null;
  return (
    <div style={{ background: "rgba(255,255,255,0.02)", padding: 12, border: "1px dashed rgba(255,255,255,0.1)", borderRadius: 8 }}>
      <strong style={{ color: "var(--text-secondary)", display: "block", marginBottom: 6 }}>{title}</strong>
      {content}
    </div>
  );
};

const ANC_PMH_FIELDS = [
  { key: "hypertension", label: "Hypertension", detailKey: "hypertensionDetails" },
  { key: "chestDisease", label: "Chest Disease", detailKey: "chestDiseaseDetails" },
  { key: "kidneyDisease", label: "Kidney Disease", detailKey: "kidneyDiseaseDetails" },
  { key: "bloodTransfusion", label: "Blood Transfusion", detailKey: "bloodTransfusionDetails" },
  { key: "diabetesMellitus", label: "Diabetes Mellitus", detailKey: "diabetesMellitusDetails" },
  { key: "asthma", label: "Asthma", detailKey: "asthmaDetails" },
  { key: "epilepsy", label: "Epilepsy", detailKey: "epilepsyDetails" },
];

const ANC_FH_FIELDS = [
  { key: "fhMultiplePregnancy", label: "Multiple Pregnancy", detailKey: "fhMultipleRelation" },
  { key: "fhDiabetes", label: "Diabetes", detailKey: "fhDiabetesRelation" },
  { key: "fhHypertension", label: "Hypertension", detailKey: "fhHypertensionRelation" },
  { key: "fhHeartDisease", label: "Cardiac Disease", detailKey: "fhHeartRelation" },
  { key: "fhSickleCell", label: "Sickle Cell", detailKey: "fhSickleCellRelation" },
];

const buildAncChecklist = (data: any, fields: { key: string; label: string; detailKey: string }[]) =>
  fields.map((f) => ({ label: f.label, present: !!data[f.key], details: data[f.key] ? data[f.detailKey] : undefined }));

// Same labels/logic as Tab1Booking's Previous Pregnancies table (doctor/maternity/
// [patientId]/components/Tab1Booking.tsx) — kept in sync intentionally so this
// read-only view renders identically to the live booking form.
const PREGNANCY_OUTCOME_LABELS: Record<string, string> = {
  LIVE_BIRTH: "Live Birth / Delivery",
  MISCARRIAGE: "Miscarriage",
  ECTOPIC_PREGNANCY: "Ectopic Pregnancy",
  MOLAR_PREGNANCY: "Gestational Trophoblastic Disease (Molar Pregnancy)",
  OTHER: "Other",
};
const isCsDelivery = (p: any) => typeof p.modeOfDelivery === "string" && p.modeOfDelivery.toUpperCase().startsWith("CS");

// Mirrors the flags computed on the ANC patient binder header
// (doctor/maternity/[patientId]/page.tsx) so the same red flags a doctor sees while
// working the booking also show up here when reviewing past records.
const buildAncRedFlags = (booking: any): string[] => {
  const flags: string[] = [];
  const pa = booking.primaryAssessment;
  const mh = booking.medicalHistory;
  const prevPreg = booking.previousPregnancies || [];

  if (pa?.bp && parseInt(pa.bp.split("/")[0]) >= 160) flags.push("High BP");
  if (mh?.fhSickleCell) flags.push("Sickle Cell Risk");
  if (pa?.riskAssessmentStatus === "High risk") flags.push("High Risk Assessment");
  if (mh?.hypertension) flags.push("Hypertension (PMH)");
  if (prevPreg.some(isCsDelivery)) {
    flags.push("Previous CS");
  }
  if (booking.patient?.bloodGroup && booking.patient.bloodGroup.endsWith("_NEGATIVE")) {
    flags.push(`Rh Negative (${booking.patient.bloodGroup.replace(/_/g, " ")})`);
  }
  if (mh?.redFlag) flags.push(`🚩 ${mh.redFlag}`);
  return flags;
};

const omitKeys = (obj: any, keys: string[]) =>
  Object.fromEntries(Object.entries(obj || {}).filter(([k]) => !keys.includes(k)));

const AncRecordDetail = ({ booking }: { booking: any }) => {
  const pa = booking.primaryAssessment;
  const pel = booking.pelvicAssessment;
  const visits = booking.followupVisits || [];
  const prevPreg = booking.previousPregnancies || [];

  const paPicked = pa ? omitKeys(pa, ["id", "bookingId", "assessmentDate", "assessedById", "riskAssessmentStatus", "riskAssessmentComments", "vaginalExamination"]) : null;
  const pelPicked = pel ? omitKeys(pel, ["id", "bookingId", "assessmentDate"]) : null;

  const redFlags = buildAncRedFlags(booking);

  return (
    <div>
      {redFlags.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
          {redFlags.map((label, i) => (
            <span key={i} style={{ background: "rgba(239,68,68,0.1)", color: "var(--red-400)", padding: "4px 8px", borderRadius: 4, fontSize: "0.85rem", fontWeight: 600 }}>{label}</span>
          ))}
        </div>
      )}
      <div style={{ padding: "14px 18px", background: "rgba(26,94,140,0.07)", borderRadius: "var(--radius-md)", border: "1px solid rgba(26,94,140,0.2)", marginBottom: 24, display: "flex", flexWrap: "wrap", gap: 20 }}>
        <div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>ANC Number</div>
          <div style={{ fontWeight: 600 }}>{booking.ancNumber}</div>
        </div>
        <div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Booking Date</div>
          <div style={{ fontWeight: 600 }}>{new Date(booking.bookingDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</div>
        </div>
        <div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Gravida / Para</div>
          <div style={{ fontWeight: 600 }}>G{booking.gravida} P{booking.para}{booking.miscarriages ? ` (${booking.miscarriages} miscarriage${booking.miscarriages === 1 ? "" : "s"})` : ""}</div>
        </div>
        <div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>LMP / EDD</div>
          <div style={{ fontWeight: 600 }}>{formatCalendarDate(booking.lmp)} / {formatCalendarDate(booking.edd)}</div>
        </div>
        <div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Status</div>
          <div>{statusBadge(booking.status)}</div>
        </div>
      </div>

      {booking.medicalHistory && (
        <SectionCard title="Medical & Family History">
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <DataSection title="Past Medical History" data={buildAncChecklist(booking.medicalHistory, ANC_PMH_FIELDS)} />
            <DataSection title="Family History" data={buildAncChecklist(booking.medicalHistory, ANC_FH_FIELDS)} />
          </div>
          {booking.medicalHistory.otherPastHistory && (
            <div style={{ marginTop: 12, fontSize: "0.85rem" }}><strong>Other Past History:</strong> {booking.medicalHistory.otherPastHistory}</div>
          )}
          {booking.medicalHistory.fhOther && (
            <div style={{ marginTop: 6, fontSize: "0.85rem" }}><strong>Other Family History:</strong> {booking.medicalHistory.fhOther}</div>
          )}
        </SectionCard>
      )}

      {prevPreg.length > 0 && (() => {
        const csCount = prevPreg.filter(isCsDelivery).length;
        return (
        <SectionCard title="Previous Pregnancies">
          {csCount > 0 && (
            <span style={{ background: "rgba(239,68,68,0.1)", color: "var(--red-400)", padding: "4px 8px", borderRadius: 4, fontSize: "0.8rem", fontWeight: 700, marginBottom: 12, display: "inline-block" }}>
              {csCount} Previous CS
            </span>
          )}
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Outcome</th>
                  <th>Year</th>
                  <th>Duration (wks)</th>
                  <th>Preg, Labour & Puerperium</th>
                  <th>Mode of Delivery</th>
                  <th>Birth Weight (kg)</th>
                  <th>Sex</th>
                  <th>Status of Child</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {(() => { let csSeen = 0; return prevPreg.map((p: any, idx: number) => {
                  const outcome = p.outcomeType || "LIVE_BIRTH";
                  const isLiveBirth = outcome === "LIVE_BIRTH";
                  const isCs = isCsDelivery(p);
                  if (isCs) csSeen++;
                  return (
                  <tr key={p.id || idx}>
                    <td>{p.orderNumber || idx + 1}</td>
                    <td>
                      <span className={`badge ${isLiveBirth ? "badge-teal" : "badge-amber"}`}>{PREGNANCY_OUTCOME_LABELS[outcome] || outcome}</span>
                      {Array.isArray(p.babies) && p.babies.length > 1 && (
                        <span className="badge badge-amber" style={{ marginLeft: 6 }}>
                          {p.babies.length === 2 ? "Twins" : p.babies.length === 3 ? "Triplets" : p.babies.length === 4 ? "Quadruplets" : `${p.babies.length} babies`}
                        </span>
                      )}
                    </td>
                    <td>{p.dateOfBirth ? new Date(p.dateOfBirth).getFullYear() : "—"}</td>
                    <td>{p.durationOfPregnancy}</td>
                    <td>{p.pregnancyLabourPuerperium || "—"}</td>
                    <td>
                      {isCs ? (
                        <span style={{ color: "var(--red-400)", fontWeight: 600 }}>{p.modeOfDelivery} ({csSeen === 1 ? "1st" : csSeen === 2 ? "2nd" : csSeen === 3 ? "3rd" : `${csSeen}th`} CS)</span>
                      ) : (
                        p.modeOfDelivery || "—"
                      )}
                    </td>
                    <td>{Array.isArray(p.babies) && p.babies.length > 1 ? p.babies.map((b: any) => b.birthWeight || "—").join(", ") : (p.birthWeight || "—")}</td>
                    <td>{Array.isArray(p.babies) && p.babies.length > 1 ? p.babies.map((b: any) => b.sex || "—").join(", ") : (p.sex || "—")}</td>
                    <td>{Array.isArray(p.babies) && p.babies.length > 1 ? p.babies.map((b: any) => b.statusOfChild || "—").join(", ") : (p.statusOfChild || "—")}</td>
                    <td>{p.managementDetails || "—"}</td>
                  </tr>
                  );
                }); })()}
              </tbody>
            </table>
          </div>
        </SectionCard>
        );
      })()}

      {pa && (
        <SectionCard title="Primary Assessment (Booking Visit)">
          {pa.riskAssessmentStatus && (
            <div style={{ marginBottom: 12 }}>
              <span style={{ padding: "3px 10px", borderRadius: 4, fontWeight: 700, fontSize: "0.78rem", textTransform: "uppercase", background: pa.riskAssessmentStatus === "High risk" ? "rgba(239,68,68,0.15)" : "rgba(16,185,129,0.15)", color: pa.riskAssessmentStatus === "High risk" ? "#f87171" : "var(--teal-400)" }}>
                {pa.riskAssessmentStatus}
              </span>
              {pa.riskAssessmentComments && <div style={{ marginTop: 6, fontSize: "0.85rem", color: "var(--text-muted)" }}>{pa.riskAssessmentComments}</div>}
            </div>
          )}
          {renderJSONExam(paPicked)}
          {pa.vaginalExamination && (
            <div style={{ marginTop: 12, whiteSpace: "pre-wrap", fontSize: "0.85rem", background: "rgba(0,0,0,0.15)", padding: 10, borderRadius: 6 }}>
              <strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Vaginal Examination</strong>
              {pa.vaginalExamination}
            </div>
          )}
        </SectionCard>
      )}

      {visits.length > 0 && (
        <SectionCard title={`Follow-up Visits (${visits.length})`}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr>
                  {["#", "Date", "GA", "Fundal Ht", "Lie/Presentation", "FHS", "BP", "Weight", "Oedema", "Presenting Complaint", "Management Plan", "Remarks"].map((h) => (
                    <th key={h} style={{ padding: "6px 10px", textAlign: "left", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", borderBottom: "1px solid var(--border-color)" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visits.map((v: any) => (
                  <tr key={v.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <td style={{ padding: "8px 10px" }}>{v.visitNumber}</td>
                    <td style={{ padding: "8px 10px" }}>{new Date(v.visitDate).toLocaleDateString("en-GB")}</td>
                    <td style={{ padding: "8px 10px" }}>{v.gestationalAgeDays ? `${Math.floor(v.gestationalAgeDays / 7)}w${v.gestationalAgeDays % 7}d` : "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.fundalHeightCm ?? "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{[v.lie, v.presentationPosition].filter(Boolean).join(" / ") || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.fetalHeartSounds || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.bpMmhg || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.weightKg ?? "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.oedema || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.presentingComplaint || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.managementPlan || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>{v.remarks || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {pel && (
        <SectionCard title="Pelvic Assessment / Postnatal">
          {renderJSONExam(pelPicked)}
        </SectionCard>
      )}
    </div>
  );
};

// Encounter.consultationType stores whatever the "Consultation Type" dropdown
// (doctor/encounter/new/page.tsx) was set to — which is a Service.id, not its
// name (older records may instead hold a Service.code or free-text name).
// invoiceService.ts resolves it the same three ways when picking the
// consultation fee to bill; without doing the same here, this would just
// display a raw service UUID instead of a readable visit type.
export function resolveConsultationTypeLabel(consultationType: string | null | undefined, services: any[]): string {
  if (!consultationType) return "";
  const byId = services.find((s) => s.id === consultationType);
  if (byId) return byId.name;
  const byCode = services.find((s) => s.code === consultationType);
  if (byCode) return byCode.name;
  return consultationType;
}

export function PatientHistoryModal({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const { data: encounters = [], isLoading } = useQuery({
    queryKey: ["patient-history", patientId],
    queryFn: () => api.get(`/encounters/patient/${patientId}`).then(r => r.data),
  });

  // Catalog lookup for resolveConsultationTypeLabel — rarely changes within a
  // session, so a long staleTime avoids refetching it every time this modal opens.
  const { data: services = [] } = useQuery({
    queryKey: ["services-catalog-all"],
    // all=true — a past encounter may reference a service that's since been
    // deactivated; excluding those would just show the raw id again for it.
    queryFn: () => api.get("/services?all=true").then(r => r.data),
    staleTime: 5 * 60 * 1000,
  });

  const [selectedEncounter, setSelectedEncounter] = useState<any>(null);
  const [selected,choose]=useState<HistoryEntry|null>(null);
  const [viewerImages, setViewerImages] = useState<{ images: RadiologyImageItem[]; index: number; title: string } | null>(null);



  return (
    <>
    <div className="modal-backdrop">
      <div className="modal-content" style={{ width: "100%", maxWidth: 1000, display: "flex", flexDirection: "column" }}>

        {/* Header */}
        <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>📖 Past Medical Records</h2>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕ Close</button>
        </div>

        <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
          {/* Sidebar - Encounter List */}
          <div style={{ width: 260, borderRight: "1px solid var(--border-color)", overflowY: "auto", padding: 10, flexShrink: 0 }}>
            {isLoading && <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>}
            {!isLoading && encounters.length === 0 && (
              <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)", fontSize: "0.9rem" }}>
                No other submitted encounters.
              </div>
            )}
            <HistoryChoices patientId={patientId} selected={selected} choose={item=>{choose(item);setSelectedEncounter(null)}}/>
            {encounters.map((enc: any) => (
              <div
                key={enc.id}
                onClick={() => { setSelectedEncounter(enc); choose(null); }}
                style={{
                  padding: "10px 14px",
                  marginBottom: 6,
                  borderRadius: "var(--radius-md)",
                  cursor: "pointer",
                  background: selectedEncounter?.id === enc.id ? "rgba(26,94,140,0.15)" : "rgba(255,255,255,0.02)",
                  border: `1px solid ${selectedEncounter?.id === enc.id ? "var(--teal-500)" : "var(--border-color)"}`,
                  transition: "all 0.15s"
                }}
              >
                <div style={{ fontWeight: 600, color: "var(--teal-400)", fontSize: "0.85rem", marginBottom: 4 }}>
                  {new Date(enc.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                </div>
                <div style={{ fontSize: "0.8rem", marginBottom: 4 }}>{resolveConsultationTypeLabel(enc.consultationType, services) || enc.type}</div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 4 }}>Dr. {(enc.doctor ? enc.doctor.firstName + ' ' + enc.doctor.lastName : '')}</div>
                {statusBadge(enc.status)}
              </div>
            ))}

                      </div>

          {/* Main Content - Encounter Details */}
          <div style={{ flex: 1, overflowY: "auto", padding: 24 }}>
            {selected ? <HistoryDetail patientId={patientId} item={selected}/> : !selectedEncounter ? (
              <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: "2rem" }}>📋</div>
                <div>Select a record on the left to view details</div>
              </div>
            ) : (
              <div>
                {/* Summary Header */}
                <div style={{ padding: "14px 18px", background: "rgba(26,94,140,0.07)", borderRadius: "var(--radius-md)", border: "1px solid rgba(26,94,140,0.2)", marginBottom: 24, display: "flex", flexWrap: "wrap", gap: 20 }}>
                  <div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Date</div>
                    <div style={{ fontWeight: 600 }}>{new Date(selectedEncounter.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Doctor</div>
                    <div style={{ fontWeight: 600 }}>Dr. {(selectedEncounter.doctor ? selectedEncounter.doctor.firstName + ' ' + selectedEncounter.doctor.lastName : '')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Visit Type</div>
                    <div style={{ fontWeight: 600 }}>{resolveConsultationTypeLabel(selectedEncounter.consultationType, services) || selectedEncounter.type}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Status</div>
                    <div>{statusBadge(selectedEncounter.status)}</div>
                  </div>
                </div>

                {/* --- 1. HISTORY SECTIONS --- */}
                
                {selectedEncounter.presentingComplaints && (
                  <SectionCard title="Presenting Complaints">
                    {renderJSONExam(selectedEncounter.presentingComplaints)}
                  </SectionCard>
                )}

                {selectedEncounter.historyOfPresentingComplaint && (
                  <SectionCard title="History of Presenting Complaint">
                    <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.7, background: "rgba(0,0,0,0.15)", padding: 12, borderRadius: 8 }}>
                      {selectedEncounter.historyOfPresentingComplaint}
                    </div>
                  </SectionCard>
                )}

                {selectedEncounter.reviewOfSystems && Object.keys(selectedEncounter.reviewOfSystems || {}).length > 0 && (
                  <SectionCard title="Review of Systems">
                    {renderROS(selectedEncounter.reviewOfSystems)}
                  </SectionCard>
                )}

                {/* Past Histories */}
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
                  <DataSection title="Past Medical History" data={selectedEncounter.pastMedicalHistory} />
                  <DataSection title="Past Surgical History" data={selectedEncounter.pastSurgicalHistory} />
                  <DataSection title="Medication History" data={selectedEncounter.medicationHistory} />
                  <DataSection title="Allergy History" data={selectedEncounter.allergyHistory} />
                  <DataSection title="Family History" data={selectedEncounter.familyHistory} />
                  <DataSection title="Social History" data={selectedEncounter.socialHistory} />
                  {selectedEncounter.paediatricHistory && (
                    <DataSection title="Paediatric History" data={paediatricHistorySummary(selectedEncounter.paediatricHistory)} fullWidth />
                  )}
                  <DataSection title="OB/GYN History" data={selectedEncounter.obstetricsGynHistory} fullWidth />
                </div>


                {/* --- 2. EXAMINATIONS --- */}
                <SectionCard title="Examination Findings">
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <ExamSection title="General Examination" data={selectedEncounter.generalExamination} renderFn={renderGeneralExam} />
                    <ExamSection title="Cardiovascular" data={selectedEncounter.cardiovascularExam} />
                    <ExamSection title="Respiratory" data={selectedEncounter.respiratoryExam} />
                    <ExamSection title="Abdominal" data={selectedEncounter.abdominalExam} />
                    <ExamSection title="Neurological" data={selectedEncounter.neurologicalExam} />
                    <ExamSection title="Musculoskeletal" data={selectedEncounter.musculoskeletalExam} />
                    <ExamSection title="Skin" data={selectedEncounter.skinExam} />
                    <ExamSection title="OB/GYN" data={selectedEncounter.obGynExam} />
                  </div>
                </SectionCard>


                {/* --- 3. ASSESSMENT & PLAN --- */}

                {selectedEncounter.problemList && (selectedEncounter.problemList as string[]).length > 0 && (
                  <SectionCard title="Diagnosis / Problem List">
                    <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
                      {(selectedEncounter.problemList as string[]).map((p: string, i: number) => (
                        <li key={i} style={{ fontWeight: 500 }}>{p}</li>
                      ))}
                    </ul>
                  </SectionCard>
                )}

                {selectedEncounter.differentialDiagnoses && (selectedEncounter.differentialDiagnoses as any[]).length > 0 && (
                  <SectionCard title="Differential Diagnoses">
                    <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
                      {(selectedEncounter.differentialDiagnoses as any[]).map((d: any, i: number) => (
                        <li key={i}>{typeof d === "string" ? d : d.diagnosis || JSON.stringify(d)}</li>
                      ))}
                    </ul>
                  </SectionCard>
                )}

                {selectedEncounter.managementPlan && (
                  <SectionCard title="Management Plan">
                    <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}>
                      {selectedEncounter.managementPlan}
                    </div>
                  </SectionCard>
                )}

                {/* --- 4. ORDERS --- */}

                {selectedEncounter.prescriptions && selectedEncounter.prescriptions.length > 0 && (
                  <SectionCard title={`Drug Prescriptions (${selectedEncounter.prescriptions.reduce((sum: number, rx: any) => sum + (rx.lines?.length || 0), 0)} drugs)`}>
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                        <thead>
                          <tr>
                            {["Drug", "Dose", "Frequency", "Duration", "Route", "Qty", "Status"].map(h => (
                              <th key={h} style={{ padding: "6px 10px", textAlign: "left", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", borderBottom: "1px solid var(--border-color)" }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {selectedEncounter.prescriptions.flatMap((rx: any) =>
                            (rx.lines || []).map((line: any) => (
                              <tr key={line.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                                <td style={{ padding: "8px 10px", fontWeight: 500 }}>
                                  {line.drugItem?.genericName || line.drugName}
                                  {line.drugItem?.strength && <span style={{ color: "var(--text-muted)", marginLeft: 6, fontSize: "0.8rem" }}>({line.drugItem.strength})</span>}
                                </td>
                                <td style={{ padding: "8px 10px" }}>{line.dose}</td>
                                <td style={{ padding: "8px 10px" }}>{line.frequency}</td>
                                <td style={{ padding: "8px 10px" }}>{line.duration}</td>
                                <td style={{ padding: "8px 10px" }}>{line.route}</td>
                                <td style={{ padding: "8px 10px" }}>{line.quantity}</td>
                                <td style={{ padding: "8px 10px" }}>{statusBadge(line.status)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </SectionCard>
                )}

                {selectedEncounter.investigations && selectedEncounter.investigations.length > 0 && (
                  <SectionCard title={`Investigations & Diagnostic Results (${selectedEncounter.investigations.length})`}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      {selectedEncounter.investigations.map((inv: any) => {
                        const cat = (inv.service?.category || "").toUpperCase();
                        const isLab = cat === "LABORATORY" || cat === "LAB" || cat === "PATHOLOGY";
                        const isRad = cat === "RADIOLOGY" || cat === "IMAGING" || cat === "X-RAY" || cat === "CT" || cat === "MRI";
                        const isObs = cat === "ULTRASOUND" || cat.includes("OBSTETRIC") || cat.includes("ULTRASOUND");
                        
                        const categoryLabel = isObs ? "👶 Ultrasound Scan" : (isRad ? "🩻 Radiology" : (isLab ? "🧪 Laboratory" : `🔬 ${inv.service?.category || "Diagnostic"}`));

                        return (
                          <div key={inv.id} style={{ padding: "14px 16px", background: "rgba(0,0,0,0.18)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 8 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontWeight: 700, fontSize: "0.92rem" }}>{inv.service?.name}</span>
                                <span style={{ padding: "2px 8px", borderRadius: 4, background: "rgba(20,184,166,0.12)", color: "var(--teal-400)", fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase" }}>
                                  {categoryLabel}
                                </span>
                                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.urgency}</span>
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                {statusBadge(inv.status)}
                              </div>
                            </div>

                            {/* Result Findings Narrative */}
                            {inv.result && (
                              <div style={{ marginTop: 8 }}>
                                <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>
                                  Findings / Report Narrative:
                                </div>
                                <div style={{ whiteSpace: "pre-wrap", fontSize: "0.875rem", background: "rgba(26,94,140,0.08)", padding: "10px 14px", borderRadius: 6, borderLeft: "3px solid var(--teal-500)", marginBottom: inv.resultData ? 8 : 0, lineHeight: 1.6 }}>
                                  {inv.result}
                                </div>
                              </div>
                            )}

                            {/* Unstructured resultData — saved as a plain string when the
                                result was entered as free text rather than named parameters. */}
                            {inv.resultData && typeof inv.resultData === "string" && inv.resultData.trim() && (
                              <div style={{ marginTop: 8 }}>
                                <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>
                                  Detailed Findings:
                                </div>
                                <div style={{ whiteSpace: "pre-wrap", fontSize: "0.85rem", background: "rgba(0,0,0,0.2)", padding: 10, borderRadius: 6, fontFamily: "monospace" }}>
                                  {inv.resultData}
                                </div>
                              </div>
                            )}

                            {/* Structured resultData (Lab Parameters, Biometrics, Images).
                                Each block below matches one shape the lab result-entry page
                                (laboratory/result/[invId]/page.tsx's submitFinalResult) can
                                produce — there's no generic fallback here, so a new result
                                format (a new entry in servicesController's
                                VALID_RESULT_TEMPLATES) needs its own block added below or its
                                results will silently show nothing in Past Medical Records.
                                Also keep doctor/results/page.tsx's matching block in sync. */}
                            {inv.resultData && typeof inv.resultData !== "string" && (
                              <div style={{ marginTop: 8 }}>
                                {/* Blood Grouping — same fields as the result-entry confirmation
                                    view (laboratory/result/[invId]/page.tsx), previously not
                                    rendered here at all. */}
                                {inv.resultData.bloodGrouping && (
                                  <div style={{ marginTop: 8 }}>
                                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>
                                      Blood Grouping:
                                    </div>
                                    <div style={{ background: "rgba(0,0,0,0.25)", padding: 10, borderRadius: 6, border: "1px solid rgba(255,255,255,0.05)", fontSize: "0.85rem" }}>
                                      <div><strong>Forward Grouping:</strong> Anti-A {inv.resultData.bloodGrouping.forwardGrouping?.antiA || "—"}, Anti-B {inv.resultData.bloodGrouping.forwardGrouping?.antiB || "—"}, Anti-D {inv.resultData.bloodGrouping.forwardGrouping?.antiD || "—"}</div>
                                      <div style={{ marginTop: 6 }}><strong>Reverse Grouping:</strong> A-Cells {inv.resultData.bloodGrouping.reverseGrouping?.aCells || "—"}, B-Cells {inv.resultData.bloodGrouping.reverseGrouping?.bCells || "—"}</div>
                                      <div style={{ marginTop: 6 }}><strong>Interpreted Blood Group:</strong> {inv.resultData.bloodGrouping.interpretedGroup ? bloodGroupLabel(inv.resultData.bloodGrouping.interpretedGroup) : "N/A"}</div>
                                      {inv.resultData.bloodGrouping.method && <div style={{ marginTop: 6 }}><strong>Method:</strong> {inv.resultData.bloodGrouping.method}</div>}
                                      {inv.resultData.bloodGrouping.remarks && <div style={{ marginTop: 6 }}><strong>Remarks:</strong> {inv.resultData.bloodGrouping.remarks}</div>}
                                    </div>
                                  </div>
                                )}

                                {/* 0. MCS (Microscopy, Culture & Sensitivity) */}
                                {inv.resultData.mcs && (
                                  <div style={{ marginTop: 8 }}>
                                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>
                                      Microscopy, Culture & Sensitivity:
                                    </div>
                                    <div style={{ background: "rgba(0,0,0,0.25)", padding: 10, borderRadius: 6, border: "1px solid rgba(255,255,255,0.05)", fontSize: "0.85rem" }}>
                                      <div style={{ marginBottom: 6 }}><strong>Specimen:</strong> {inv.resultData.mcs.specimenType || "—"}</div>
                                      {inv.resultData.mcs.microscopy && Object.entries(inv.resultData.mcs.microscopy).filter(([, v]) => v).length > 0 && (
                                        <div style={{ marginBottom: 6 }}>
                                          <strong>Microscopy:</strong>{" "}
                                          {Object.entries(inv.resultData.mcs.microscopy).filter(([, v]) => v).map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}: ${v}`).join(" · ")}
                                        </div>
                                      )}
                                      <div style={{ marginBottom: 8 }}>
                                        <strong>Culture:</strong>{" "}
                                        {inv.resultData.mcs.culture?.organisms && inv.resultData.mcs.culture.organisms.length > 0
                                          ? inv.resultData.mcs.culture.organisms.map((o: any, i: number) => (
                                              <span key={i}>{i > 0 ? ", " : ""}{o.organism}{o.colonyCount ? ` (${o.colonyCount})` : ""}</span>
                                            ))
                                          : (inv.resultData.mcs.culture?.growth === "No" ? "No growth" : "—")}
                                      </div>
                                      {inv.resultData.mcs.sensitivity && inv.resultData.mcs.sensitivity.length > 0 && (
                                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                                          <thead>
                                            <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                              <th style={{ textAlign: "left", padding: "4px 6px", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Antibiotic</th>
                                              <th style={{ textAlign: "right", padding: "4px 6px", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Result</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {inv.resultData.mcs.sensitivity.map((row: any, idx: number) => (
                                              <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                                <td style={{ padding: "4px 6px" }}>{row.antibioticName}</td>
                                                <td style={{ padding: "4px 6px", textAlign: "right", fontWeight: 700, color: row.result === "S" ? "var(--teal-400)" : row.result === "R" ? "#f87171" : "var(--amber-400)" }}>
                                                  {row.result}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {/* 1. Lab Parameters Table */}
                                {inv.resultData.parameters && Array.isArray(inv.resultData.parameters) && inv.resultData.parameters.length > 0 && (
                                  <div style={{ marginTop: 8 }}>
                                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>
                                      Laboratory Parameter Breakdown:
                                    </div>
                                    <div className="overflow-x-auto" style={{ background: "rgba(0,0,0,0.25)", padding: 8, borderRadius: 6, border: "1px solid rgba(255,255,255,0.05)" }}>
                                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
                                        <thead>
                                          <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                            <th style={{ textAlign: "left", padding: "4px 6px", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Parameter</th>
                                            <th style={{ textAlign: "right", padding: "4px 6px", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Value</th>
                                            <th style={{ textAlign: "center", padding: "4px 6px", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", width: 70 }}>Unit</th>
                                            <th style={{ textAlign: "right", padding: "4px 6px", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", width: 90 }}>Ref. Range</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {inv.resultData.parameters.map((p: any, idx: number) => (
                                            <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                              <td style={{ padding: "4px 6px", fontWeight: 600 }}>{p.name}</td>
                                              <td style={{ padding: "4px 6px", fontWeight: 700, color: "var(--teal-400)", textAlign: "right" }}>{p.value}</td>
                                              <td style={{ padding: "4px 6px", color: "var(--text-muted)", textAlign: "center", fontSize: "0.75rem" }}>{p.unit || "—"}</td>
                                              <td style={{ padding: "4px 6px", color: "var(--text-muted)", textAlign: "right", fontSize: "0.75rem" }}>
                                                {p.referenceRanges && p.referenceRanges.length > 0
                                                  ? p.referenceRanges.map((r: any, ri: number) => <div key={ri}>{r.label}: {r.rangeText}</div>)
                                                  : (p.refRange || "—")}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}

                                {/* 2. Biometrics / Scan Measurements (Ultrasound / GE Voluson) */}
                                {inv.resultData.biometrics && (
                                  <div style={{ marginTop: 8 }}>
                                    <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>
                                      Ultrasound Biometrics & Fetal Evaluation:
                                    </div>
                                    <div style={{ background: "rgba(0,0,0,0.25)", padding: "10px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.05)", fontSize: "0.82rem" }}>
                                      {renderJSONExam(inv.resultData.biometrics)}
                                    </div>
                                  </div>
                                )}

                                {/* 3. Report Template / Text */}
                                {inv.resultData.templateText && !inv.result && (
                                  <div style={{ marginTop: 8, whiteSpace: "pre-wrap", fontSize: "0.85rem", background: "rgba(0,0,0,0.2)", padding: 10, borderRadius: 6, fontFamily: "monospace" }}>
                                    {inv.resultData.templateText}
                                  </div>
                                )}

                                {/* 4. Radiology / Ultrasound Scan Images & DICOM Files */}
                                {inv.resultData.images && Array.isArray(inv.resultData.images) && inv.resultData.images.length > 0 && (
                                  <div style={{ marginTop: 10 }}>
                                    <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", textTransform: "uppercase", marginBottom: 6, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                                      📸 Diagnostic Scan Images & Attachments ({inv.resultData.images.length}):
                                    </div>
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                                      {inv.resultData.images.map((img: any, imgIdx: number) => {
                                        const isImg = !img.isDicom && (img.mimeType?.startsWith("image/") || (img.url && (img.url.startsWith("data:image") || img.url.match(/\.(png|jpg|jpeg|webp)$/i))));
                                        return (
                                          <div
                                            key={imgIdx}
                                            onClick={() => setViewerImages({ images: inv.resultData.images, index: imgIdx, title: inv.service?.name || categoryLabel })}
                                            title="Click to open the scan viewer"
                                            style={{ width: 130, background: "rgba(0,0,0,0.3)", borderRadius: 6, padding: 6, border: "1px solid var(--border-color)", textAlign: "center", cursor: "pointer" }}
                                          >
                                            {isImg ? (
                                              <ScanImage src={img.url} mimeType={img.mimeType} alt={img.caption || img.name} style={{ width: "100%", height: 80, objectFit: "cover", borderRadius: 4 }} />
                                            ) : (
                                              <div style={{ height: 80, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,0.05)", borderRadius: 4 }}>
                                                <span style={{ fontSize: "1.3rem" }}>🩻</span>
                                                <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 2 }}>{img.isDicom ? "DICOM Scan" : "File Attachment"}</span>
                                              </div>
                                            )}
                                            <div style={{ fontSize: "0.68rem", fontWeight: 600, marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                              {img.caption || img.name}
                                            </div>
                                            <span style={{ fontSize: "0.68rem", color: "var(--teal-400)", textDecoration: "underline", marginTop: 2, display: "inline-block" }}>
                                              View Scan
                                            </span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Notes & Clinical Comments */}
                            {inv.notes && (
                              <div style={{ marginTop: 8, fontSize: "0.8rem", color: "var(--text-muted)", fontStyle: "italic" }}>
                                <strong>Notes:</strong> {inv.notes}
                              </div>
                            )}

                            {inv.resultedAt && (
                              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 6, textAlign: "right" }}>
                                Resulted: {new Date(inv.resultedAt).toLocaleString()}
                              </div>
                            )}

                            {!inv.result && !inv.resultData && inv.status === "PENDING" && (
                              <div style={{ marginTop: 4, fontSize: "0.8rem", color: "var(--text-muted)", fontStyle: "italic" }}>Awaiting result</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </SectionCard>
                )}

                {selectedEncounter.procedures && selectedEncounter.procedures.length > 0 && (
                  <SectionCard title="Procedures">
                    <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
                      {selectedEncounter.procedures.map((p: any, i: number) => (
                        <li key={i}>{p.serviceName || p.service?.name || p.name}</li>
                      ))}
                    </ul>
                  </SectionCard>
                )}

              </div>
            )}
          </div>
        </div>

      </div>
    </div>

    {viewerImages && (
      <RadiologyImageViewer
        images={viewerImages.images}
        initialIndex={viewerImages.index}
        title={viewerImages.title}
        onClose={() => setViewerImages(null)}
      />
    )}
    </>
  );
}

type HistoryEntry={kind:"anc"|"guide"|"stay";id:string;date:string;title:string;subtitle:string};
const dateLabel=(value:string)=>value?new Date(value).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"}):"";
function useMaternityHistory(patientId:string){
  const anc=useQuery({queryKey:["patient-anc-bookings",patientId],
    queryFn:()=>api.get(`/maternity/bookings/patient/${patientId}`).then(r=>r.data)});
  const history=useQuery({queryKey:["patient-maternity-history",patientId],
    queryFn:()=>api.get(`/labour/history/${patientId}`).then(r=>r.data)});
  const entries:HistoryEntry[]=[];
  for(const b of anc.data??[]) entries.push({kind:"anc",id:b.id,date:b.bookingDate,
    title:"Antenatal care · "+b.ancNumber,subtitle:"Booking and follow-up visits · "+b.status});
  const guides=history.data?.guides??[];
  for(const g of guides) entries.push({kind:"guide",id:g.id,date:g.createdAt,
    title:"Labour ward · Care Guide "+g.guideNumber,subtitle:g.deliveryTime?"Delivery recorded "+dateLabel(g.deliveryTime):g.status});
  for(const stay of history.data?.stays??[]){
    const postnatal=guides.some((g:any)=>g.admissionId===stay.id && g.status==="DELIVERED");
    entries.push({kind:"stay",id:stay.id,date:stay.admissionDate,
      title:postnatal?"Postnatal care · Admission and discharge":"Admission and discharge",
      subtitle:[stay.ward?.name,stay.dischargeDate?"Discharged "+dateLabel(stay.dischargeDate):stay.status.replaceAll("_"," ")].filter(Boolean).join(" · ")});
  }
  entries.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
  return {entries,failed:anc.isError||history.isError,loading:anc.isLoading||history.isLoading};
}

function HistoryChoices({patientId,selected,choose}:{patientId:string;selected:HistoryEntry|null;choose:(item:HistoryEntry)=>void}){
  const {entries,failed,loading}=useMaternityHistory(patientId);
  if(!entries.length && !failed && !loading)return null;
  return <section style={{marginBottom:16}}>
    <h3 className="section-title">Maternity and admissions</h3>
    {loading && <p>Loading history…</p>}
    {failed && <p role="alert">Some history could not be loaded. Reopen the folder to retry.</p>}
    {entries.map(item=><button type="button" key={item.kind+item.id}
      aria-pressed={selected?.id===item.id && selected.kind===item.kind}
      style={{display:"block",textAlign:"left",width:"100%",cursor:"pointer",padding:12,marginTop:6,borderRadius:8,
        color:"inherit",border:"1px solid var(--border-color)",background:selected?.id===item.id?"rgba(26,150,150,.16)":"transparent"}}
      onClick={()=>choose(item)}>
      <strong>{item.title}</strong><br/>{dateLabel(item.date)}<br/><small>{item.subtitle}</small>
    </button>)}
  </section>;
}

function clinicalText(value:any):string{
  if(value==null)return "";
  if(Array.isArray(value))return value.map(clinicalText).join(", ");
  if(typeof value==="object")return Object.entries(value).map(([key,val])=>key+" "+clinicalText(val)).join(" · ");
  return typeof value==="boolean"?(value?"Yes":"No"):String(value);
}
function ClinicalFields({row,fields}:{row:any;fields:string}){
  return <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(185px,1fr))",gap:10,marginBlock:12}}>
    {fields.split(" ").filter(k=>row[k]!=null && row[k]!=="").map(k=><div key={k} style={{overflowWrap:"anywhere",whiteSpace:"pre-wrap"}}>
      <small style={{display:"block",color:"var(--text-muted)",textTransform:"capitalize"}}>{k.replace(/([A-Z])/g," $1")}</small>
      {typeof row[k]==="string" && /^\d{4}-\d\d-\d\dT/.test(row[k])?dateLabel(row[k]):clinicalText(row[k])}
    </div>)}
  </div>;
}
function HistoryDetail({patientId,item}:{patientId:string;item:HistoryEntry}){
  const role=useAuthStore(state=>state.user?.role);
  const path=item.kind==="anc"?`/maternity/bookings/${item.id}`:item.kind==="guide"?`/labour/records/${item.id}`:`/labour/history/${patientId}/stays/${item.id}`;
  const {data:r,isLoading,refetch}=useQuery({queryKey:["clinical-history-detail",patientId,path],
    queryFn:()=>api.get(path).then(res=>res.data)});
  if(isLoading)return <p>Loading record…</p>;
  if(!r || r.patientId!==patientId)return <button className="btn btn-secondary" onClick={()=>refetch()}>Record unavailable. Retry</button>;
  if(item.kind==="anc")return <AncRecordDetail booking={r}/>;
  if(item.kind==="guide")return <>
    <SectionCard title={item.title}>
      <ClinicalFields row={r} fields="status wardBed parity labourOnsetTime labourOnsetType activeLabourDiagnosisTime romDate romTime romType riskFactors"/>
      {(role==="DOCTOR"||role==="NURSE") && <a className="btn btn-secondary btn-sm" href={`/${role==="DOCTOR"?"doctor":"nurse"}/labour/${r.id}`}>Open Labour Care Guide</a>}
    </SectionCard>
    <SectionCard title="Labour Care Guide observations">
      {!r.observations.length && <p>No observations recorded.</p>}
      {r.observations.map((o:any)=><details key={o.id}><summary>{dateLabel(o.observationTime)} · {o.stage} · {o.initials}</summary>
        <ClinicalFields row={o} fields="cervicalDilatationCm stage pushingBegun fetalDescent fhrBaseline fhrDeceleration amnioticFluid fetalPosition caput moulding contractionsPer10Min contractionDurationSec pulseBpm systolicBp diastolicBp temperatureC urineProtein urineAcetone oxytocinUnitsPerLitre oxytocinDropsPerMin medicine ivFluids birthCompanion painRelief oralFluids posture alertsTriggered alertActioned alertActionNotes alertActionedAt"/>
      </details>)}
    </SectionCard>
    {r.deliveryOutcomes.map((d:any,i:number)=><SectionCard title={"Delivery and immediate postnatal care · Baby "+(i+1)} key={d.id}>
      <ClinicalFields row={d} fields="deliveryDatetime modeOfDelivery indication secondStageDurationMin thirdStageManagement placentaDeliveryTime bloodLossMl perineum complications babyBirthWeightG babySex babyApgar1Min babyApgar5Min babyApgar10Min babyResuscitation babyOutcome immediatePostnatalBp immediatePostnatalPulse notes"/>
    </SectionCard>)}
  </>;
  return <>
    <SectionCard title={item.title}>
      <strong>{r.ward?.name}</strong>
      <ClinicalFields row={r} fields="status admissionDate admissionDiagnosis admissionType dischargeDate finalDiagnosis"/>
      {r.status==="DISCHARGED" && <>
        <DischargeReview summary={r.dischargeSummary}/>
        <a className="btn btn-secondary btn-sm" href={`/inpatient/${r.id}/discharge-summary`}>View or print discharge summary</a>
      </>}
    </SectionCard>
    <SectionCard title="Ward rounds during this admission">
      {!r.progressNotes.length && <p>No submitted ward rounds.</p>}
      {r.progressNotes.map((n:any)=><article key={n.id}><strong>{dateLabel(n.createdAt)} · {n.doctor?.firstName} {n.doctor?.lastName}</strong>
        <ClinicalFields row={n} fields="consultationPlace consultationType intervalEvents presentingComplaints historyOfPresentingComplaint problemList managementPlan"/></article>)}
    </SectionCard>
    <SectionCard title="Medication history">
      {!r.prescriptions.length && <p>No prescriptions recorded.</p>}
      {r.prescriptions.map((p:any)=><article key={p.id}>{dateLabel(p.createdAt)} · {p.status}
        {p.lines.map((l:any)=><ClinicalFields key={l.id} row={l} fields="drugName dose route frequency duration notes status"/>)}</article>)}
    </SectionCard>
    <SectionCard title="Nursing observations">
      {!r.inpatientVitals.length && <p>No observations recorded.</p>}
      {r.inpatientVitals.map((n:any)=><details key={n.id}><summary>{dateLabel(n.recordedAt)}</summary>
        <ClinicalFields row={n} fields="temperature bloodPressureSystolic bloodPressureDiastolic pulseRate respiratoryRate spo2 painScore bloodGlucose oralFluid ivFluid urineOutput notes"/></details>)}
    </SectionCard>
  </>;
}
export function MaternityHistory({patientId}:{patientId:string}){
  const [selected,choose]=useState<HistoryEntry|null>(null);
  return <div><HistoryChoices patientId={patientId} selected={selected} choose={choose}/>
    {selected && <div className="glass" style={{padding:16,marginBottom:18}}>
      <button className="btn btn-secondary btn-sm" onClick={()=>choose(null)}>Close record</button>
      <HistoryDetail patientId={patientId} item={selected}/>
    </div>}
  </div>;
}

function DischargeReview({summary}:{summary:string|null}){
  if(!summary)return null;
  try{
    const record=JSON.parse(summary);
    if(record?.clinicalSummary)return <ClinicalFields row={record} fields="principalDiagnosis clinicalSummary keyInvestigations dischargeCondition ttoMedications followUpPlan followUpDate followUpTime followUpReason"/>;
  }catch{ /* Older discharge records were saved as plain text. */ }
  return <p style={{whiteSpace:"pre-wrap"}}>{summary}</p>;
}
