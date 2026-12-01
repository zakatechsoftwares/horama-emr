"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ConsultationOrders } from "./ConsultationOrders";
import { buildAncBookingClinicalDetails } from "@/lib/labClinicalDetails";
import { SearchableSelect } from "@/components/SearchableSelect";
import { FetalHeartSoundsField } from "@/components/FetalHeartSoundsField";



export function Tab2Assessment({ primaryAssessment, setPrimaryAssessment, patientId, onSaveDraft, isReadOnly, onSave, saving }: any) {
  // Functional update: some onChange handlers below call this twice in the same tick
  // (e.g. setting a field then clearing a dependent one) — a plain
  // `setPrimaryAssessment({ ...primaryAssessment, ... })` would have both calls read
  // the same stale `primaryAssessment` closure, so the second call silently discards
  // the first's change instead of building on it.
  const handlePAChange = (key: string, val: any) => setPrimaryAssessment((prev: any) => ({ ...prev, [key]: val }));

  const [showBishopScore, setShowBishopScore] = useState(false);
  const [bishop, setBishop] = useState({ dilation: 0, effacement: 0, station: 0, consistency: 0, position: 0 });
  const totalBishopScore = bishop.dilation + bishop.effacement + bishop.station + bishop.consistency + bishop.position;

  const insertBishopScore = () => {
    const dilationLabels = ["Closed", "1-2cm", "3-4cm", ">4cm"];
    const effacementLabels = ["0-30%", "40-50%", "60-70%", ">80%"];
    const stationLabels = ["-3", "-2", "-1 / 0", "+1 / +2"];
    const consistencyLabels = ["Firm", "Medium", "Soft"];
    const positionLabels = ["Posterior", "Midposition", "Anterior"];

    const text = `[Bishop Score: ${totalBishopScore}/13] Dilation: ${dilationLabels[bishop.dilation]} | Effacement: ${effacementLabels[bishop.effacement]} | Station: ${stationLabels[bishop.station]} | Consistency: ${consistencyLabels[bishop.consistency]} | Position: ${positionLabels[bishop.position]}`;
    
    const current = primaryAssessment.vaginalExamination || "";
    handlePAChange("vaginalExamination", current ? current + "\n" + text : text);
    setShowBishopScore(false);
    setBishop({ dilation: 0, effacement: 0, station: 0, consistency: 0, position: 0 });
  };

  // 1. Fetch latest recorded vitals for patient
  const { data: latestPatientVitals } = useQuery({
    queryKey: ["patient-vitals-latest", patientId],
    queryFn: () => api.get(`/vitals/patient/${patientId}/latest`).then((r) => r.data),
    enabled: !!patientId,
  });

  // 2. Fetch visits
  const { data: visits = [] } = useQuery({
    queryKey: ["patient-visits", patientId],
    queryFn: () => api.get(`/visits?patientId=${patientId}`).then((r) => r.data),
  });

  const activeVisitWithVitals = visits.find((v: any) => v.vitalSigns);
  const latestVitals = latestPatientVitals || activeVisitWithVitals?.vitalSigns || (visits[0]?.vitalSigns);

  const [services, setServices] = useState<any[]>([]);
  useEffect(() => {
    api.get("/services").then((r) => setServices(r.data.filter((s: any) => s.category === "LABORATORY" || s.category === "RADIOLOGY")));
  }, []);

  return (
    <fieldset disabled={isReadOnly} style={{ border: "none", padding: 0, margin: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        
        {isReadOnly && (
          <div className="badge badge-teal" style={{ width: "100%", padding: "12px 16px", borderRadius: 8, fontSize: "0.9rem", display: "flex", alignItems: "center", gap: 8 }}>
            🔒 Primary Assessment Locked — the 24-hour edit window after it was first saved has expired.
          </div>
        )}
        
        {/* Baseline Vitals from Triage */}
        <div className="glass" style={{ padding: "20px 24px", background: "rgba(26,94,140,0.05)" }}>
          <h3 className="section-title" style={{ marginBottom: "16px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <span>🩺 Nurse Baseline Vitals (Triage Assessment)</span>
            {latestVitals && (
              <span className="badge badge-teal" style={{ fontSize: "0.75rem" }}>
                Recorded {new Date(latestVitals.recordedAt || latestVitals.createdAt).toLocaleDateString("en-GB")} {new Date(latestVitals.recordedAt || latestVitals.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {latestVitals.recordedBy ? ` by Nurse ${latestVitals.recordedBy.firstName} ${latestVitals.recordedBy.lastName}` : ""}
              </span>
            )}
          </h3>
          {latestVitals ? (
             <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "12px" }}>
               <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                  <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>Blood Pressure</span>
                  <span className="vital-val" style={{ fontSize: "1.1rem", fontWeight: 700, color: Number(latestVitals.bloodPressureSystolic) >= 140 ? "var(--red-400)" : "var(--teal-400)" }}>
                    {latestVitals.bloodPressureSystolic || "--"}/{latestVitals.bloodPressureDiastolic || "--"} <small style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>mmHg</small>
                  </span>
               </div>
               <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                  <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>Pulse Rate</span>
                  <span className="vital-val" style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                    {latestVitals.pulseRate || "--"} <small style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>bpm</small>
                  </span>
               </div>
               <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                  <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>Temperature</span>
                  <span className="vital-val" style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                    {latestVitals.temperature || "--"} <small style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>°C</small>
                  </span>
               </div>
               <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                  <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>Weight / Height</span>
                  <span className="vital-val" style={{ fontSize: "1rem", fontWeight: 700 }}>
                    {latestVitals.weight || "--"} kg / {latestVitals.height || "--"} cm
                  </span>
               </div>
               {latestVitals.bmi && (
                 <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                    <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>BMI</span>
                    <span className="vital-val" style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--amber-400)" }}>
                      {latestVitals.bmi} <small style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>kg/m²</small>
                    </span>
                 </div>
               )}
               {latestVitals.spo2 && (
                 <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                    <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>SpO₂</span>
                    <span className="vital-val" style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                      {latestVitals.spo2}%
                    </span>
                 </div>
               )}
               {latestVitals.respiratoryRate && (
                 <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                    <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "block" }}>Resp. Rate</span>
                    <span className="vital-val" style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                      {latestVitals.respiratoryRate} <small style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>cpm</small>
                    </span>
                 </div>
               )}
               {(latestVitals.urinalysisProtein || latestVitals.urinalysisGlucose || latestVitals.urinalysis) && (
                 <div className="vital-card" style={{ padding: 12, borderRadius: 8, background: "rgba(20,184,166,0.06)", border: "1px solid var(--teal-500)", gridColumn: "span 2" }}>
                    <span className="vital-label" style={{ fontSize: "0.75rem", color: "var(--teal-400)", display: "block", fontWeight: 700 }}>🧪 Point-of-Care Urinalysis</span>
                    <span className="vital-val" style={{ fontSize: "0.95rem", fontWeight: 600 }}>
                      {latestVitals.urinalysisProtein ? `Protein: ${latestVitals.urinalysisProtein}` : ""}
                      {latestVitals.urinalysisGlucose ? ` • Glucose: ${latestVitals.urinalysisGlucose}` : ""}
                      {latestVitals.urinalysis ? ` (${latestVitals.urinalysis})` : ""}
                    </span>
                 </div>
               )}
             </div>
          ) : (
            <p style={{ color: "var(--text-muted)" }}>No baseline vitals recorded for this patient yet. Nurse triage vitals will automatically appear here once logged.</p>
          )}
        </div>


        {/* Physical Examination */}
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title" style={{ marginBottom: "16px" }}>Physical Examination</h3>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
             <div>
               <label className="form-label">General Condition</label>
               <SearchableSelect className="form-control" value={primaryAssessment.generalCondition || ""} onChange={e => handlePAChange("generalCondition", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Good">Good</option>
                 <option value="Fair">Fair</option>
                 <option value="Poor">Poor</option>
               </SearchableSelect>
             </div>
             <div>
               <label className="form-label">Pallor</label>
               <SearchableSelect className="form-control" value={primaryAssessment.pallor || ""} onChange={e => handlePAChange("pallor", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Pale">Pale</option>
                 <option value="Not pale">Not pale</option>
               </SearchableSelect>
             </div>
             <div>
               <label className="form-label">Jaundice</label>
               <SearchableSelect className="form-control" value={primaryAssessment.jaundice || ""} onChange={e => handlePAChange("jaundice", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Jaundiced">Jaundiced</option>
                 <option value="Not jaundiced">Not jaundiced</option>
               </SearchableSelect>
             </div>
              <div>
                <label className="form-label">Pedal Edema</label>
                <SearchableSelect className="form-control" value={primaryAssessment.pedalOedema || ""} onChange={e => handlePAChange("pedalOedema", e.target.value)}>
                  <option value="">Select...</option>
                  <option value="Absent">Absent (No Edema)</option>
                  <option value="+">+ (Mild / Ankle)</option>
                  <option value="++">++ (Moderate / Tibial)</option>
                  <option value="+++">+++ (Severe / Thigh/Sacral)</option>
                  <option value="Generalized">Generalized (Anasarca)</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </SearchableSelect>
                <input type="text" className="form-control" style={{ marginTop: 8 }} placeholder="Specify severity/location details..." value={primaryAssessment.pedalOedemaDetails || ""} onChange={e => handlePAChange("pedalOedemaDetails", e.target.value)} />
              </div>
          </div>
        </div>

        {/* Abdominal Examination */}
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title" style={{ marginBottom: "16px" }}>Abdominal & Pelvic Exam</h3>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
             <div>
               <label className="form-label">Fundal Height (cm)</label>
               <SearchableSelect className="form-control" value={primaryAssessment.fundalHeightCm || ""} onChange={e => handlePAChange("fundalHeightCm", e.target.value)}>
                 <option value="">Select...</option>
                 {Array.from({length: 87}, (_, i) => i + 14).map(num => <option key={num} value={num}>{num}</option>)}
               </SearchableSelect>
             </div>
             <div>
               <label className="form-label">Number of Fetuses</label>
               <SearchableSelect className="form-control" value={primaryAssessment.noOfFetuses || ""} onChange={e => handlePAChange("noOfFetuses", e.target.value)}>
                 <option value="">Select...</option>
                 {Array.from({length: 11}, (_, i) => i).map(num => <option key={num} value={num}>{num}</option>)}
               </SearchableSelect>
             </div>
             <div>
               <label className="form-label">Lie</label>
               <SearchableSelect className="form-control" value={primaryAssessment.lie || ""} onChange={e => handlePAChange("lie", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Longitudinal">Longitudinal</option>
                 <option value="Transverse">Transverse</option>
                 <option value="Oblique">Oblique</option>
               </SearchableSelect>
             </div>
             <div>
               <label className="form-label">Presentation</label>
               <SearchableSelect className="form-control" value={primaryAssessment.presentation || ""} onChange={e => {
                  handlePAChange("presentation", e.target.value);
                  if (e.target.value !== "Others") handlePAChange("presentationOther", "");
               }}>
                 <option value="">Select...</option>
                 <option value="Cephalic">Cephalic</option>
                 <option value="Breech">Breech</option>
                 <option value="Shoulder">Shoulder</option>
                 <option value="Cord">Cord</option>
                 <option value="Others">Others</option>
               </SearchableSelect>
               {primaryAssessment.presentation === "Others" && (
                  <input type="text" className="form-control" style={{ marginTop: 8 }} placeholder="Specify other presentation..." value={primaryAssessment.presentationOther || ""} onChange={e => handlePAChange("presentationOther", e.target.value)} />
               )}
             </div>
             <div>
               <label className="form-label">Descent</label>
               <SearchableSelect className="form-control" value={primaryAssessment.descent || ""} onChange={e => handlePAChange("descent", e.target.value)}>
                 <option value="">Select...</option>
                 {Array.from({length: 6}, (_, i) => i).map(num => <option key={num} value={num}>{num}/5</option>)}
               </SearchableSelect>
             </div>
             <FetalHeartSoundsField value={primaryAssessment.fetalHeartSounds} onChange={v => handlePAChange("fetalHeartSounds", v)} />
          </div>
          <div style={{ marginTop: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <label className="form-label" style={{ margin: 0 }}>Vaginal Examination</label>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowBishopScore(!showBishopScore)} style={{ fontSize: "0.8rem", padding: "4px 8px" }}>
                🔢 Calculate Bishop Score
              </button>
            </div>
            
            {showBishopScore && (
              <div style={{ background: "rgba(0,0,0,0.03)", padding: 16, borderRadius: "var(--radius-md)", marginBottom: 12, border: "1px solid var(--border-color)" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Dilation</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.dilation} onChange={e => setBishop({...bishop, dilation: parseInt(e.target.value)})}>
                      <option value={0}>Closed (0)</option>
                      <option value={1}>1-2cm (1)</option>
                      <option value={2}>3-4cm (2)</option>
                      <option value={3}>&gt;4cm (3)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Effacement</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.effacement} onChange={e => setBishop({...bishop, effacement: parseInt(e.target.value)})}>
                      <option value={0}>0-30% (0)</option>
                      <option value={1}>40-50% (1)</option>
                      <option value={2}>60-70% (2)</option>
                      <option value={3}>&gt;80% (3)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Station</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.station} onChange={e => setBishop({...bishop, station: parseInt(e.target.value)})}>
                      <option value={0}>-3 (0)</option>
                      <option value={1}>-2 (1)</option>
                      <option value={2}>-1 / 0 (2)</option>
                      <option value={3}>+1 / +2 (3)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Consistency</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.consistency} onChange={e => setBishop({...bishop, consistency: parseInt(e.target.value)})}>
                      <option value={0}>Firm (0)</option>
                      <option value={1}>Medium (1)</option>
                      <option value={2}>Soft (2)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Position</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.position} onChange={e => setBishop({...bishop, position: parseInt(e.target.value)})}>
                      <option value={0}>Posterior (0)</option>
                      <option value={1}>Midposition (1)</option>
                      <option value={2}>Anterior (2)</option>
                    </SearchableSelect>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontWeight: 600 }}>Total Score: <span style={{ color: "var(--primary-color)", fontSize: "1.1rem" }}>{totalBishopScore}/13</span></div>
                  <button className="btn btn-primary btn-sm" onClick={insertBishopScore}>Insert Score into Notes</button>
                </div>
              </div>
            )}

            <textarea className="form-control" rows={4} value={primaryAssessment.vaginalExamination || ""} onChange={e => handlePAChange("vaginalExamination", e.target.value)} placeholder="Type findings or use the Bishop Score calculator above..."></textarea>
          </div>
        </div>

        {/* Risk Assessment */}
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title" style={{ marginBottom: "16px" }}>Risk Assessment</h3>
          <div style={{ marginBottom: 16 }}>
            <SearchableSelect className="form-control" value={primaryAssessment.riskAssessmentStatus || ""} onChange={e => {
              handlePAChange("riskAssessmentStatus", e.target.value);
              if (e.target.value !== "High risk") handlePAChange("riskAssessmentComments", "");
            }}>
              <option value="">Select Risk Level...</option>
              <option value="Low risk">Low Risk</option>
              <option value="High risk">High Risk</option>
            </SearchableSelect>
          </div>
          
          {primaryAssessment.riskAssessmentStatus === "High risk" && (
            <div>
              <label className="form-label">Risk Assessment Comments</label>
              <textarea className="form-control" rows={3} placeholder="Summarise overall high risk factors..." value={primaryAssessment.riskAssessmentComments || ""} onChange={e => handlePAChange("riskAssessmentComments", e.target.value)}></textarea>
            </div>
          )}
        </div>

        {/* Management Plan */}
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title" style={{ marginBottom: "16px" }}>Management Plan</h3>
          <textarea className="form-control" rows={4} placeholder="Doctor's management plan for this booking..." value={primaryAssessment.managementPlan || ""} onChange={e => handlePAChange("managementPlan", e.target.value)}></textarea>
        </div>

        {/* Booking Investigations and Prescriptions UI */}
        <div style={{ marginTop: 24 }}>
          <h3 className="section-title" style={{ marginBottom: "16px", paddingLeft: 8 }}>Booking Investigations & Prescriptions</h3>
          <ConsultationOrders 
            rxLines={primaryAssessment.rxLines || []} 
            setRxLines={(lines: any) => handlePAChange("rxLines", typeof lines === "function" ? lines(primaryAssessment.rxLines || []) : lines)}
            autoClinicalDetails={buildAncBookingClinicalDetails(primaryAssessment)}
            invOrders={primaryAssessment.invOrders || []} 
            setInvOrders={(lines: any) => handlePAChange("invOrders", typeof lines === "function" ? lines(primaryAssessment.invOrders || []) : lines)}
            selectedProcedures={primaryAssessment.selectedProcedures || []} 
            setSelectedProcedures={(lines: any) => handlePAChange("selectedProcedures", typeof lines === "function" ? lines(primaryAssessment.selectedProcedures || []) : lines)}
            admissionWardId={primaryAssessment.admissionWardId || ""} 
            setAdmissionWardId={(val: string) => handlePAChange("admissionWardId", val)}
          />
        </div>

        {/* Schedule Follow-up Appointment */}
        <div className="glass" style={{ padding: 20, background: "rgba(20, 184, 166, 0.05)", border: "1px solid rgba(20, 184, 166, 0.2)" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontWeight: 600, color: "var(--teal-400)" }}>
            <input
              type="checkbox"
              checked={!!primaryAssessment.scheduleFollowUp}
              onChange={(e) => handlePAChange("scheduleFollowUp", e.target.checked)}
              style={{ width: 18, height: 18, accentColor: "var(--teal-500)" }}
            />
            Schedule Follow-up Appointment (Calendar)
          </label>

          {primaryAssessment.scheduleFollowUp && (
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16 }}>
              <div>
                <label className="form-label">Date</label>
                <input type="date" className="form-control" value={primaryAssessment.followUpDate || ""} onChange={(e) => handlePAChange("followUpDate", e.target.value)} />
              </div>
              <div>
                <label className="form-label">Time</label>
                <input type="time" className="form-control" value={primaryAssessment.followUpTime || ""} onChange={(e) => handlePAChange("followUpTime", e.target.value)} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="form-label">Reason</label>
                <input type="text" className="form-control" placeholder="e.g. Next ANC follow-up visit" value={primaryAssessment.followUpReason || ""} onChange={(e) => handlePAChange("followUpReason", e.target.value)} />
              </div>
            </div>
          )}
        </div>

        {/* Action Button */}
        {!isReadOnly && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
            <button className="btn btn-primary btn-lg" onClick={onSave} disabled={saving}>
              {saving ? "Saving..." : "Save Primary Assessment"}
            </button>
          </div>
        )}

      </div>
    </fieldset>
  );
}
