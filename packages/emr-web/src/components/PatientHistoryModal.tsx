"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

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
  const systems = Object.keys(obj);
  if (systems.length === 0) return null;
  
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {systems.map(sys => {
        const symptoms = obj[sys];
        if (!symptoms || symptoms.length === 0) return null;
        return (
          <div key={sys}>
            <strong style={{ color: "var(--text-secondary)" }}>{sys}:</strong> {Array.isArray(symptoms) ? symptoms.join(", ") : String(symptoms)}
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

export function PatientHistoryModal({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const { data: encounters = [], isLoading } = useQuery({
    queryKey: ["patient-history", patientId],
    queryFn: () => api.get(`/encounters/patient/${patientId}`).then(r => r.data),
  });

  const [selectedEncounter, setSelectedEncounter] = useState<any>(null);

  return (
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
                No submitted records found.
              </div>
            )}
            {encounters.map((enc: any) => (
              <div
                key={enc.id}
                onClick={() => setSelectedEncounter(enc)}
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
                <div style={{ fontSize: "0.8rem", marginBottom: 4 }}>{enc.consultationType || enc.type}</div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 4 }}>Dr. {(enc.doctor ? enc.doctor.firstName + ' ' + enc.doctor.lastName : '')}</div>
                {statusBadge(enc.status)}
              </div>
            ))}
          </div>

          {/* Main Content - Encounter Details */}
          <div style={{ flex: 1, overflowY: "auto", padding: 24 }}>
            {!selectedEncounter ? (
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
                    <div style={{ fontWeight: 600 }}>{selectedEncounter.consultationType}</div>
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
                  <SectionCard title={`Investigations (${selectedEncounter.investigations.length})`}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {selectedEncounter.investigations.map((inv: any) => (
                        <div key={inv.id} style={{ padding: "12px 14px", background: "rgba(0,0,0,0.15)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: inv.result ? 8 : 0 }}>
                            <div>
                              <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{inv.service?.name}</span>
                              <span style={{ marginLeft: 8, fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.urgency}</span>
                            </div>
                            {statusBadge(inv.status)}
                          </div>
                          {inv.result && (
                            <div style={{ marginTop: 8 }}>
                              <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>Result:</div>
                              <div style={{ whiteSpace: "pre-wrap", fontSize: "0.875rem", background: "rgba(26,94,140,0.06)", padding: "8px 12px", borderRadius: 6, borderLeft: "3px solid var(--teal-500)", marginBottom: inv.resultData ? 8 : 0 }}>
                                {inv.result}
                              </div>
                              {inv.resultData && (
                                <div style={{ fontSize: "0.85rem", padding: "10px 12px", background: "rgba(0,0,0,0.2)", borderRadius: 6, border: "1px solid rgba(255,255,255,0.05)", marginTop: 8 }}>
                                  {typeof inv.resultData === "string" ? (
                                    <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit" }}>{inv.resultData}</pre>
                                  ) : inv.resultData.parameters ? (
                                    <div className="overflow-x-auto"><table style={{ width: "100%", borderCollapse: "collapse" }}>
                                      <thead>
                                        <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                          <th style={{ textAlign: "left", padding: "2px 0", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Parameter</th>
                                          <th style={{ textAlign: "right", padding: "2px 0", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Value</th>
                                          <th style={{ textAlign: "center", padding: "2px 0", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", width: 60 }}>Unit</th>
                                          <th style={{ textAlign: "right", padding: "2px 0", fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", width: 80 }}>Ref. Range</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {inv.resultData.parameters.map((p: any, idx: number) => (
                                          <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                            <td style={{ padding: "4px 0", fontWeight: 600 }}>{p.name}</td>
                                            <td style={{ padding: "4px 0", fontWeight: 700, color: "var(--teal-400)", textAlign: "right" }}>{p.value}</td>
                                            <td style={{ padding: "4px 0", color: "var(--text-muted)", textAlign: "center", fontSize: "0.75rem" }}>{p.unit || "—"}</td>
                                            <td style={{ padding: "4px 0", color: "var(--text-muted)", textAlign: "right", fontSize: "0.75rem" }}>{p.refRange || "—"}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table></div>
                                  ) : inv.resultData.template ? (
                                    <div className="overflow-x-auto"><table style={{ width: "100%", borderCollapse: "collapse" }}>
                                      <tbody>
                                        {Object.entries(inv.resultData.data || {}).map(([key, val]) => (
                                          <tr key={key} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                            <td style={{ padding: "3px 0", color: "var(--text-muted)", fontSize: "0.8rem" }}>
                                              {key.toUpperCase().replace(/_/g, " ")}
                                            </td>
                                            <td style={{ padding: "3px 0", fontWeight: 600, textAlign: "right", fontSize: "0.8rem" }}>
                                              {val as string}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table></div>
                                  ) : (
                                    <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit" }}>{JSON.stringify(inv.resultData, null, 2)}</pre>
                                  )}
                                </div>
                              )}
                              {inv.resultedAt && (
                                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 6 }}>
                                  Resulted: {new Date(inv.resultedAt).toLocaleString()}
                                </div>
                              )}
                            </div>
                          )}
                          {!inv.result && inv.status === "PENDING" && (
                            <div style={{ marginTop: 4, fontSize: "0.8rem", color: "var(--text-muted)", fontStyle: "italic" }}>Awaiting result</div>
                          )}
                        </div>
                      ))}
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
  );
}
