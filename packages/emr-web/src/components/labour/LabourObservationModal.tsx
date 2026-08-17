"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";
import { SearchableSelect } from "@/components/SearchableSelect";

export default function LabourObservationModal({ labourId, latestObs, firstObs, onClose, onSuccess }: { labourId: string, latestObs?: any, firstObs?: any, onClose: () => void, onSuccess: () => void }) {
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const calcHourNumber = latestObs ? latestObs.hourNumber + 1 : 1;
  let calcObservationTime = new Date().toISOString().slice(0, 16);
  if (firstObs) {
    const firstTime = new Date(firstObs.observationTime);
    firstTime.setHours(firstTime.getHours() + (calcHourNumber - firstObs.hourNumber));
    calcObservationTime = firstTime.toISOString().slice(0, 16);
  }

  const isFullyDilated = latestObs?.cervicalDilatationCm === 10;

  const [formData, setFormData] = useState({
    observationTime: calcObservationTime,
    hourNumber: calcHourNumber,
    initials: user ? `${user.firstName?.charAt(0) || ""}${user.lastName?.charAt(0) || ""}`.toUpperCase() : "",
    
    // Progress
    cervicalDilatationCm: "",
    stage: "ACTIVE_FIRST",
    pushingBegun: false,
    fetalDescent: "",

    // Fetal Wellbeing
    fhrBaseline: "",
    fhrDeceleration: "None",
    amnioticFluid: "I",
    fetalPosition: "A",
    caput: "None",
    moulding: "None",

    // Contractions
    contractionsPer10Min: "",
    contractionDurationSec: "",

    // Vitals
    pulseBpm: "",
    systolicBp: "",
    diastolicBp: "",
    temperatureC: "",
    urineProtein: "None",
    urineAcetone: "None",

    // Meds
    oxytocinUnitsPerLitre: "",
    oxytocinDropsPerMin: "",
    medicine: "",
    ivFluids: "",
    ivFluidsOther: "",

    // SDM
    birthCompanion: "Y",
    painRelief: "Y",
    oralFluids: "Y",
    posture: "MO",
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    const val = type === "checkbox" ? (e.target as HTMLInputElement).checked : value;
    setFormData(prev => ({ ...prev, [name]: val }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      // Clean up empty numbers
      const payload: any = { ...formData };
      payload.observationTime = new Date(payload.observationTime).toISOString();
      const numFields = [
        "hourNumber", "cervicalDilatationCm", "fetalDescent", "fhrBaseline", 
        "contractionsPer10Min", "contractionDurationSec", "pulseBpm", 
        "systolicBp", "diastolicBp", "temperatureC", "oxytocinUnitsPerLitre", "oxytocinDropsPerMin"
      ];
      
      numFields.forEach(f => {
        if (payload[f] === "") payload[f] = null;
        else payload[f] = Number(payload[f]);
      });

      // Merge "Other" fluid free-text
      if (payload.ivFluids === "Other") {
        payload.ivFluids = payload.ivFluidsOther || "Other";
      }
      delete payload.ivFluidsOther;

      await api.post(`/labour/records/${labourId}/observations`, payload);
      onSuccess();
    } catch (err: any) {
      setError(err.message || "Failed to add observation");
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: "1000px", display: "flex", flexDirection: "column", maxHeight: "90vh", padding: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
          <h2 className="section-title" style={{ margin: 0 }}>Add Labour Observation</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>
            <X size={24} />
          </button>
        </div>

        <div style={{ overflowY: "auto", padding: "24px", flex: 1 }}>
          {error && <div style={{ marginBottom: "16px", padding: "12px", background: "rgba(255, 71, 87, 0.1)", color: "var(--red-400)", borderRadius: "8px", fontSize: "0.875rem" }}>{error}</div>}
          
          <form id="obs-form" onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
            
            {/* Meta */}
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
              <div>
                <label className="form-label">Time</label>
                <input type="datetime-local" name="observationTime" value={formData.observationTime} onChange={handleChange} required readOnly className="form-control" style={{ background: "rgba(0,0,0,0.05)", cursor: "not-allowed" }} />
              </div>
              <div>
                <label className="form-label">Hour #</label>
                <input type="number" name="hourNumber" value={formData.hourNumber} onChange={handleChange} required min={1} readOnly className="form-control" style={{ background: "rgba(0,0,0,0.05)", cursor: "not-allowed" }} />
              </div>
              <div>
                <label className="form-label">Provider Initials</label>
                <input type="text" name="initials" value={formData.initials} onChange={handleChange} required maxLength={10} className="form-control" style={{ textTransform: "uppercase" }} />
              </div>
            </div>

            {/* Labour Progress */}
            <div style={{ background: "rgba(59, 130, 246, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(59, 130, 246, 0.2)" }}>
              <h3 className="section-title" style={{ color: "var(--primary-color)", fontSize: "1rem", marginBottom: "16px" }}>Labour Progress</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "16px" }}>
                {!isFullyDilated && (
                  <div>
                    <label className="form-label">Dilatation (cm)</label>
                    <input type="number" name="cervicalDilatationCm" value={formData.cervicalDilatationCm} onChange={handleChange} min={5} max={10} className="form-control" />
                  </div>
                )}
                <div>
                  <label className="form-label">Stage</label>
                  <SearchableSelect name="stage" value={formData.stage} onChange={handleChange} className="form-control">
                    {!isFullyDilated && <option value="ACTIVE_FIRST">Active First Stage</option>}
                    <option value="SECOND">Second Stage</option>
                    <option value="THIRD">Third Stage</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Fetal Descent (5ths)</label>
                  <SearchableSelect name="fetalDescent" value={formData.fetalDescent} onChange={handleChange} className="form-control">
                    <option value="">- Select -</option>
                    {[0, 1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}
                  </SearchableSelect>
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "10px" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                    <input type="checkbox" name="pushingBegun" checked={formData.pushingBegun} onChange={handleChange} style={{ width: "18px", height: "18px" }} />
                    <span style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-color)" }}>Pushing Begun</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Fetal Wellbeing */}
            <div style={{ background: "rgba(16, 185, 129, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(16, 185, 129, 0.2)" }}>
              <h3 className="section-title" style={{ color: "var(--green-500)", fontSize: "1rem", marginBottom: "16px" }}>Fetal Wellbeing</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px", marginBottom: "16px" }}>
                <div>
                  <label className="form-label">FHR Baseline</label>
                  <input type="number" name="fhrBaseline" value={formData.fhrBaseline} onChange={handleChange} min={60} max={220} className="form-control" />
                </div>
                <div>
                  <label className="form-label">FHR Decelerations</label>
                  <SearchableSelect name="fhrDeceleration" value={formData.fhrDeceleration} onChange={handleChange} className="form-control">
                    <option value="None">None</option>
                    <option value="E">Early (E)</option>
                    <option value="V">Variable (V)</option>
                    <option value="L">Late (L)</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Amniotic Fluid</label>
                  <SearchableSelect name="amnioticFluid" value={formData.amnioticFluid} onChange={handleChange} className="form-control">
                    <option value="I">Intact (I)</option>
                    <option value="C">Clear (C)</option>
                    <option value="M">Meconium (M)</option>
                    <option value="M+++">Thick Meconium (M+++)</option>
                    <option value="B">Blood (B)</option>
                  </SearchableSelect>
                </div>
              </div>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
                <div>
                  <label className="form-label">Fetal Position</label>
                  <SearchableSelect name="fetalPosition" value={formData.fetalPosition} onChange={handleChange} className="form-control">
                    <option value="A">Anterior (A)</option>
                    <option value="T">Transverse (T)</option>
                    <option value="P">Posterior (P)</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Caput</label>
                  <SearchableSelect name="caput" value={formData.caput} onChange={handleChange} className="form-control">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Moulding</label>
                  <SearchableSelect name="moulding" value={formData.moulding} onChange={handleChange} className="form-control">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </SearchableSelect>
                </div>
              </div>
            </div>

            {/* Contractions */}
            <div style={{ background: "rgba(139, 92, 246, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(139, 92, 246, 0.2)" }}>
              <h3 className="section-title" style={{ color: "var(--primary-color)", fontSize: "1rem", marginBottom: "16px" }}>Contractions</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "16px" }}>
                <div>
                  <label className="form-label">Freq per 10 mins</label>
                  <SearchableSelect name="contractionsPer10Min" value={formData.contractionsPer10Min} onChange={handleChange} className="form-control">
                    <option value="">- Select -</option>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => <option key={n} value={n}>{n}</option>)}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Duration (secs)</label>
                  <input type="number" name="contractionDurationSec" value={formData.contractionDurationSec} onChange={handleChange} min={0} max={120} className="form-control" />
                </div>
              </div>
            </div>

            {/* Maternal Vitals */}
            <div style={{ background: "rgba(249, 115, 22, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(249, 115, 22, 0.2)" }}>
              <h3 className="section-title" style={{ color: "var(--red-400)", fontSize: "1rem", marginBottom: "16px" }}>Maternal Vitals & Urine</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "16px", marginBottom: "16px" }}>
                <div>
                  <label className="form-label">Pulse (bpm)</label>
                  <input type="number" name="pulseBpm" value={formData.pulseBpm} onChange={handleChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">Systolic BP</label>
                  <input type="number" name="systolicBp" value={formData.systolicBp} onChange={handleChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">Diastolic BP</label>
                  <input type="number" name="diastolicBp" value={formData.diastolicBp} onChange={handleChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">Temp (°C)</label>
                  <input type="number" step="0.1" name="temperatureC" value={formData.temperatureC} onChange={handleChange} className="form-control" />
                </div>
              </div>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "16px" }}>
                <div>
                  <label className="form-label">Urine Protein</label>
                  <SearchableSelect name="urineProtein" value={formData.urineProtein} onChange={handleChange} className="form-control">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Urine Acetone</label>
                  <SearchableSelect name="urineAcetone" value={formData.urineAcetone} onChange={handleChange} className="form-control">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </SearchableSelect>
                </div>
              </div>
            </div>

            {/* Shared Decision Making & Meds */}
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "32px" }}>
              <div>
                <h3 className="section-title" style={{ fontSize: "1rem", marginBottom: "16px", paddingBottom: "8px", borderBottom: "1px solid var(--border-color)" }}>Shared Decision Making</h3>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                  <div>
                    <label className="form-label">Birth Companion</label>
                    <SearchableSelect name="birthCompanion" value={formData.birthCompanion} onChange={handleChange} className="form-control">
                      <option value="Y">Yes (Y)</option>
                      <option value="N">No (N)</option>
                      <option value="D">Declined (D)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Pain Relief</label>
                    <SearchableSelect name="painRelief" value={formData.painRelief} onChange={handleChange} className="form-control">
                      <option value="Y">Yes (Y)</option>
                      <option value="N">No (N)</option>
                      <option value="D">Declined (D)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Oral Fluids</label>
                    <SearchableSelect name="oralFluids" value={formData.oralFluids} onChange={handleChange} className="form-control">
                      <option value="Y">Yes (Y)</option>
                      <option value="N">No (N)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Posture</label>
                    <SearchableSelect name="posture" value={formData.posture} onChange={handleChange} className="form-control">
                      <option value="MO">Mobile (MO)</option>
                      <option value="SP">Supine (SP)</option>
                      <option value="other">Other</option>
                    </SearchableSelect>
                  </div>
                </div>
              </div>
              
              <div>
                <h3 className="section-title" style={{ fontSize: "1rem", marginBottom: "16px", paddingBottom: "8px", borderBottom: "1px solid var(--border-color)" }}>Medications</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                    <div>
                      <label className="form-label">Oxytocin (U/L)</label>
                      <input type="number" name="oxytocinUnitsPerLitre" value={formData.oxytocinUnitsPerLitre} onChange={handleChange} className="form-control" />
                    </div>
                    <div>
                      <label className="form-label">Oxytocin (drops/min)</label>
                      <input type="number" name="oxytocinDropsPerMin" value={formData.oxytocinDropsPerMin} onChange={handleChange} className="form-control" />
                    </div>
                  </div>
                  <div>
                    <label className="form-label">Other Meds</label>
                    <input type="text" name="medicine" value={formData.medicine} onChange={handleChange} className="form-control" />
                  </div>
                  <div>
                    <label className="form-label">IV Fluids</label>
                    <SearchableSelect name="ivFluids" value={formData.ivFluids} onChange={e => {
                      handleChange(e);
                      if (e.target.value !== "Other") setFormData(prev => ({ ...prev, ivFluidsOther: "" }));
                    }} className="form-control">
                      <option value="">None</option>
                      <option value="Normal Saline (0.9% NaCl)">Normal Saline (0.9% NaCl)</option>
                      <option value="Hartmann's Solution (Ringer's Lactate)">Hartmann's Solution (Ringer's Lactate)</option>
                      <option value="Dextrose 5% in Water (D5W)">Dextrose 5% in Water (D5W)</option>
                      <option value="Dextrose 5% in Normal Saline (D5NS)">Dextrose 5% in Normal Saline (D5NS)</option>
                      <option value="Dextrose 5% in Half-Normal Saline">Dextrose 5% in Half-Normal Saline</option>
                      <option value="Plasmalyte">Plasmalyte</option>
                      <option value="Sterile Water for Injection">Sterile Water for Injection</option>
                      <option value="Other">Other (specify)</option>
                    </SearchableSelect>
                    {formData.ivFluids === "Other" && (
                      <input
                        type="text"
                        name="ivFluidsOther"
                        className="form-control"
                        placeholder="Specify fluid..."
                        value={formData.ivFluidsOther}
                        onChange={handleChange}
                        style={{ marginTop: 8 }}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>

          </form>
        </div>

        <div style={{ padding: "20px 24px", borderTop: "1px solid var(--border-color)", background: "rgba(0,0,0,0.1)", display: "flex", justifyContent: "flex-end", gap: "12px" }}>
          <button onClick={onClose} className="btn btn-secondary">Cancel</button>
          <button type="submit" form="obs-form" disabled={loading} className="btn btn-primary">
            {loading ? "Saving..." : "Save Observation"}
          </button>
        </div>
      </div>
    </div>
  );
}
