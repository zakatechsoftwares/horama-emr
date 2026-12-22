"use client";
import { ImmunisationPanel } from "@/components/ImmunisationPanel";
import { GrowthResult } from "@/components/ChildGrowthFields";
import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBanner } from "@/components/DebtBadge";
import { NursePrescribeModal } from "@/components/NursePrescribeModal";
import { SearchableSelect } from "@/components/SearchableSelect";
import { weightForLengthZ, AGE_BAND_LABELS, PEWS_OPTIONS, ageBand, ageParts, calculatePews, formatAge, isPaediatric, muacStatus, vitalFlags, vitalRangesForAge } from "@emr/shared";
import { MeowsPanel, useMeowsStatus } from "@/components/MeowsPanel";

interface VFieldProps {
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  unit?: string;
  placeholder?: string;
  required?: boolean;
  /** Outside the normal range for the patient's age. */
  flag?: "LOW" | "HIGH";
  /** Normal range shown under the field, e.g. "Normal 95–140". */
  hint?: string;
}

const VField = ({ label, value, onChange, unit, placeholder, required, flag, hint }: VFieldProps) => (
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
      style={flag ? { borderColor: "var(--red-400)" } : undefined}
    />
    {(flag || hint) && (
      <div style={{ fontSize: "0.7rem", marginTop: 3, color: flag ? "var(--red-400)" : "var(--text-muted)", fontWeight: flag ? 600 : 400 }}>
        {flag === "HIGH" ? "↑ High. " : flag === "LOW" ? "↓ Low. " : ""}{hint}
      </div>
    )}
  </div>
);

const PEWS_LEVEL_COLOR = { ROUTINE: "var(--green-400)", WATCH: "var(--amber-400)", INFORM_DOCTOR: "#fb923c", URGENT: "var(--red-400)" } as const;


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
    headCircumference: "", muac: "",
  });
  // Paediatric Early Warning Score observations (children under 16).
  const [pews, setPews] = useState({ behaviour: "", skinColour: "", capillaryRefill: "", respiratoryEffort: "", oxygen: "" });
  // MEOWS consciousness (AVPU) for women who are pregnant or up to 42 days after birth.
  const [avpu, setAvpu] = useState("");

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
        headCircumference: vs?.headCircumference != null ? String(vs.headCircumference) : "",
        muac: vs?.muac != null ? String(vs.muac) : "",
      });
      if (vs?.avpu) setAvpu(vs.avpu);
      if (vs?.pews) {
        setPews({
          behaviour: vs.pews.behaviour || "", skinColour: vs.pews.skinColour || "", capillaryRefill: vs.pews.capillaryRefill || "",
          respiratoryEffort: vs.pews.respiratoryEffort || "", oxygen: vs.pews.oxygen || "",
        });
      }
    }
  }, [visit]);

  const set = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  const bmi = form.weight && form.height
    ? (parseFloat(form.weight) / (parseFloat(form.height) / 100) ** 2).toFixed(1)
    : "";

  const dob = visit?.patient?.dob ?? null;
  const age = ageParts(dob);
  const isUnder10 = !!age && age.years < 10;
  const isChild = isPaediatric(dob);
  const band = ageBand(dob);
  const needsHeadCirc = isChild && !!age && age.totalMonths < 24;
  const showMuac = isChild && !!age && age.totalMonths >= 6 && age.totalMonths < 60;
  const ranges = vitalRangesForAge(dob);
  const n = (v: string) => (v === "" || isNaN(Number(v)) ? null : Number(v));
  const flags = vitalFlags(
    { temperature: n(form.temperature), pulseRate: n(form.pulseRate), respiratoryRate: n(form.respiratoryRate), bloodPressureSystolic: n(form.bloodPressureSystolic), spo2: n(form.spo2), muac: n(form.muac) },
    dob
  );
  const pewsResult = isChild ? calculatePews(pews, { pulseRate: n(form.pulseRate), respiratoryRate: n(form.respiratoryRate) }, dob) : null;
  const muacInfo = showMuac ? muacStatus(n(form.muac)) : null;
  const meowsStatus = useMeowsStatus(visit?.patientId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pewsResult && !pewsResult.complete) {
      setError("Complete all the PEWS observations for this child before saving.");
      return;
    }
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
        ...(isChild ? { pews } : {}),
        ...(meowsStatus.eligible && avpu ? { avpu } : {}),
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

            {isChild && band && (
              <div style={{ marginBottom: 16, padding: "10px 14px", borderRadius: "var(--radius-md)", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.25)", fontSize: "0.82rem" }}>
                🧒 <strong>Child — {formatAge(dob, { estimated: visit?.patient?.dobEstimated })}</strong> ({AGE_BAND_LABELS[band]}). Normal ranges for this age are shown under each reading; weight, heart rate, breathing rate{needsHeadCirc ? ", head circumference" : ""} and the PEWS observations are required.
              </div>
            )}

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
              <VField label="Temperature" value={form.temperature} onChange={set("temperature")} unit="°C" placeholder="36.5" required flag={flags.temperature} hint={flags.temperature ? `Normal ${ranges.temperature.min}–${ranges.temperature.max}` : undefined} />
              <VField label="Systolic BP" value={form.bloodPressureSystolic} onChange={set("bloodPressureSystolic")} unit="mmHg" placeholder={isChild ? String(ranges.systolicBp.max) : "120"} required={!isUnder10} flag={flags.bloodPressureSystolic} hint={isChild || flags.bloodPressureSystolic ? `Normal ${ranges.systolicBp.min}–${ranges.systolicBp.max}` : undefined} />
              <VField label="Diastolic BP" value={form.bloodPressureDiastolic} onChange={set("bloodPressureDiastolic")} unit="mmHg" placeholder="80" required={!isUnder10} />
              <VField label="Pulse Rate" value={form.pulseRate} onChange={set("pulseRate")} unit="bpm" placeholder={isChild ? "" : "72"} required={isChild} flag={flags.pulseRate} hint={isChild || flags.pulseRate ? `Normal ${ranges.heartRate.min}–${ranges.heartRate.max}` : undefined} />
              <VField label="Respiratory Rate" value={form.respiratoryRate} onChange={set("respiratoryRate")} unit="/min" placeholder={isChild ? "" : "16"} required={isChild} flag={flags.respiratoryRate} hint={isChild || flags.respiratoryRate ? `Normal ${ranges.respiratoryRate.min}–${ranges.respiratoryRate.max}` : undefined} />
              <VField label="SpO₂" value={form.spo2} onChange={set("spo2")} unit="%" placeholder="98" flag={flags.spo2} hint={flags.spo2 ? `Normal ≥ ${ranges.spo2Min}` : undefined} />
              <VField label="Weight" value={form.weight} onChange={set("weight")} unit="kg" placeholder={isChild ? "e.g. 12.4" : "70"} required hint={isChild ? "Used for drug doses — weigh today" : undefined} />
              <VField label={age && age.totalMonths < 24 ? "Length" : "Height"} value={form.height} onChange={set("height")} unit="cm" placeholder={isChild ? "" : "170"} required />
              {needsHeadCirc && (
                <VField label="Head Circumference" value={form.headCircumference} onChange={set("headCircumference")} unit="cm" required />
              )}
              {showMuac && (
                <div>
                  <VField label="MUAC" value={form.muac} onChange={set("muac")} unit="cm" placeholder="e.g. 13.5" flag={flags.muac} />
                  {muacInfo && (
                    <div style={{ fontSize: "0.7rem", marginTop: 2, fontWeight: 600, color: muacInfo.level === "SAM" ? "var(--red-400)" : muacInfo.level === "MAM" ? "var(--amber-400)" : "var(--green-400)" }}>
                      {muacInfo.label}
                    </div>
                  )}
                </div>
              )}
              {isChild && weightForLengthZ(n(form.weight), n(form.height), visit?.patient?.gender, dob) && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <GrowthResult weight={n(form.weight)} height={n(form.height)} muac={null} sex={visit?.patient?.gender} dob={dob} />
                </div>
              )}
              <div>
                <label className="form-label">BMI <span style={{ color: "var(--text-muted)", fontWeight: 400, textTransform: "none" }}>kg/m²</span></label>
                <input className="form-control" value={bmi} readOnly placeholder="Auto-calculated" style={{ opacity: 0.7 }} />
              </div>
              <VField label="Pain Score" value={form.painScore} onChange={set("painScore")} unit="/10" placeholder="0–10" />
              <VField label="GCS" value={form.gcs} onChange={set("gcs")} unit="/15" placeholder="15" />
              <VField label="Blood Glucose" value={form.bloodGlucose} onChange={set("bloodGlucose")} unit="mmol/L" placeholder="5.5" />
            </div>

            {/* Modified Early Obstetric Warning Score (pregnant or up to 42 days postnatal) */}
            <MeowsPanel status={meowsStatus} avpu={avpu} onAvpu={setAvpu}
              values={{ respiratoryRate: form.respiratoryRate, spo2: form.spo2, temperature: form.temperature, bloodPressureSystolic: form.bloodPressureSystolic, bloodPressureDiastolic: form.bloodPressureDiastolic, pulseRate: form.pulseRate, painScore: form.painScore }} />

            {/* Paediatric Early Warning Score (children under 16) */}
            {isChild && pewsResult && (
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--border-color)" }}>
                <h4 style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--teal-400)", marginBottom: 4 }}>🧒 Paediatric Early Warning Score (PEWS)</h4>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 12 }}>
                  Heart and breathing rates above are scored automatically against the normal range for this child&apos;s age.
                </div>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
                  {([
                    ["behaviour", "Behaviour"],
                    ["skinColour", "Skin colour"],
                    ["capillaryRefill", "Capillary refill"],
                    ["respiratoryEffort", "Breathing effort"],
                    ["oxygen", "Oxygen"],
                  ] as const).map(([key, label]) => (
                    <div key={key}>
                      <label className="form-label">{label} <span style={{ color: "var(--red-400)" }}>*</span></label>
                      <select className="form-control" value={pews[key]} onChange={(e) => setPews((p) => ({ ...p, [key]: e.target.value }))} required>
                        <option value="">Select…</option>
                        {PEWS_OPTIONS[key].map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                  <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", padding: "8px 14px", borderRadius: "var(--radius-md)", border: `1px solid ${PEWS_LEVEL_COLOR[pewsResult.level]}` }}>
                    <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase" }}>PEWS</div>
                    <div style={{ fontSize: "1.5rem", fontWeight: 800, color: PEWS_LEVEL_COLOR[pewsResult.level] }}>
                      {pewsResult.complete ? pewsResult.total : "—"}<span style={{ fontSize: "0.8rem", fontWeight: 600 }}> / 9</span>
                    </div>
                    <div style={{ fontSize: "0.72rem", color: PEWS_LEVEL_COLOR[pewsResult.level], fontWeight: 600 }}>
                      {pewsResult.complete ? pewsResult.advice : "Complete all observations"}
                    </div>
                  </div>
                </div>
              </div>
            )}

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

        {/* Immunisations — children under 16: the nurse checks and records vaccines at
            this visit (saved straight away, separate from the vitals). */}
        {isChild && visit?.patientId && (
          <div className="glass animate-fade-up" style={{ padding: 28, maxWidth: 800, marginTop: 20 }}>
            <h4 style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--teal-400)", margin: "0 0 4px" }}>💉 Immunisations (NPI schedule)</h4>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 12 }}>
              Check the child&apos;s card: record vaccines given today (batch number required) and any given elsewhere. Each record saves immediately and can be corrected for 24 hours; after that it is permanent.
            </div>
            <ImmunisationPanel patientId={visit.patientId} canRecord />
          </div>
        )}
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
