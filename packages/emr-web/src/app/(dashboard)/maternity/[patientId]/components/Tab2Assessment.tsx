"use client";
import { useState } from "react";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function Tab2Assessment({ booking, patientId }: { booking: any, patientId: string }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState(booking.primaryAssessment || {});

  // Fetch today's visit for vitals
  const { data: visits = [] } = useQuery({
    queryKey: ["patient-visits", patientId],
    queryFn: () => api.get(`/visits?patientId=${patientId}`).then(r => r.data),
  });

  const activeVisit = visits[0];
  const latestVitals = activeVisit?.vitalSigns?.[0] || null;

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/primary-assessment", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anc-booking", booking.id] });
      alert("Primary Assessment saved successfully");
    }
  });

  const handleSave = () => {
    updateMutation.mutate({
      bookingId: booking.id,
      ...formData
    });
  };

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
          {["bleeding", "vaginalDischarge", "urinarySymptoms", "fever", "otherComplaints"].map(f => (
            <div key={f}>
              <label className="form-label" style={{ textTransform: "capitalize" }}>{f.replace(/([A-Z])/g, ' $1').trim()}</label>
              <input type="text" className="form-control" value={formData[f] || ""} onChange={e => setFormData({...formData, [f]: e.target.value})} />
            </div>
          ))}
        </div>
      </div>

      {/* Physical Examination */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Physical Examination</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
           <div>
             <label className="form-label">General Condition</label>
             <select className="form-control" value={formData.generalCondition || ""} onChange={e => setFormData({...formData, generalCondition: e.target.value})}>
               <option value="">Select...</option>
               <option value="Good">Good</option>
               <option value="Fair">Fair</option>
               <option value="Poor">Poor</option>
             </select>
           </div>
           {["pallor", "jaundice", "oedema"].map(f => (
             <div key={f}>
               <label className="form-label" style={{ textTransform: "capitalize" }}>{f}</label>
               <select className="form-control" value={formData[f] || ""} onChange={e => setFormData({...formData, [f]: e.target.value})}>
                 <option value="">Select...</option>
                 <option value="Present">Present</option>
                 <option value="Absent">Absent</option>
               </select>
             </div>
           ))}
           <div style={{ gridColumn: "span 3" }}>
             <label className="form-label">Breasts Examination</label>
             <input type="text" className="form-control" value={formData.breasts || ""} onChange={e => setFormData({...formData, breasts: e.target.value})} />
           </div>
        </div>
      </div>

      {/* Abdominal Examination */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Abdominal & Pelvic Exam</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
           <div>
             <label className="form-label">Fundal Height (cm)</label>
             <input type="number" className="form-control" value={formData.fundalHeightCm || ""} onChange={e => setFormData({...formData, fundalHeightCm: e.target.value})} />
           </div>
           <div>
             <label className="form-label">Number of Fetuses</label>
             <input type="number" className="form-control" value={formData.noOfFetuses || ""} onChange={e => setFormData({...formData, noOfFetuses: e.target.value})} />
           </div>
           <div>
             <label className="form-label">Lie</label>
             <select className="form-control" value={formData.lie || ""} onChange={e => setFormData({...formData, lie: e.target.value})}>
               <option value="">Select...</option>
               <option value="Longitudinal">Longitudinal</option>
               <option value="Transverse">Transverse</option>
               <option value="Oblique">Oblique</option>
             </select>
           </div>
           <div>
             <label className="form-label">Presentation</label>
             <input type="text" className="form-control" placeholder="e.g. Cephalic" value={formData.presentation || ""} onChange={e => setFormData({...formData, presentation: e.target.value})} />
           </div>
           <div>
             <label className="form-label">Descent</label>
             <select className="form-control" value={formData.descent || ""} onChange={e => setFormData({...formData, descent: e.target.value})}>
               <option value="">Select...</option>
               <option value="Not engaged">Not engaged</option>
               <option value="Engaged">Engaged</option>
             </select>
           </div>
           <div>
             <label className="form-label">Fetal Heart Sounds</label>
             <input type="text" className="form-control" placeholder="Rate/min" value={formData.fetalHeartSounds || ""} onChange={e => setFormData({...formData, fetalHeartSounds: e.target.value})} />
           </div>
        </div>
        <div style={{ marginTop: "16px" }}>
          <label className="form-label">Vaginal Examination</label>
          <textarea className="form-control" rows={2} value={formData.vaginalExamination || ""} onChange={e => setFormData({...formData, vaginalExamination: e.target.value})}></textarea>
        </div>
      </div>

      {/* Booking Investigations Hint */}
      <div className="glass" style={{ padding: "20px 24px", borderLeft: "4px solid var(--teal-500)" }}>
        <h3 style={{ fontSize: "1rem", fontWeight: 600, marginBottom: "8px" }}>Booking Investigations</h3>
        <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", marginBottom: "16px" }}>
          Routine booking investigations (FBC, Blood Group, HBsAg, VDRL, HIV, Urinalysis, Obstetric USS) should be ordered via the standard Consultation module using the patient's active visit.
        </p>
      </div>

      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Risk Assessment Comments</h3>
        <textarea className="form-control" rows={4} placeholder="Summarise overall risk and plan..." value={formData.riskAssessmentComments || ""} onChange={e => setFormData({...formData, riskAssessmentComments: e.target.value})}></textarea>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-primary" onClick={handleSave} disabled={updateMutation.isPending}>
          {updateMutation.isPending ? "Saving..." : "Save Primary Assessment"}
        </button>
      </div>
    </div>
  );
}
