"use client";

import React, { useState } from "react";
import { X, Plus, Trash2 } from "lucide-react";
import { recordDelivery } from "@/lib/api/labour";
import toast from "react-hot-toast";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SearchableSelect } from "@/components/SearchableSelect";

export default function LabourDeliveryModal({ labourId, patientId, motherLastName, hasTheaterCase, onClose, onSuccess }: { labourId: string, patientId: string, motherLastName: string, hasTheaterCase?: boolean, onClose: () => void, onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const { data: services = [] } = useQuery({
    queryKey: ["services-procedures"],
    queryFn: () => api.get("/services").then(res => (res.data || []).filter((s: any) => s.category === "LABOUR")),
  });

  // Maternal / delivery details are recorded once per delivery; neonatal details
  // (including each baby's mode of delivery) repeat per baby. The API still takes
  // one entry per baby, so the two are merged on submit.
  const [maternal, setMaternal] = useState({
    deliveryDatetime: new Date().toISOString().slice(0, 16),
    serviceId: "",
    secondStageDurationMin: "",
    thirdStageManagement: "Active management of third stage of labour",
    placentaDeliveryTime: "",
    bloodLossMl: "",
    perineum: "Intact",
    complications: "",

    // Postnatal (split BP into systolic/diastolic)
    immediatePostnatalBpSystolic: "",
    immediatePostnatalBpDiastolic: "",
    immediatePostnatalPulse: "",
    notes: "",
  });

  const defaultBaby = {
    modeOfDelivery: "SVD",
    indication: "",
    babySex: "Male",
    babyBirthWeightG: "",
    babyApgar1Min: "",
    babyApgar5Min: "",
    babyApgar10Min: "",
    babyResuscitation: false,
    babyOutcome: "Alive and well",
  };

  const [babies, setBabies] = useState([defaultBaby]);

  const handleMaternalChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setMaternal((prev) => ({ ...prev, [name]: value }));
  };

  const handleBabyChange = (index: number, e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    const val = type === "checkbox" ? (e.target as HTMLInputElement).checked : value;
    setBabies((prev) => prev.map((b, i) => (i === index ? { ...b, [name]: val } : b)));
  };

  const handleAddBaby = () => {
    setBabies([...babies, defaultBaby]);
  };

  const handleRemoveBaby = (index: number) => {
    if (babies.length > 1) {
      setBabies(babies.filter((_, i) => i !== index));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const payloadDeliveries = babies.map(baby => {
        const payload: any = { ...maternal, ...baby };
        payload.deliveryDatetime = new Date(payload.deliveryDatetime).toISOString();
        if (payload.placentaDeliveryTime) {
          payload.placentaDeliveryTime = new Date(payload.placentaDeliveryTime).toISOString();
        } else {
          payload.placentaDeliveryTime = null;
        }

        // Combine split BP fields into one string
        if (payload.immediatePostnatalBpSystolic || payload.immediatePostnatalBpDiastolic) {
          payload.immediatePostnatalBp = `${payload.immediatePostnatalBpSystolic || '?'}/${payload.immediatePostnatalBpDiastolic || '?'}`;
        }
        delete payload.immediatePostnatalBpSystolic;
        delete payload.immediatePostnatalBpDiastolic;

        const numFields = [
          "secondStageDurationMin", "bloodLossMl", "babyBirthWeightG",
          "babyApgar1Min", "babyApgar5Min", "babyApgar10Min", "immediatePostnatalPulse"
        ];
        
        numFields.forEach(f => {
          if (payload[f] === "") payload[f] = null;
          else payload[f] = Number(payload[f]);
        });
        
        return payload;
      });

      await recordDelivery({
        labourRecordId: labourId,
        patientId,
        motherLastName,
        deliveries: payloadDeliveries
      } as any); // using `as any` because shared types are updated dynamically
      
      toast.success("Deliveries recorded and automatically billed successfully!");
      onSuccess();
    } catch (err: any) {
      const msg = err.message || "Failed to record delivery";
      setError(msg);
      toast.error(msg);
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: "800px", display: "flex", flexDirection: "column", maxHeight: "90vh", padding: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
          <h2 className="section-title" style={{ margin: 0 }}>Record Delivery Outcome</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>
            <X size={24} />
          </button>
        </div>

        <div style={{ overflowY: "auto", padding: "24px", flex: 1 }}>
          {error && <div style={{ marginBottom: "16px", padding: "12px", background: "rgba(255, 71, 87, 0.1)", color: "var(--red-400)", borderRadius: "8px", fontSize: "0.875rem" }}>{error}</div>}
          
          <form id="delivery-form" onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
            
            <div style={{ background: "rgba(59, 130, 246, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(59, 130, 246, 0.2)", display: "flex", flexDirection: "column", gap: "16px" }}>
              <h3 className="section-title" style={{ color: "var(--primary-color)", fontSize: "1rem", margin: 0 }}>Maternal & Delivery Details</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div>
                  <label className="form-label">Time of Delivery</label>
                  <input type="datetime-local" name="deliveryDatetime" value={maternal.deliveryDatetime} onChange={handleMaternalChange} required className="form-control" />
                </div>
                {!hasTheaterCase && (
                  <div>
                    <label className="form-label">Delivery Procedure (Billing)</label>
                    <SearchableSelect name="serviceId" value={maternal.serviceId} onChange={handleMaternalChange} required className="form-control">
                      <option value="">Select Procedure...</option>
                      {services.map((s: any) => (
                        <option key={s.id} value={s.id}>{s.name} (₦{Number(s.price).toLocaleString()})</option>
                      ))}
                    </SearchableSelect>
                  </div>
                )}
              </div>
              
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
                <div>
                  <label className="form-label">2nd Stage Duration (min)</label>
                  <input type="number" name="secondStageDurationMin" value={maternal.secondStageDurationMin} onChange={handleMaternalChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">Estimated Blood Loss (mL)</label>
                  <input type="number" name="bloodLossMl" value={maternal.bloodLossMl} onChange={handleMaternalChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">Perineum</label>
                  <SearchableSelect name="perineum" value={maternal.perineum} onChange={handleMaternalChange} className="form-control">
                    <option value="Intact">Intact</option>
                    <option value="1st Degree Tear">1st Degree Tear</option>
                    <option value="2nd Degree Tear">2nd Degree Tear</option>
                    <option value="3rd Degree Tear">3rd Degree Tear</option>
                    <option value="4th Degree Tear">4th Degree Tear</option>
                    <option value="Episiotomy">Episiotomy</option>
                  </SearchableSelect>
                </div>
              </div>

              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div>
                  <label className="form-label">Time of Placenta Delivery</label>
                  <input type="datetime-local" name="placentaDeliveryTime" value={maternal.placentaDeliveryTime} onChange={handleMaternalChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">3rd Stage Management</label>
                  <SearchableSelect name="thirdStageManagement" value={maternal.thirdStageManagement} onChange={handleMaternalChange} className="form-control">
                    <option value="Active management of third stage of labour">Active Management</option>
                    <option value="Expectant management of third stage of labour">Expectant Management</option>
                  </SearchableSelect>
                </div>
              </div>

              <div>
                <label className="form-label">Maternal Complications</label>
                <input type="text" name="complications" value={maternal.complications} onChange={handleMaternalChange} className="form-control" />
              </div>
            </div>

            <div style={{ background: "rgba(236, 72, 153, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(236, 72, 153, 0.2)", display: "flex", flexDirection: "column", gap: "16px" }}>
              <h3 className="section-title" style={{ color: "var(--pink-600, #db2777)", fontSize: "1rem", margin: 0 }}>Neonatal Details</h3>

              {babies.map((baby, index) => (
                <div key={index} style={{ border: "2px dashed var(--border-color)", padding: "16px", borderRadius: "12px", display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h4 style={{ margin: 0, color: "var(--pink-600, #db2777)" }}>Baby #{index + 1}</h4>
                    {babies.length > 1 && (
                      <button type="button" onClick={() => handleRemoveBaby(index)} className="btn btn-secondary" style={{ color: "var(--red-500)", padding: "4px 8px" }}>
                        <Trash2 size={16} /> Remove
                      </button>
                    )}
                  </div>

                  <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                    <div>
                      <label className="form-label">Mode of Delivery</label>
                      <SearchableSelect name="modeOfDelivery" value={baby.modeOfDelivery} onChange={(e) => handleBabyChange(index, e)} className="form-control">
                        <option value="SVD">Spontaneous Vaginal Delivery (SVD)</option>
                        <option value="Assisted Vaginal Delivery">Assisted Vaginal Delivery</option>
                        <option value="Cesarean Section">Cesarean Section</option>
                      </SearchableSelect>
                    </div>
                  </div>

                  {baby.modeOfDelivery !== "SVD" && (
                    <div>
                      <label className="form-label">Indication</label>
                      <input type="text" name="indication" value={baby.indication} onChange={(e) => handleBabyChange(index, e)} required className="form-control" />
                    </div>
                  )}

                  <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
                    <div>
                      <label className="form-label">Sex</label>
                      <SearchableSelect name="babySex" value={baby.babySex} onChange={(e) => handleBabyChange(index, e)} className="form-control">
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Ambiguous">Ambiguous</option>
                      </SearchableSelect>
                    </div>
                    <div>
                      <label className="form-label">Birth Weight (g)</label>
                      <input type="number" name="babyBirthWeightG" value={baby.babyBirthWeightG} onChange={(e) => handleBabyChange(index, e)} className="form-control" />
                    </div>
                    <div>
                      <label className="form-label">Outcome</label>
                      <SearchableSelect name="babyOutcome" value={baby.babyOutcome} onChange={(e) => handleBabyChange(index, e)} className="form-control">
                        <option value="Alive and well">Alive and well</option>
                        <option value="NICU Admission">NICU Admission</option>
                        <option value="Stillbirth (Fresh)">Stillbirth (Fresh)</option>
                        <option value="Stillbirth (Macerated)">Stillbirth (Macerated)</option>
                        <option value="Early Neonatal Death">Early Neonatal Death</option>
                      </SearchableSelect>
                    </div>
                  </div>

                  <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
                    <div>
                      <label className="form-label">APGAR 1 min</label>
                      <SearchableSelect name="babyApgar1Min" value={baby.babyApgar1Min} onChange={(e) => handleBabyChange(index, e)} className="form-control">
                        <option value="">Select...</option>
                        {[0,1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
                      </SearchableSelect>
                    </div>
                    <div>
                      <label className="form-label">APGAR 5 min</label>
                      <SearchableSelect name="babyApgar5Min" value={baby.babyApgar5Min} onChange={(e) => handleBabyChange(index, e)} className="form-control">
                        <option value="">Select...</option>
                        {[0,1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
                      </SearchableSelect>
                    </div>
                    <div>
                      <label className="form-label">APGAR 10 min</label>
                      <SearchableSelect name="babyApgar10Min" value={baby.babyApgar10Min} onChange={(e) => handleBabyChange(index, e)} className="form-control">
                        <option value="">Select...</option>
                        {[0,1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
                      </SearchableSelect>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <input type="checkbox" id={`babyResuscitation-${index}`} name="babyResuscitation" checked={baby.babyResuscitation} onChange={(e) => handleBabyChange(index, e)} style={{ width: "18px", height: "18px" }} />
                    <label htmlFor={`babyResuscitation-${index}`} style={{ fontSize: "0.875rem", fontWeight: 500, color: "var(--text-color)", cursor: "pointer" }}>Resuscitation Required</label>
                  </div>
                </div>
              ))}

              <button type="button" onClick={handleAddBaby} className="btn btn-primary" style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "8px" }}>
                <Plus size={16} /> Add Another Baby
              </button>
            </div>

            <div style={{ background: "rgba(0,0,0,0.02)", padding: "20px", borderRadius: "12px", border: "1px solid var(--border-color)", display: "flex", flexDirection: "column", gap: "16px" }}>
              <h3 className="section-title" style={{ fontSize: "1rem", margin: 0 }}>Immediate Postnatal Checks (First 2 hours)</h3>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div>
                  <label className="form-label">BP Systolic (mmHg)</label>
                  <input type="number" placeholder="e.g. 120" name="immediatePostnatalBpSystolic" value={maternal.immediatePostnatalBpSystolic} onChange={handleMaternalChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">BP Diastolic (mmHg)</label>
                  <input type="number" placeholder="e.g. 80" name="immediatePostnatalBpDiastolic" value={maternal.immediatePostnatalBpDiastolic} onChange={handleMaternalChange} className="form-control" />
                </div>
                <div>
                  <label className="form-label">Pulse (bpm)</label>
                  <input type="number" name="immediatePostnatalPulse" value={maternal.immediatePostnatalPulse} onChange={handleMaternalChange} className="form-control" />
                </div>
              </div>
              <div>
                <label className="form-label">Clinical Notes</label>
                <textarea rows={2} name="notes" value={maternal.notes} onChange={handleMaternalChange} className="form-control" />
              </div>
            </div>
          </form>
        </div>

        <div style={{ padding: "20px 24px", borderTop: "1px solid var(--border-color)", background: "rgba(0,0,0,0.1)", display: "flex", justifyContent: "flex-end", gap: "12px" }}>
          <button onClick={onClose} className="btn btn-secondary">Cancel</button>
          <button type="submit" form="delivery-form" disabled={loading} className="btn btn-success">
            {loading ? "Saving..." : "Save Delivery Outcome(s)"}
          </button>
        </div>
      </div>
    </div>
  );
}
