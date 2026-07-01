"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { recordDelivery } from "@/lib/api/labour";

export default function LabourDeliveryModal({ labourId, patientId, motherLastName, onClose, onSuccess }: { labourId: string, patientId: string, motherLastName: string, onClose: () => void, onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [formData, setFormData] = useState({
    deliveryDatetime: new Date().toISOString().slice(0, 16),
    modeOfDelivery: "SVD",
    indication: "",
    secondStageDurationMin: "",
    thirdStageManagement: "Active management of third stage of labour",
    placentaDeliveryTime: "",
    bloodLossMl: "",
    perineum: "Intact",
    complications: "",
    
    // Baby Details
    babySex: "Male",
    babyBirthWeightG: "",
    babyApgar1Min: "",
    babyApgar5Min: "",
    babyApgar10Min: "",
    babyResuscitation: false,
    babyOutcome: "Alive and well",

    // Postnatal
    immediatePostnatalBp: "",
    immediatePostnatalPulse: "",
    notes: "",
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
      const payload: any = { ...formData, labourRecordId: labourId, patientId, motherLastName };
      payload.deliveryDatetime = new Date(payload.deliveryDatetime).toISOString();
      if (payload.placentaDeliveryTime) {
        payload.placentaDeliveryTime = new Date(payload.placentaDeliveryTime).toISOString();
      } else {
        payload.placentaDeliveryTime = null;
      }

      const numFields = [
        "secondStageDurationMin", "bloodLossMl", "babyBirthWeightG",
        "babyApgar1Min", "babyApgar5Min", "babyApgar10Min", "immediatePostnatalPulse"
      ];
      
      numFields.forEach(f => {
        if (payload[f] === "") payload[f] = null;
        else payload[f] = Number(payload[f]);
      });

      await recordDelivery(payload);
      onSuccess();
    } catch (err: any) {
      setError(err.message || "Failed to record delivery");
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-center p-6 border-b">
          <h2 className="text-xl font-bold text-gray-800">Record Delivery Outcome</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700">
            <X size={24} />
          </button>
        </div>

        <div className="overflow-y-auto p-6 flex-1">
          {error && <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
          
          <form id="delivery-form" onSubmit={handleSubmit} className="space-y-6">
            
            <div className="bg-blue-50/50 p-4 rounded-lg border border-blue-100 space-y-4">
              <h3 className="font-semibold text-blue-800">Maternal & Delivery Details</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Time of Delivery</label>
                  <input type="datetime-local" name="deliveryDatetime" value={formData.deliveryDatetime} onChange={handleChange} required className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Mode of Delivery</label>
                  <select name="modeOfDelivery" value={formData.modeOfDelivery} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="SVD">Spontaneous Vaginal Delivery (SVD)</option>
                    <option value="Assisted Vaginal Delivery">Assisted Vaginal Delivery</option>
                    <option value="Cesarean Section">Cesarean Section</option>
                  </select>
                </div>
              </div>
              
              {formData.modeOfDelivery !== "SVD" && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Indication</label>
                  <input type="text" name="indication" value={formData.indication} onChange={handleChange} required className="w-full border rounded-md p-2" />
                </div>
              )}

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">2nd Stage Duration (min)</label>
                  <input type="number" name="secondStageDurationMin" value={formData.secondStageDurationMin} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Estimated Blood Loss (mL)</label>
                  <input type="number" name="bloodLossMl" value={formData.bloodLossMl} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Perineum</label>
                  <select name="perineum" value={formData.perineum} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="Intact">Intact</option>
                    <option value="1st Degree Tear">1st Degree Tear</option>
                    <option value="2nd Degree Tear">2nd Degree Tear</option>
                    <option value="3rd Degree Tear">3rd Degree Tear</option>
                    <option value="4th Degree Tear">4th Degree Tear</option>
                    <option value="Episiotomy">Episiotomy</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Time of Placenta Delivery</label>
                  <input type="datetime-local" name="placentaDeliveryTime" value={formData.placentaDeliveryTime} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">3rd Stage Management</label>
                  <input type="text" name="thirdStageManagement" value={formData.thirdStageManagement} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Maternal Complications</label>
                <input type="text" name="complications" value={formData.complications} onChange={handleChange} className="w-full border rounded-md p-2" />
              </div>
            </div>

            <div className="bg-pink-50/50 p-4 rounded-lg border border-pink-100 space-y-4">
              <h3 className="font-semibold text-pink-800">Neonatal Details</h3>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Sex</label>
                  <select name="babySex" value={formData.babySex} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Ambiguous">Ambiguous</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Birth Weight (g)</label>
                  <input type="number" name="babyBirthWeightG" value={formData.babyBirthWeightG} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Outcome</label>
                  <select name="babyOutcome" value={formData.babyOutcome} onChange={handleChange} className="w-full border rounded-md p-2">
                    <option value="Alive and well">Alive and well</option>
                    <option value="NICU Admission">NICU Admission</option>
                    <option value="Stillbirth (Fresh)">Stillbirth (Fresh)</option>
                    <option value="Stillbirth (Macerated)">Stillbirth (Macerated)</option>
                    <option value="Early Neonatal Death">Early Neonatal Death</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">APGAR 1 min</label>
                  <input type="number" name="babyApgar1Min" value={formData.babyApgar1Min} onChange={handleChange} min={0} max={10} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">APGAR 5 min</label>
                  <input type="number" name="babyApgar5Min" value={formData.babyApgar5Min} onChange={handleChange} min={0} max={10} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">APGAR 10 min</label>
                  <input type="number" name="babyApgar10Min" value={formData.babyApgar10Min} onChange={handleChange} min={0} max={10} className="w-full border rounded-md p-2" />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input type="checkbox" id="babyResuscitation" name="babyResuscitation" checked={formData.babyResuscitation} onChange={handleChange} className="w-4 h-4 text-pink-600 rounded" />
                <label htmlFor="babyResuscitation" className="text-sm font-medium text-gray-700">Resuscitation Required</label>
              </div>
            </div>

            <div className="bg-gray-50 p-4 rounded-lg border border-gray-200 space-y-4">
              <h3 className="font-semibold text-gray-800">Immediate Postnatal Checks (First 2 hours)</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Blood Pressure (mmHg)</label>
                  <input type="text" placeholder="e.g. 120/80" name="immediatePostnatalBp" value={formData.immediatePostnatalBp} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Pulse (bpm)</label>
                  <input type="number" name="immediatePostnatalPulse" value={formData.immediatePostnatalPulse} onChange={handleChange} className="w-full border rounded-md p-2" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Clinical Notes</label>
                <textarea rows={2} name="notes" value={formData.notes} onChange={handleChange} className="w-full border rounded-md p-2" />
              </div>
            </div>

          </form>
        </div>

        <div className="p-6 border-t bg-gray-50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 border rounded-md hover:bg-gray-100 transition">Cancel</button>
          <button type="submit" form="delivery-form" disabled={loading} className="px-6 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition font-medium disabled:opacity-50">
            {loading ? "Saving..." : "Save Delivery Outcome"}
          </button>
        </div>
      </div>
    </div>
  );
}
