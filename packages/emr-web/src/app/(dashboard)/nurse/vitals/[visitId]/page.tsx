"use client";
import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBanner } from "@/components/DebtBadge";
import { NursePrescribeModal } from "@/components/NursePrescribeModal";
import { SearchableSelect } from "@/components/SearchableSelect";

interface VFieldProps {
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  unit?: string;
  placeholder?: string;
  required?: boolean;
}

const VField = ({ label, value, onChange, unit, placeholder, required }: VFieldProps) => (
  <div>
    <label className="form-label">
      {label} {required && <span style={{ color: "var(--red-400)", marginLeft: 2 }}>*</span>}
      {unit && (
        <span style={{ color: "var(--text-muted)", marginLeft: 4, fontWeight: 400, textTransform: "none" }}>
          {unit}
        </span>
      )}
    </label>
    <input
      type="number"
      step="any"
      className="form-control"
      value={value}
      onChange={onChange}
      placeholder={placeholder || "—"}
      required={required}
    />
  </div>
);


export default function RecordVitalsPage() {
  const { visitId } = useParams<{ visitId: string }>();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPrescribe, setShowPrescribe] = useState(false);
  const [form, setForm] = useState({
    temperature: "", bloodPressureSystolic: "", bloodPressureDiastolic: "",
    pulseRate: "", respiratoryRate: "", spo2: "", weight: "", height: "",
    painScore: "", gcs: "", bloodGlucose: "", notes: "", doctorId: "",
    urinalysis: "", urinalysisProtein: "", urinalysisGlucose: "",
  });

  const { data: visit } = useQuery({
    queryKey: ["visit", visitId],
    queryFn: () => api.get(`/visits?date=${new Date().toISOString().split("T")[0]}`).then((r) => r.data.find((v: any) => v.id === visitId)),
  });

  const { data: doctors = [] } = useQuery({
    queryKey: ["doctors"],
    queryFn: () => api.get("/users?role=DOCTOR").then((r) => r.data),
  });

  useEffect(() => {
    if (visit) {
      const vs = visit.vitalSigns;
      setForm({
        temperature: vs?.temperature != null ? String(vs.temperature) : "",
        bloodPressureSystolic: vs?.bloodPressureSystolic != null ? String(vs.bloodPressureSystolic) : "",
        bloodPressureDiastolic: vs?.bloodPressureDiastolic != null ? String(vs.bloodPressureDiastolic) : "",
        pulseRate: vs?.pulseRate != null ? String(vs.pulseRate) : "",
        respiratoryRate: vs?.respiratoryRate != null ? String(vs.respiratoryRate) : "",
        spo2: vs?.spo2 != null ? String(vs.spo2) : "",
        weight: vs?.weight != null ? String(vs.weight) : "",
        height: vs?.height != null ? String(vs.height) : "",
        painScore: vs?.painScore != null ? String(vs.painScore) : "",
        gcs: vs?.gcs != null ? String(vs.gcs) : "",
        bloodGlucose: vs?.bloodGlucose != null ? String(vs.bloodGlucose) : "",
        notes: vs?.notes || "",
        doctorId: visit.doctorId || visit.doctor?.id || "",
        urinalysis: vs?.urinalysis || "",
        urinalysisProtein: vs?.urinalysisProtein || "",
        urinalysisGlucose: vs?.urinalysisGlucose || "",
      });
    }
  }, [visit]);

  const set = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  const bmi = form.weight && form.height
    ? (parseFloat(form.weight) / (parseFloat(form.height) / 100) ** 2).toFixed(1)
    : "";

  let isUnder10 = false;
  if (visit?.patient?.dob) {
    const ageInYears = (Date.now() - new Date(visit.patient.dob).getTime()) / (1000 * 60 * 60 * 24 * 365.25);
    if (ageInYears < 10) isUnder10 = true;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const vitalsPayload = Object.fromEntries(
        Object.entries(form).map(([k, v]) => {
          if (k === "notes" || k === "doctorId" || k === "urinalysis" || k === "urinalysisProtein" || k === "urinalysisGlucose") return [k, v === "" ? undefined : v];
          return [k, v === "" ? undefined : isNaN(Number(v)) ? v : Number(v)];
        })
      );
      delete vitalsPayload.doctorId;

      await api.post("/vitals", {
        visitId,
        ...vitalsPayload,
      });

      await api.patch(`/visits/${visitId}`, {
        status: "WAITING_DOCTOR",
        doctorId: form.doctorId,
      });

      router.push("/nurse");
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save vitals");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <TopBar title="Record Vitals" subtitle={visit ? `Patient: ${(visit.patient ? visit.patient.firstName + ' ' + visit.patient.lastName : '')} • ${visit.patient?.hospitalNumber}` : ""} />
      <div className="page-content">
        <DebtBanner patientId={visit?.patientId} />
        <form onSubmit={handleSubmit}>
          <div className="glass animate-fade-up" style={{ padding: 28, maxWidth: 800 }}>

            {error && (
              <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 20, fontSize: "0.875rem" }}>
                ⚠️ {error}
              </div>
            )}

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
              <VField label="Temperature" value={form.temperature} onChange={set("temperature")} unit="°C" placeholder="36.5" required />
              <VField label="Systolic BP" value={form.bloodPressureSystolic} onChange={set("bloodPressureSystolic")} unit="mmHg" placeholder="120" required={!isUnder10} />
              <VField label="Diastolic BP" value={form.bloodPressureDiastolic} onChange={set("bloodPressureDiastolic")} unit="mmHg" placeholder="80" required={!isUnder10} />
              <VField label="Pulse Rate" value={form.pulseRate} onChange={set("pulseRate")} unit="bpm" placeholder="72" />
              <VField label="Respiratory Rate" value={form.respiratoryRate} onChange={set("respiratoryRate")} unit="/min" placeholder="16" />
              <VField label="SpO₂" value={form.spo2} onChange={set("spo2")} unit="%" placeholder="98" />
              <VField label="Weight" value={form.weight} onChange={set("weight")} unit="kg" placeholder="70" required />
              <VField label="Height" value={form.height} onChange={set("height")} unit="cm" placeholder="170" required />
              <div>
                <label className="form-label">BMI <span style={{ color: "var(--text-muted)", fontWeight: 400, textTransform: "none" }}>kg/m²</span></label>
                <input className="form-control" value={bmi} readOnly placeholder="Auto-calculated" style={{ opacity: 0.7 }} />
              </div>
              <VField label="Pain Score" value={form.painScore} onChange={set("painScore")} unit="/10" placeholder="0–10" />
              <VField label="GCS" value={form.gcs} onChange={set("gcs")} unit="/15" placeholder="15" />
              <VField label="Blood Glucose" value={form.bloodGlucose} onChange={set("bloodGlucose")} unit="mmol/L" placeholder="5.5" />
            </div>

            {/* Urinalysis Section */}
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--border-color)" }}>
              <h4 style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--teal-400)", marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
                🧪 Point-of-Care Urinalysis (Dipstick Test)
              </h4>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: 16 }}>
                <div>
                  <label className="form-label">Urinalysis Protein</label>
                  <SearchableSelect className="form-control" value={form.urinalysisProtein} onChange={set("urinalysisProtein")}>
                    <option value="">Select Protein...</option>
                    <option value="Nil">Nil / Negative</option>
                    <option value="Trace">Trace</option>
                    <option value="1+">1+ (+0.3 g/L)</option>
                    <option value="2+">2+ (+1.0 g/L)</option>
                    <option value="3+">3+ (+3.0 g/L)</option>
                    <option value="4+">4+ (&gt;10 g/L)</option>
                  </SearchableSelect>
                </div>

                <div>
                  <label className="form-label">Urinalysis Glucose</label>
                  <SearchableSelect className="form-control" value={form.urinalysisGlucose} onChange={set("urinalysisGlucose")}>
                    <option value="">Select Glucose...</option>
                    <option value="Nil">Nil / Negative</option>
                    <option value="Trace">Trace</option>
                    <option value="1+">1+ (+5 mmol/L)</option>
                    <option value="2+">2+ (+15 mmol/L)</option>
                    <option value="3+">3+ (+30 mmol/L)</option>
                    <option value="4+">4+ (+60 mmol/L)</option>
                  </SearchableSelect>
                </div>

                <div>
                  <label className="form-label">Urinalysis Remarks / Additional Findings</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Nitrates: Negative, Leukocytes: Trace, Ketones: Nil"
                    value={form.urinalysis}
                    onChange={set("urinalysis")}
                  />
                </div>
              </div>
            </div>

            <div style={{ marginTop: 16 }}>
              <label className="form-label">Assign to Doctor *</label>
              <SearchableSelect className="form-control" value={form.doctorId} onChange={set("doctorId")} required>
                <option value="">Select doctor...</option>
                {doctors.map((d: any) => (
                  <option key={d.id} value={d.id}>Dr. {d.firstName} {d.lastName}</option>
                ))}
              </SearchableSelect>
            </div>

            <div style={{ marginTop: 16 }}>
              <label className="form-label">Nurse Notes</label>
              <textarea className="form-control" value={form.notes} onChange={set("notes")} rows={3} placeholder="Any observations..." />
            </div>

            <div style={{ marginTop: 24, display: "flex", gap: 12 }}>
              <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
                {loading ? "Saving..." : "✅ Save Vitals & Send to Doctor Queue"}
              </button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => setShowPrescribe(true)}>
                💊 Prescribe Consumables
              </button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => router.back()}>Cancel</button>
            </div>
          </div>
        </form>
      </div>
      
      {showPrescribe && visit && (
        <NursePrescribeModal
          visitId={visitId}
          patientId={visit.patientId}
          onClose={() => setShowPrescribe(false)}
          onSuccess={() => {
            setShowPrescribe(false);
            alert("Prescription added successfully!");
          }}
        />
      )}
    </>
  );
}
