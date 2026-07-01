"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { addObservation } from "@/lib/api/labour";

export default function LabourObservationModal({ labourId, latestObs, onClose, onSuccess }: { labourId: string, latestObs?: any, onClose: () => void, onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [formData, setFormData] = useState({
    observationTime: new Date().toISOString().slice(0, 16),
    hourNumber: latestObs ? latestObs.hourNumber + 1 : 1,
    initials: "",
    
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

      await addObservation(labourId, payload);
      onSuccess();
    } catch (err: any) {
      setError(err.message || "Failed to add observation");
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-center p-6 border-b">
          <h2 className="text-xl font-bold text-gray-800">Add Labour Observation</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700">
            <X size={24} />
          </button>
        </div>

        <div className="overflow-y-auto p-6 flex-1">
          {error && <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
          
          <form id="obs-form" onSubmit={handleSubmit} className="space-y-8">
            
            {/* Meta */}
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Time</label>
                <input type="datetime-local" name="observationTime" value={formData.observationTime} onChange={handleChange} required className="w-full border rounded-md p-2" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Hour #</label>
                <input type="number" name="hourNumber" value={formData.hourNumber} onChange={handleChange} required min={1} className="w-full border rounded-md p-2" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Provider Initials</label>
                <input type="text" name="initials" value={formData.initials} onChange={handleChange} required maxLength={10} className="w-full border rounded-md p-2 uppercase" />
              </div>
            </div>

            {/* Labour Progress */}
            <div className="bg-blue-50/50 p-4 rounded-lg border border-blue-100">
              <h3 className="font-semibold text-blue-800 mb-3">Labour Progress</h3>
              <div className="grid grid-cols-4 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Dilatation (cm)</label>
                  <input type="number" name="cervicalDilatationCm" value={formData.cervicalDilatationCm} onChange={handleChange} min={0} max={10} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Stage</label>
                  <select name="stage" value={formData.stage} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="ACTIVE_FIRST">Active First Stage</option>
                    <option value="SECOND">Second Stage</option>
                    <option value="THIRD">Third Stage</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Fetal Descent (5ths)</label>
                  <input type="number" name="fetalDescent" value={formData.fetalDescent} onChange={handleChange} min={0} max={5} className="w-full border rounded-md p-2" />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" name="pushingBegun" checked={formData.pushingBegun} onChange={handleChange} className="w-4 h-4 text-blue-600 rounded" />
                    <span className="text-sm font-medium text-gray-700">Pushing Begun</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Fetal Wellbeing */}
            <div className="bg-green-50/50 p-4 rounded-lg border border-green-100">
              <h3 className="font-semibold text-green-800 mb-3">Fetal Wellbeing</h3>
              <div className="grid grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">FHR Baseline</label>
                  <input type="number" name="fhrBaseline" value={formData.fhrBaseline} onChange={handleChange} min={60} max={220} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">FHR Decelerations</label>
                  <select name="fhrDeceleration" value={formData.fhrDeceleration} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="None">None</option>
                    <option value="E">Early (E)</option>
                    <option value="V">Variable (V)</option>
                    <option value="L">Late (L)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Amniotic Fluid</label>
                  <select name="amnioticFluid" value={formData.amnioticFluid} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="I">Intact (I)</option>
                    <option value="C">Clear (C)</option>
                    <option value="M">Meconium (M)</option>
                    <option value="M+++">Thick Meconium (M+++)</option>
                    <option value="B">Blood (B)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Fetal Position</label>
                  <select name="fetalPosition" value={formData.fetalPosition} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="A">Anterior (A)</option>
                    <option value="T">Transverse (T)</option>
                    <option value="P">Posterior (P)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Caput</label>
                  <select name="caput" value={formData.caput} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Moulding</label>
                  <select name="moulding" value={formData.moulding} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Contractions */}
            <div className="bg-purple-50/50 p-4 rounded-lg border border-purple-100">
              <h3 className="font-semibold text-purple-800 mb-3">Contractions</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Freq per 10 mins</label>
                  <input type="number" name="contractionsPer10Min" value={formData.contractionsPer10Min} onChange={handleChange} min={0} max={10} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Duration (secs)</label>
                  <input type="number" name="contractionDurationSec" value={formData.contractionDurationSec} onChange={handleChange} min={0} max={120} className="w-full border rounded-md p-2" />
                </div>
              </div>
            </div>

            {/* Maternal Vitals */}
            <div className="bg-orange-50/50 p-4 rounded-lg border border-orange-100">
              <h3 className="font-semibold text-orange-800 mb-3">Maternal Vitals & Urine</h3>
              <div className="grid grid-cols-4 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Pulse (bpm)</label>
                  <input type="number" name="pulseBpm" value={formData.pulseBpm} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Systolic BP</label>
                  <input type="number" name="systolicBp" value={formData.systolicBp} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Diastolic BP</label>
                  <input type="number" name="diastolicBp" value={formData.diastolicBp} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Temp (°C)</label>
                  <input type="number" step="0.1" name="temperatureC" value={formData.temperatureC} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Urine Protein</label>
                  <select name="urineProtein" value={formData.urineProtein} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Urine Acetone</label>
                  <select name="urineAcetone" value={formData.urineAcetone} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="None">None</option>
                    <option value="+">+</option>
                    <option value="++">++</option>
                    <option value="+++">+++</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Shared Decision Making & Meds */}
            <div className="grid grid-cols-2 gap-8">
              <div>
                <h3 className="font-semibold text-gray-800 mb-3 border-b pb-2">Shared Decision Making</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Birth Companion</label>
                    <select name="birthCompanion" value={formData.birthCompanion} onChange={handleChange} className="w-full border rounded-md p-2">
                      <option value="Y">Yes (Y)</option>
                      <option value="N">No (N)</option>
                      <option value="D">Declined (D)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Pain Relief</label>
                    <select name="painRelief" value={formData.painRelief} onChange={handleChange} className="w-full border rounded-md p-2">
                      <option value="Y">Yes (Y)</option>
                      <option value="N">No (N)</option>
                      <option value="D">Declined (D)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Oral Fluids</label>
                    <select name="oralFluids" value={formData.oralFluids} onChange={handleChange} className="w-full border rounded-md p-2">
                      <option value="Y">Yes (Y)</option>
                      <option value="N">No (N)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Posture</label>
                    <select name="posture" value={formData.posture} onChange={handleChange} className="w-full border rounded-md p-2">
                      <option value="MO">Mobile (MO)</option>
                      <option value="SP">Supine (SP)</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>
              </div>
              
              <div>
                <h3 className="font-semibold text-gray-800 mb-3 border-b pb-2">Medications</h3>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Oxytocin (U/L)</label>
                      <input type="number" name="oxytocinUnitsPerLitre" value={formData.oxytocinUnitsPerLitre} onChange={handleChange} className="w-full border rounded-md p-2" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Oxytocin (drops/min)</label>
                      <input type="number" name="oxytocinDropsPerMin" value={formData.oxytocinDropsPerMin} onChange={handleChange} className="w-full border rounded-md p-2" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Other Meds</label>
                    <input type="text" name="medicine" value={formData.medicine} onChange={handleChange} className="w-full border rounded-md p-2" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">IV Fluids</label>
                    <input type="text" name="ivFluids" value={formData.ivFluids} onChange={handleChange} className="w-full border rounded-md p-2" />
                  </div>
                </div>
              </div>
            </div>

          </form>
        </div>

        <div className="p-6 border-t bg-gray-50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 border rounded-md hover:bg-gray-100 transition">Cancel</button>
          <button type="submit" form="obs-form" disabled={loading} className="px-6 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition font-medium disabled:opacity-50">
            {loading ? "Saving..." : "Save Observation"}
          </button>
        </div>
      </div>
    </div>
  );
}
