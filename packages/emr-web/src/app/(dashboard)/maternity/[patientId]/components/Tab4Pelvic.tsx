"use client";

export function Tab4Pelvic({ pelvicAssessment, setPelvicAssessment, onSaveDraft }: any) {
  const handlePChange = (key: string, val: any) => setPelvicAssessment({ ...pelvicAssessment, [key]: val });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* SECTION 1: Clinical Pelvimetry */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>1. Clinical Pelvimetry</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Promontory</label>
            <select className="form-control" value={pelvicAssessment.promontory || ""} onChange={e => handlePChange("promontory", e.target.value)}>
               <option value="">Select...</option>
               <option value="Not reached">Not reached</option>
               <option value="Reached">Reached</option>
            </select>
          </div>
          <div>
            <label className="form-label">Sacrum</label>
            <select className="form-control" value={pelvicAssessment.sacrum || ""} onChange={e => handlePChange("sacrum", e.target.value)}>
               <option value="">Select...</option>
               <option value="Concave">Concave</option>
               <option value="Straight">Straight</option>
               <option value="Convergent">Convergent</option>
            </select>
          </div>
          <div>
            <label className="form-label">Side Walls</label>
            <select className="form-control" value={pelvicAssessment.sideWalls || ""} onChange={e => handlePChange("sideWalls", e.target.value)}>
               <option value="">Select...</option>
               <option value="Not convergent">Not convergent</option>
               <option value="Convergent">Convergent</option>
            </select>
          </div>
          <div>
            <label className="form-label">Ischial Spines</label>
            <select className="form-control" value={pelvicAssessment.ischialSpines || ""} onChange={e => handlePChange("ischialSpines", e.target.value)}>
               <option value="">Select...</option>
               <option value="Not prominent">Not prominent</option>
               <option value="Prominent">Prominent</option>
            </select>
          </div>
          <div>
            <label className="form-label">Sub-pubic Angle</label>
            <select className="form-control" value={pelvicAssessment.subPubicAngle || ""} onChange={e => handlePChange("subPubicAngle", e.target.value)}>
               <option value="">Select...</option>
               <option value="Wide">Wide</option>
               <option value="Narrow">Narrow</option>
            </select>
          </div>
          <div>
            <label className="form-label">Overall Assessment</label>
            <select className="form-control" value={pelvicAssessment.overallAssessment || ""} onChange={e => handlePChange("overallAssessment", e.target.value)}>
               <option value="">Select...</option>
               <option value="Clinically adequate">Clinically adequate</option>
               <option value="Borderline">Borderline</option>
               <option value="Contracted">Contracted</option>
            </select>
          </div>
        </div>

        {pelvicAssessment.overallAssessment === "Contracted" && (
          <div style={{ padding: "12px", background: "rgba(239,68,68,0.1)", color: "var(--red-400)", borderLeft: "4px solid var(--red-500)", marginTop: "16px", borderRadius: 4 }}>
            <strong>Alert:</strong> Contracted pelvis detected.
          </div>
        )}

        <div style={{ marginTop: "16px" }}>
          <label className="form-label">Special instructions regarding labour puerperium</label>
          <textarea className="form-control" rows={3} value={pelvicAssessment.instruction || ""} onChange={e => handlePChange("instruction", e.target.value)}></textarea>
        </div>
      </div>

      {/* SECTION 2: Postnatal Visits */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>2. Postnatal Visits</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Postnatal Date</label>
            <input type="date" className="form-control" value={pelvicAssessment.postnatalDate ? new Date(pelvicAssessment.postnatalDate).toISOString().split("T")[0] : ""} onChange={e => handlePChange("postnatalDate", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Blood Pressure (mmHg)</label>
            <input type="text" className="form-control" value={pelvicAssessment.postnatalBp || ""} onChange={e => handlePChange("postnatalBp", e.target.value)} />
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Complaints</label>
            <input type="text" className="form-control" value={pelvicAssessment.postnatalComplaints || ""} onChange={e => handlePChange("postnatalComplaints", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Abdomen</label>
            <input type="text" className="form-control" value={pelvicAssessment.postnatalAbdomen || ""} onChange={e => handlePChange("postnatalAbdomen", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Vaginal Exam</label>
            <input type="text" className="form-control" value={pelvicAssessment.postnatalVaginalExam || ""} onChange={e => handlePChange("postnatalVaginalExam", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Family Planning Choice</label>
            <input type="text" className="form-control" value={pelvicAssessment.postnatalFamilyPlanning || ""} onChange={e => handlePChange("postnatalFamilyPlanning", e.target.value)} />
          </div>
        </div>

        <h4 style={{ marginTop: "24px", marginBottom: "16px" }}>Baby Assessment</h4>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Sex</label>
            <select className="form-control" value={pelvicAssessment.babySex || ""} onChange={e => handlePChange("babySex", e.target.value)}>
               <option value="">Select...</option>
               <option value="Male">Male</option>
               <option value="Female">Female</option>
            </select>
          </div>
          <div>
            <label className="form-label">Birth Weight (kg)</label>
            <input type="number" step="0.1" className="form-control" value={pelvicAssessment.babyWeight || ""} onChange={e => handlePChange("babyWeight", e.target.value)} />
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">General Assessment</label>
            <input type="text" className="form-control" value={pelvicAssessment.babyGeneralAssessment || ""} onChange={e => handlePChange("babyGeneralAssessment", e.target.value)} />
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-secondary" onClick={onSaveDraft}>Save Draft</button>
      </div>

    </div>
  );
}
