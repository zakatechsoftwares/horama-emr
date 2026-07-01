"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function Tab4Pelvic({ booking, patientId }: { booking: any, patientId: string }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState(booking.pelvicAssessment || {});

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/pelvic-assessment", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anc-booking", booking.id] });
      alert("Pelvic Assessment & Postnatal saved successfully");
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
      
      {/* SECTION: Pelvic Assessment */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Pelvic Assessment</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Promontory</label>
            <select className="form-control" value={formData.promontory || ""} onChange={e => setFormData({...formData, promontory: e.target.value})}>
               <option value="">Select...</option>
               <option value="Not reached">Not reached</option>
               <option value="Reached">Reached</option>
            </select>
          </div>
          <div>
            <label className="form-label">Sacrum</label>
            <select className="form-control" value={formData.sacrum || ""} onChange={e => setFormData({...formData, sacrum: e.target.value})}>
               <option value="">Select...</option>
               <option value="Concave">Concave</option>
               <option value="Straight">Straight</option>
               <option value="Convergent">Convergent</option>
            </select>
          </div>
          <div>
            <label className="form-label">Side Walls</label>
            <select className="form-control" value={formData.sideWalls || ""} onChange={e => setFormData({...formData, sideWalls: e.target.value})}>
               <option value="">Select...</option>
               <option value="Not convergent">Not convergent</option>
               <option value="Convergent">Convergent</option>
            </select>
          </div>
          <div>
            <label className="form-label">Ischial Spines</label>
            <select className="form-control" value={formData.ischialSpines || ""} onChange={e => setFormData({...formData, ischialSpines: e.target.value})}>
               <option value="">Select...</option>
               <option value="Not prominent">Not prominent</option>
               <option value="Prominent">Prominent</option>
            </select>
          </div>
          <div>
            <label className="form-label">Sub-pubic Angle</label>
            <select className="form-control" value={formData.subPubicAngle || ""} onChange={e => setFormData({...formData, subPubicAngle: e.target.value})}>
               <option value="">Select...</option>
               <option value="Wide">Wide</option>
               <option value="Narrow">Narrow</option>
            </select>
          </div>
          <div>
            <label className="form-label">Overall Assessment</label>
            <select className="form-control" value={formData.overallAssessment || ""} onChange={e => setFormData({...formData, overallAssessment: e.target.value})}>
               <option value="">Select...</option>
               <option value="Clinically adequate">Clinically adequate</option>
               <option value="Borderline">Borderline</option>
               <option value="Contracted">Contracted</option>
            </select>
          </div>
        </div>

        {formData.overallAssessment === "Contracted" && (
          <div style={{ padding: "12px", background: "rgba(239,68,68,0.1)", color: "var(--red-400)", borderLeft: "4px solid var(--red-500)", marginTop: "16px", borderRadius: 4 }}>
            <strong>Alert:</strong> Contracted pelvis detected.
          </div>
        )}

        <div style={{ marginTop: "16px" }}>
          <label className="form-label">Special instructions regarding labour puerperium</label>
          <textarea className="form-control" rows={3} value={formData.instruction || ""} onChange={e => setFormData({...formData, instruction: e.target.value})}></textarea>
        </div>
      </div>

      {/* SECTION: Postnatal Follow-up */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Postnatal Follow-up</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Postnatal Date</label>
            <input type="date" className="form-control" value={formData.postnatalDate ? new Date(formData.postnatalDate).toISOString().split("T")[0] : ""} onChange={e => setFormData({...formData, postnatalDate: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Blood Pressure (mmHg)</label>
            <input type="text" className="form-control" value={formData.postnatalBp || ""} onChange={e => setFormData({...formData, postnatalBp: e.target.value})} />
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Complaints</label>
            <input type="text" className="form-control" value={formData.postnatalComplaints || ""} onChange={e => setFormData({...formData, postnatalComplaints: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Abdomen</label>
            <input type="text" className="form-control" value={formData.postnatalAbdomen || ""} onChange={e => setFormData({...formData, postnatalAbdomen: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Vaginal Exam</label>
            <input type="text" className="form-control" value={formData.postnatalVaginalExam || ""} onChange={e => setFormData({...formData, postnatalVaginalExam: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Family Planning Choice</label>
            <input type="text" className="form-control" value={formData.postnatalFamilyPlanning || ""} onChange={e => setFormData({...formData, postnatalFamilyPlanning: e.target.value})} />
          </div>
        </div>
      </div>

      {/* SECTION: Baby Assessment */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Baby Assessment</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Sex</label>
            <select className="form-control" value={formData.babySex || ""} onChange={e => setFormData({...formData, babySex: e.target.value})}>
               <option value="">Select...</option>
               <option value="Male">Male</option>
               <option value="Female">Female</option>
            </select>
          </div>
          <div>
            <label className="form-label">Birth Weight (kg)</label>
            <input type="number" step="0.1" className="form-control" value={formData.babyWeight || ""} onChange={e => setFormData({...formData, babyWeight: e.target.value})} />
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">General Assessment</label>
            <input type="text" className="form-control" value={formData.babyGeneralAssessment || ""} onChange={e => setFormData({...formData, babyGeneralAssessment: e.target.value})} />
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-primary" onClick={handleSave} disabled={updateMutation.isPending}>
          {updateMutation.isPending ? "Saving..." : "Save Pelvic & Postnatal"}
        </button>
      </div>
    </div>
  );
}
