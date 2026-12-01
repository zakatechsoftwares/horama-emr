"use client";
import { ConsultationOrders } from "./ConsultationOrders";
import { buildPostnatalClinicalDetails } from "@/lib/labClinicalDetails";
import { SearchableSelect } from "@/components/SearchableSelect";

export function Tab5Postnatal({ pelvicAssessment, setPelvicAssessment, patientId, onSaveDraft, isReadOnly, onSave, saving }: any) {
  const handlePAChange = (key: string, val: any) => setPelvicAssessment((prev: any) => ({ ...prev, [key]: val }));

  return (
    <fieldset disabled={isReadOnly} style={{ border: "none", padding: 0, margin: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Postnatal Assessment</h3>
        <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", marginBottom: "16px" }}>
          Postnatal follow-up details for this pregnancy, recorded after delivery. Delivery itself is recorded in the Labour Ward, which transitions this profile to "Delivered" and unlocks this tab.
        </p>
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Postnatal Date / Time</label>
            <input type="datetime-local" className="form-control" value={pelvicAssessment.postnatalDate ? new Date(pelvicAssessment.postnatalDate).toISOString().slice(0, 16) : ""} onChange={e => handlePAChange("postnatalDate", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Condition of Mother</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.conditionOfMother || ""} onChange={e => handlePAChange("conditionOfMother", e.target.value)}>
              <option value="">Select...</option>
              <option value="Good">Good</option>
              <option value="Fair">Fair</option>
              <option value="Critical">Critical</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Condition of Baby</label>
            <SearchableSelect className="form-control" value={pelvicAssessment.conditionOfBaby || ""} onChange={e => handlePAChange("conditionOfBaby", e.target.value)}>
              <option value="">Select...</option>
              <option value="Alive and Well">Alive and Well</option>
              <option value="Nursery Admission">Nursery Admission</option>
              <option value="Stillbirth">Stillbirth</option>
              <option value="Neonatal Death">Neonatal Death</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Baby Weight (kg)</label>
            <input type="number" step="0.1" className="form-control" value={pelvicAssessment.babyWeight || ""} onChange={e => handlePAChange("babyWeight", e.target.value)} />
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Postnatal Remarks (Complications, Tears, EBL, etc.)</label>
            <textarea className="form-control" rows={3} value={pelvicAssessment.postnatalRemarks || ""} onChange={e => handlePAChange("postnatalRemarks", e.target.value)}></textarea>
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Management Plan</label>
            <textarea className="form-control" rows={3} placeholder="Doctor's management plan for this postnatal visit..." value={pelvicAssessment.postnatalManagementPlan || ""} onChange={e => handlePAChange("postnatalManagementPlan", e.target.value)}></textarea>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 24 }}>
        <h3 className="section-title" style={{ marginBottom: "16px", paddingLeft: 8 }}>Postnatal Prescriptions & Investigations</h3>
        <ConsultationOrders 
          rxLines={pelvicAssessment.rxLines || []} 
          setRxLines={(lines: any) => handlePAChange("rxLines", typeof lines === "function" ? lines(pelvicAssessment.rxLines || []) : lines)}
          autoClinicalDetails={buildPostnatalClinicalDetails(pelvicAssessment)}
          invOrders={pelvicAssessment.invOrders || []} 
          setInvOrders={(lines: any) => handlePAChange("invOrders", typeof lines === "function" ? lines(pelvicAssessment.invOrders || []) : lines)}
          selectedProcedures={pelvicAssessment.selectedProcedures || []} 
          setSelectedProcedures={(lines: any) => handlePAChange("selectedProcedures", typeof lines === "function" ? lines(pelvicAssessment.selectedProcedures || []) : lines)}
          admissionWardId={pelvicAssessment.admissionWardId || ""} 
          setAdmissionWardId={(val: string) => handlePAChange("admissionWardId", val)}
        />
      </div>
      
      {/* Action Button */}
      {!isReadOnly && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
          <button className="btn btn-primary btn-lg" onClick={onSave} disabled={saving}>
            {saving ? "Saving..." : "Save Postnatal Assessment"}
          </button>
        </div>
      )}

      </div>
    </fieldset>
  );
}
