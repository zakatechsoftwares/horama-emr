"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function Tab1Booking({ booking, patientId }: { booking: any, patientId: string }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    husbandName: booking.husbandName || "",
    husbandOccupation: booking.husbandOccupation || "",
    husbandAddress: booking.husbandAddress || "",
    husbandPhone: booking.husbandPhone || "",
    gravida: booking.gravida || 1,
    para: booking.para || 0,
    miscarriages: booking.miscarriages || 0,
    livingChildren: booking.livingChildren || 0,
    lmp: booking.lmp ? new Date(booking.lmp).toISOString().split("T")[0] : "",
  });

  const [medHistory, setMedHistory] = useState(booking.medicalHistory || {});

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/medical-history", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anc-booking", booking.id] });
      alert("Booking & Medical History saved successfully");
    }
  });

  const handleSave = () => {
    updateMutation.mutate({
      bookingId: booking.id,
      ...medHistory
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* SECTION 1: Husband Details */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Husband / Partner Details</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Name</label>
            <input type="text" className="form-control" value={formData.husbandName} onChange={e => setFormData({...formData, husbandName: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Phone</label>
            <input type="text" className="form-control" value={formData.husbandPhone} onChange={e => setFormData({...formData, husbandPhone: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Occupation</label>
            <input type="text" className="form-control" value={formData.husbandOccupation} onChange={e => setFormData({...formData, husbandOccupation: e.target.value})} />
          </div>
          <div>
            <label className="form-label">Address</label>
            <input type="text" className="form-control" value={formData.husbandAddress} onChange={e => setFormData({...formData, husbandAddress: e.target.value})} />
          </div>
        </div>
      </div>

      {/* SECTION 2: Medical History */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Past Medical History</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
          {["hypertension", "chestDisease", "kidneyDisease", "bloodTransfusion", "diabetesMellitus"].map((field) => (
            <label key={field} style={{ display: "flex", alignItems: "center", gap: "8px", textTransform: "capitalize" }}>
              <input 
                type="checkbox" 
                checked={medHistory[field] || false} 
                onChange={e => setMedHistory({...medHistory, [field]: e.target.checked})}
              />
              {field.replace(/([A-Z])/g, ' $1').trim()}
            </label>
          ))}
        </div>
        <div style={{ marginTop: "16px" }}>
          <label className="form-label">Other Past History / Operations</label>
          <textarea className="form-control" rows={3} value={medHistory.otherPastHistory || ""} onChange={e => setMedHistory({...medHistory, otherPastHistory: e.target.value})}></textarea>
        </div>
      </div>

      {/* SECTION 3: Family History */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Family History</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          {["fhMultiplePregnancy", "fhDiabetes", "fhHypertension", "fhHeartDisease", "fhSickleCell"].map((field) => (
            <div key={field} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", textTransform: "capitalize" }}>
                <input 
                  type="checkbox" 
                  checked={medHistory[field] || false} 
                  onChange={e => setMedHistory({...medHistory, [field]: e.target.checked})}
                />
                {field.replace('fh', '').replace(/([A-Z])/g, ' $1').trim()}
              </label>
              {medHistory[field] && (
                <input 
                  type="text" 
                  className="form-control form-control-sm" 
                  placeholder="Relationship..." 
                  value={medHistory[`${field}Relation`] || ""} 
                  onChange={e => setMedHistory({...medHistory, [`${field}Relation`]: e.target.value})}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-primary" onClick={handleSave} disabled={updateMutation.isPending}>
          {updateMutation.isPending ? "Saving..." : "Save Booking & History"}
        </button>
      </div>
    </div>
  );
}
