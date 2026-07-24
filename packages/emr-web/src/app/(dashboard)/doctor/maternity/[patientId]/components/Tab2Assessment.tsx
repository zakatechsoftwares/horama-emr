"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ConsultationOrders } from "./ConsultationOrders";



export function Tab2Assessment({ primaryAssessment, setPrimaryAssessment, patientId, onSaveDraft, isReadOnly, onSave, saving }: any) {
  const handlePAChange = (key: string, val: any) => setPrimaryAssessment({ ...primaryAssessment, [key]: val });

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

  // Fetch today's visit for vitals
  const { data: visits = [] } = useQuery({
    queryKey: ["patient-visits", patientId],
    queryFn: () => api.get(`/visits?patientId=${patientId}`).then(r => r.data),
  });

  const activeVisit = visits[0];
  const latestVitals = activeVisit?.vitalSigns?.[0] || null;

  // For Investigations and Prescriptions, we'll maintain local component state and map it to primaryAssessment.investigations etc. if needed, or just let them exist purely in the UI for now since standard EMR handles actual prescriptions separately. But wait, if they need to behave like clinical notes, they must save to the DB via `api.post('/investigations')`. We can just handle the UI here and fire them on submit.
  // Actually, to make it simple and strictly match the feedback, I will build the UI.

  const [services, setServices] = useState<any[]>([]);
  useEffect(() => {
    api.get("/services").then(r => setServices(r.data.filter((s:any) => s.category === "LABORATORY" || s.category === "RADIOLOGY")));
  }, []);

  return (
    <fieldset disabled={isReadOnly} style={{ border: "none", padding: 0, margin: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        
        {/* Vitals from Triage */}
        <div className="glass" style={{ padding: "20px 24px", background: "rgba(26,94,140,0.05)" }}>
          <h3 className="section-title" style={{ marginBottom: "16px", display: "flex", justifyContent: "space-between" }}>
            <span>Baseline Vitals (from today's Triage)</span>
            {latestVitals && <span className="status-badge status-active">Pulled from Visit {new Date(latestVitals.createdAt).toLocaleTimeString()}</span>}
          </h3>
          {latestVitals ? (
             <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "16px" }}>
               <div className="vital-card">
                  <span className="vital-label">BP (mmHg)</span>
                  <span className="vital-val">{latestVitals.bloodPressureSystolic || "--"}/{latestVitals.bloodPressureDiastolic || "--"}</span>
               </div>
               <div className="vital-card">
                  <span className="vital-label">Weight / Height</span>
                  <span className="vital-val">{latestVitals.weight || "--"} kg / {latestVitals.height || "--"} cm</span>
               </div>
               <div className="vital-card">
                  <span className="vital-label">Pulse</span>
                  <span className="vital-val">{latestVitals.pulseRate || "--"} bpm</span>
               </div>
               <div className="vital-card">
                  <span className="vital-label">Temp</span>
                  <span className="vital-val">{latestVitals.temperature || "--"} °C</span>
               </div>
             </div>
          ) : (
            <p style={{ color: "var(--text-muted)" }}>No vitals recorded for this patient today. Please check triage.</p>
          )}
        </div>


        {/* Physical Examination */}
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title" style={{ marginBottom: "16px" }}>Physical Examination</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
             <div>
               <label className="form-label">General Condition</label>
               <select className="form-control" value={primaryAssessment.generalCondition || ""} onChange={e => handlePAChange("generalCondition", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Good">Good</option>
                 <option value="Fair">Fair</option>
                 <option value="Poor">Poor</option>
               </select>
             </div>
             <div>
               <label className="form-label">Pallor</label>
               <select className="form-control" value={primaryAssessment.pallor || ""} onChange={e => handlePAChange("pallor", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Pale">Pale</option>
                 <option value="Not pale">Not pale</option>
               </select>
             </div>
             <div>
               <label className="form-label">Jaundice</label>
               <select className="form-control" value={primaryAssessment.jaundice || ""} onChange={e => handlePAChange("jaundice", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Jaundiced">Jaundiced</option>
                 <option value="Not jaundiced">Not jaundiced</option>
               </select>
             </div>
              <div>
                <label className="form-label">Pedal Edema</label>
                <select className="form-control" value={primaryAssessment.pedalOedema || ""} onChange={e => handlePAChange("pedalOedema", e.target.value)}>
                  <option value="">Select...</option>
                  <option value="Absent">Absent (No Edema)</option>
                  <option value="+">+ (Mild / Ankle)</option>
                  <option value="++">++ (Moderate / Tibial)</option>
                  <option value="+++">+++ (Severe / Thigh/Sacral)</option>
                  <option value="Generalized">Generalized (Anasarca)</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </select>
                <input type="text" className="form-control" style={{ marginTop: 8 }} placeholder="Specify severity/location details..." value={primaryAssessment.pedalOedemaDetails || ""} onChange={e => handlePAChange("pedalOedemaDetails", e.target.value)} />
              </div>
          </div>
        </div>

        {/* Abdominal Examination */}
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title" style={{ marginBottom: "16px" }}>Abdominal & Pelvic Exam</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
             <div>
               <label className="form-label">Fundal Height (cm)</label>
               <select className="form-control" value={primaryAssessment.fundalHeightCm || ""} onChange={e => handlePAChange("fundalHeightCm", e.target.value)}>
                 <option value="">Select...</option>
                 {Array.from({length: 87}, (_, i) => i + 14).map(num => <option key={num} value={num}>{num}</option>)}
               </select>
             </div>
             <div>
               <label className="form-label">Number of Fetuses</label>
               <select className="form-control" value={primaryAssessment.noOfFetuses || ""} onChange={e => handlePAChange("noOfFetuses", e.target.value)}>
                 <option value="">Select...</option>
                 {Array.from({length: 11}, (_, i) => i).map(num => <option key={num} value={num}>{num}</option>)}
               </select>
             </div>
             <div>
               <label className="form-label">Lie</label>
               <select className="form-control" value={primaryAssessment.lie || ""} onChange={e => handlePAChange("lie", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Longitudinal">Longitudinal</option>
                 <option value="Transverse">Transverse</option>
                 <option value="Oblique">Oblique</option>
               </select>
             </div>
             <div>
               <label className="form-label">Presentation</label>
               <select className="form-control" value={primaryAssessment.presentation || ""} onChange={e => {
                  handlePAChange("presentation", e.target.value);
                  if (e.target.value !== "Others") handlePAChange("presentationOther", "");
               }}>
                 <option value="">Select...</option>
                 <option value="Cephalic">Cephalic</option>
                 <option value="Breech">Breech</option>
                 <option value="Shoulder">Shoulder</option>
                 <option value="Cord">Cord</option>
                 <option value="Others">Others</option>
               </select>
               {primaryAssessment.presentation === "Others" && (
                  <input type="text" className="form-control" style={{ marginTop: 8 }} placeholder="Specify other presentation..." value={primaryAssessment.presentationOther || ""} onChange={e => handlePAChange("presentationOther", e.target.value)} />
               )}
             </div>
             <div>
               <label className="form-label">Descent</label>
               <select className="form-control" value={primaryAssessment.descent || ""} onChange={e => handlePAChange("descent", e.target.value)}>
                 <option value="">Select...</option>
                 {Array.from({length: 6}, (_, i) => i).map(num => <option key={num} value={num}>{num}/5</option>)}
               </select>
             </div>
             <div>
               <label className="form-label">Fetal Heart Sounds</label>
               <select className="form-control" value={primaryAssessment.fetalHeartSounds || ""} onChange={e => handlePAChange("fetalHeartSounds", e.target.value)}>
                 <option value="">Select...</option>
                 <option value="Not heard">Not heard</option>
                 <option value="Heard and regular">Heard and regular</option>
                 <option value="Heard and irregular">Heard and irregular</option>
               </select>
             </div>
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
                    <select className="form-control form-control-sm" value={bishop.dilation} onChange={e => setBishop({...bishop, dilation: parseInt(e.target.value)})}>
                      <option value={0}>Closed (0)</option>
                      <option value={1}>1-2cm (1)</option>
                      <option value={2}>3-4cm (2)</option>
                      <option value={3}>&gt;4cm (3)</option>
                    </select>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Effacement</label>
                    <select className="form-control form-control-sm" value={bishop.effacement} onChange={e => setBishop({...bishop, effacement: parseInt(e.target.value)})}>
                      <option value={0}>0-30% (0)</option>
                      <option value={1}>40-50% (1)</option>
                      <option value={2}>60-70% (2)</option>
                      <option value={3}>&gt;80% (3)</option>
                    </select>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Station</label>
                    <select className="form-control form-control-sm" value={bishop.station} onChange={e => setBishop({...bishop, station: parseInt(e.target.value)})}>
                      <option value={0}>-3 (0)</option>
                      <option value={1}>-2 (1)</option>
                      <option value={2}>-1 / 0 (2)</option>
                      <option value={3}>+1 / +2 (3)</option>
                    </select>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Consistency</label>
                    <select className="form-control form-control-sm" value={bishop.consistency} onChange={e => setBishop({...bishop, consistency: parseInt(e.target.value)})}>
                      <option value={0}>Firm (0)</option>
                      <option value={1}>Medium (1)</option>
                      <option value={2}>Soft (2)</option>
                    </select>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Position</label>
                    <select className="form-control form-control-sm" value={bishop.position} onChange={e => setBishop({...bishop, position: parseInt(e.target.value)})}>
                      <option value={0}>Posterior (0)</option>
                      <option value={1}>Midposition (1)</option>
                      <option value={2}>Anterior (2)</option>
                    </select>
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
            <select className="form-control" value={primaryAssessment.riskAssessmentStatus || ""} onChange={e => {
              handlePAChange("riskAssessmentStatus", e.target.value);
              if (e.target.value !== "High risk") handlePAChange("riskAssessmentComments", "");
            }}>
              <option value="">Select Risk Level...</option>
              <option value="Low risk">Low Risk</option>
              <option value="High risk">High Risk</option>
            </select>
          </div>
          
          {primaryAssessment.riskAssessmentStatus === "High risk" && (
            <div>
              <label className="form-label">Risk Assessment Comments</label>
              <textarea className="form-control" rows={3} placeholder="Summarise overall high risk factors..." value={primaryAssessment.riskAssessmentComments || ""} onChange={e => handlePAChange("riskAssessmentComments", e.target.value)}></textarea>
            </div>
          )}
        </div>

        {/* Booking Investigations and Prescriptions UI */}
        <div style={{ marginTop: 24 }}>
          <h3 className="section-title" style={{ marginBottom: "16px", paddingLeft: 8 }}>Booking Investigations & Prescriptions</h3>
          <ConsultationOrders 
            rxLines={primaryAssessment.rxLines || []} 
            setRxLines={(lines: any) => handlePAChange("rxLines", typeof lines === "function" ? lines(primaryAssessment.rxLines || []) : lines)}
            invOrders={primaryAssessment.invOrders || []} 
            setInvOrders={(lines: any) => handlePAChange("invOrders", typeof lines === "function" ? lines(primaryAssessment.invOrders || []) : lines)}
            selectedProcedures={primaryAssessment.selectedProcedures || []} 
            setSelectedProcedures={(lines: any) => handlePAChange("selectedProcedures", typeof lines === "function" ? lines(primaryAssessment.selectedProcedures || []) : lines)}
            admissionWardId={primaryAssessment.admissionWardId || ""} 
            setAdmissionWardId={(val: string) => handlePAChange("admissionWardId", val)}
          />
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
