"use client";

const PMH_FIELDS = [
  { key: "hypertension", label: "Hypertension", detailKey: "hypertensionDetails" },
  { key: "chestDisease", label: "Chest Disease", detailKey: "chestDiseaseDetails" },
  { key: "kidneyDisease", label: "Kidney Disease", detailKey: "kidneyDiseaseDetails" },
  { key: "bloodTransfusion", label: "Blood Transfusion", detailKey: "bloodTransfusionDetails" },
  { key: "diabetesMellitus", label: "Diabetes Mellitus", detailKey: "diabetesMellitusDetails" },
];

const FH_FIELDS = [
  { key: "fhMultiplePregnancy", label: "Multiple Pregnancy", detailKey: "fhMultiplePregnancyDetails" },
  { key: "fhTuberculosis", label: "Tuberculosis", detailKey: "fhTuberculosisDetails" },
  { key: "fhSickleCell", label: "Sickle Cell", detailKey: "fhSickleCellDetails" },
  { key: "fhDiabetes", label: "Diabetes", detailKey: "fhDiabetesDetails" },
  { key: "fhCardiacDisease", label: "Cardiac Disease", detailKey: "fhCardiacDiseaseDetails" },
];

export function Tab1Booking({ 
  booking, setBooking,
  medicalHistory, setMedicalHistory,
  previousPregnancies, setPreviousPregnancies,
  patientId, onSaveDraft 
}: any) {

  // Update Medical History helper
  const handleMhChange = (key: string, val: any) => setMedicalHistory({ ...medicalHistory, [key]: val });
  
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* 1. Past Medical History */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Past Medical History</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          {PMH_FIELDS.map(f => (
            <div key={f.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="checkbox-pill" style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: medicalHistory[f.key] ? "rgba(26,94,140,0.15)" : "transparent", border: `1px solid ${medicalHistory[f.key] ? "var(--teal-500)" : "var(--border-color)"}`, borderRadius: 8 }}>
                <input 
                  type="checkbox" 
                  checked={!!medicalHistory[f.key]} 
                  onChange={e => {
                    handleMhChange(f.key, e.target.checked);
                    if (!e.target.checked) handleMhChange(f.detailKey, "");
                  }} 
                />
                {f.label}
              </label>
              {medicalHistory[f.key] && (
                <input 
                  type="text" 
                  className="form-control" 
                  placeholder={`Details about ${f.label.toLowerCase()}...`}
                  value={medicalHistory[f.detailKey] || ""}
                  onChange={e => handleMhChange(f.detailKey, e.target.value)}
                />
              )}
            </div>
          ))}
          <div style={{ gridColumn: "span 2", marginTop: 8 }}>
            <label className="form-label">Other Past History</label>
            <input type="text" className="form-control" value={medicalHistory.otherPastHistory || ""} onChange={e => handleMhChange("otherPastHistory", e.target.value)} />
          </div>
        </div>
      </div>

      {/* 2. Family History */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Family History</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          {FH_FIELDS.map(f => (
            <div key={f.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="checkbox-pill" style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: medicalHistory[f.key] ? "rgba(26,94,140,0.15)" : "transparent", border: `1px solid ${medicalHistory[f.key] ? "var(--teal-500)" : "var(--border-color)"}`, borderRadius: 8 }}>
                <input 
                  type="checkbox" 
                  checked={!!medicalHistory[f.key]} 
                  onChange={e => {
                    handleMhChange(f.key, e.target.checked);
                    if (!e.target.checked) handleMhChange(f.detailKey, "");
                  }} 
                />
                {f.label}
              </label>
              {medicalHistory[f.key] && (
                <input 
                  type="text" 
                  className="form-control" 
                  placeholder={`More details / Relationship...`}
                  value={medicalHistory[f.detailKey] || ""}
                  onChange={e => handleMhChange(f.detailKey, e.target.value)}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      
      {/* 3. Previous Pregnancies */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Previous Pregnancies</h3>
        <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", marginBottom: "16px" }}>
          Note: To modify the previous pregnancies table, please use the standalone Obstetric History module which saves instantly to the database.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>No.</th>
                <th>Year</th>
                <th>Duration (wks)</th>
                <th>Preg, Labour & Puerperium</th>
                <th>Mode of Delivery</th>
                <th>Birth Weight (kg)</th>
                <th>Sex</th>
                <th>Status of Child</th>
              </tr>
            </thead>
            <tbody>
              {previousPregnancies.length === 0 && (
                <tr><td colSpan={8} style={{ textAlign: "center", padding: "24px", color: "var(--text-muted)" }}>No previous pregnancies recorded.</td></tr>
              )}
              {previousPregnancies.map((p: any) => (
                <tr key={p.id}>
                  <td>{p.orderNumber}</td>
                  <td>{p.dateOfBirth ? new Date(p.dateOfBirth).getFullYear() : "—"}</td>
                  <td>{p.durationOfPregnancy}</td>
                  <td>{p.pregnancyLabourPuerperium}</td>
                  <td>{p.modeOfDelivery}</td>
                  <td>{p.birthWeight}</td>
                  <td>{p.sex}</td>
                  <td>{p.statusOfChild}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-secondary" onClick={onSaveDraft}>Save Draft</button>
      </div>

    </div>
  );
}
