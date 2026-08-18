"use client";
import { SearchableSelect } from "@/components/SearchableSelect";

export function Tab4Pelvic({ pelvicAssessment, setPelvicAssessment, onSaveDraft, isReadOnly, onSave, saving }: any) {
  const handlePChange = (key: string, val: any) => setPelvicAssessment((prev: any) => ({ ...prev, [key]: val }));

  return (
    <fieldset disabled={isReadOnly} style={{ border: "none", padding: 0, margin: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* SECTION 1: Clinical Pelvimetry */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>1. Clinical Pelvimetry</h3>
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Promontory</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.promontory || ""} onChange={e => handlePChange("promontory", e.target.value)}>
               <option value="">Select...</option>
               <option value="Not reached">Not reached</option>
               <option value="Reached">Reached</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Sacrum</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.sacrum || ""} onChange={e => handlePChange("sacrum", e.target.value)}>
               <option value="">Select...</option>
               <option value="Concave">Concave</option>
               <option value="Straight">Straight</option>
               <option value="Convergent">Convergent</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Side Walls</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.sideWalls || ""} onChange={e => handlePChange("sideWalls", e.target.value)}>
               <option value="">Select...</option>
               <option value="Not convergent">Not convergent</option>
               <option value="Convergent">Convergent</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Ischial Spines</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.ischialSpines || ""} onChange={e => handlePChange("ischialSpines", e.target.value)}>
               <option value="">Select...</option>
               <option value="Not prominent">Not prominent</option>
               <option value="Prominent">Prominent</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Sub-pubic Angle</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.subPubicAngle || ""} onChange={e => handlePChange("subPubicAngle", e.target.value)}>
               <option value="">Select...</option>
               <option value="Wide">Wide</option>
               <option value="Narrow">Narrow</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Overall Assessment</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.overallAssessment || ""} onChange={e => handlePChange("overallAssessment", e.target.value)}>
               <option value="">Select...</option>
               <option value="Clinically adequate">Clinically adequate</option>
               <option value="Borderline">Borderline</option>
               <option value="Contracted">Contracted</option>
            </SearchableSelect>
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
        
        {/* Action Button */}
        {!isReadOnly && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
            <button className="btn btn-primary btn-lg" onClick={onSave} disabled={saving}>
              {saving ? "Saving..." : "Save Pelvic Assessment"}
            </button>
          </div>
        )}
      </div>

      </div>
    </fieldset>
  );
}
