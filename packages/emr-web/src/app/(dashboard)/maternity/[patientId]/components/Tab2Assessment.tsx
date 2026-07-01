"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ConsultationOrders } from "./ConsultationOrders";

const SYMPTOMS = [
  { key: "bleeding", label: "Bleeding" },
  { key: "vaginalDischarge", label: "Vaginal Discharge" },
  { key: "urinarySymptoms", label: "Urinary Symptoms" },
  { key: "fever", label: "Fever" },
  { key: "drainageOfLiquor", label: "Drainage of Liquor" },
  { key: "reducedFetalMovement", label: "Reduced Fetal Movement" }
];

export function Tab2Assessment({ primaryAssessment, setPrimaryAssessment, patientId, onSaveDraft }: any) {
  const handlePAChange = (key: string, val: any) => setPrimaryAssessment({ ...primaryAssessment, [key]: val });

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
    api.get("/services").then(r => setServices(r.data.filter((s:any) => s.category === "INVESTIGATION" || s.category === "RADIOLOGY")));
  }, []);

  return (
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

      {/* History of Index Pregnancy */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>History of Index Pregnancy</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          {SYMPTOMS.map(s => {
             const isChecked = primaryAssessment[`has_${s.key}`];
             return (
              <div key={s.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <label className="checkbox-pill" style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: isChecked ? "rgba(26,94,140,0.15)" : "transparent", border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, borderRadius: 8 }}>
                  <input 
                    type="checkbox" 
                    checked={!!isChecked} 
                    onChange={e => {
                      handlePAChange(`has_${s.key}`, e.target.checked);
                      if (!e.target.checked) handlePAChange(s.key, "");
                    }} 
                  />
                  {s.label}
                </label>
                {isChecked && (
                  <input 
                    type="text" 
                    className="form-control" 
                    placeholder={`Details about ${s.label.toLowerCase()}...`}
                    value={primaryAssessment[s.key] || ""}
                    onChange={e => handlePAChange(s.key, e.target.value)}
                  />
                )}
              </div>
             )
          })}
        </div>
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
             <select className="form-control" value={primaryAssessment.pedalOedema || ""} onChange={e => {
                handlePAChange("pedalOedema", e.target.value);
                if (e.target.value !== "Yes") handlePAChange("pedalOedemaDetails", "");
             }}>
               <option value="">Select...</option>
               <option value="Yes">Yes</option>
               <option value="No">No</option>
             </select>
             {primaryAssessment.pedalOedema === "Yes" && (
                <input type="text" className="form-control" style={{ marginTop: 8 }} placeholder="Specify severity/details..." value={primaryAssessment.pedalOedemaDetails || ""} onChange={e => handlePAChange("pedalOedemaDetails", e.target.value)} />
             )}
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
          <label className="form-label">Vaginal Examination</label>
          <textarea className="form-control" rows={2} value={primaryAssessment.vaginalExamination || ""} onChange={e => handlePAChange("vaginalExamination", e.target.value)}></textarea>
        </div>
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

    </div>
  );
}
