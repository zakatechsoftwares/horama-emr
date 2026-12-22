"use client";
import { useState, useEffect, Fragment } from "react";
import { IvRateHistory } from "@/components/IvRateHistory";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { LatestDiagnosis, LatestPlan } from "@/components/LatestDiagnosis";
import { FetalHeartSoundsField } from "@/components/FetalHeartSoundsField";
import { PewsFields, emptyPews, pewsColor, type PewsValue } from "@/components/PewsFields";
import { ChildGrowthFields, GrowthResult, emptyGrowth, type GrowthValue } from "@/components/ChildGrowthFields";
import { MeowsBadge, MeowsPanel, useMeowsStatus } from "@/components/MeowsPanel";
import { calculateMeows } from "@emr/shared";
import { AGE_BAND_LABELS, ageBand, calculatePews, formatAge, isPaediatric, vitalFlags, vitalRangesForAge } from "@emr/shared";

export default function NurseChartingPage() {
  const params = useParams();
  const router = useRouter();
  const admissionId = params.id as string;

  const [activeTab, setActiveTab] = useState("vitals");
  const [expandedMar, setExpandedMar] = useState<Record<string, boolean>>({});

  // Vitals form state
  const [vForm, setVForm] = useState({
    temperature: "", bloodPressureSystolic: "", bloodPressureDiastolic: "",
    pulseRate: "", respiratoryRate: "", spo2: "", painScore: "", gcs: "", bloodGlucose: "",
    oralFluid: "", ivFluid: "", urineOutput: "", drainOutput: "", bowels: "", fetalHeartRate: "", notes: ""
  });
  const [savingVitals, setSavingVitals] = useState(false);
  const [pews, setPews] = useState<PewsValue>(emptyPews());
  const [avpu, setAvpu] = useState("");
  const [growth, setGrowth] = useState<GrowthValue>(emptyGrowth());
  const [ivForm, setIvForm] = useState<Record<string, { dropsPerMinute: string; volumeMl: string; notes: string }>>({});

  // Fetch admission
  const { data: admission } = useQuery({
    queryKey: ["admission", admissionId],
    queryFn: () => api.get(`/admissions`).then(r => r.data.find((a: any) => a.id === admissionId)),
  });

  // Fetch vitals
  const { data: vitals = [], refetch: refetchVitals } = useQuery({
    queryKey: ["vitals", admissionId],
    queryFn: () => api.get(`/inpatient/admissions/${admissionId}/vitals`).then(r => r.data),
  });

  // Fetch prescriptions
  const { data: prescriptions = [], refetch: refetchPrescriptions } = useQuery({
    queryKey: ["prescriptions", admissionId],
    queryFn: () => api.get(`/inpatient/admissions/${admissionId}/prescriptions`).then(r => r.data),
  });
  const ivFluidLines = prescriptions.flatMap((rx: any) => rx.lines.filter((l: any) => l.drugItem?.form === "IV_FLUID"));

  // Children (under 16): ranges for their age, and PEWS whenever heart or breathing rate is charted.
  const childDob = admission?.patient?.dob ?? null;
  const isChild = isPaediatric(childDob);
  const meowsStatus = useMeowsStatus(admission?.patientId ?? admission?.patient?.id);
  const ranges = vitalRangesForAge(childDob);
  const num = (v: string) => (v === "" || isNaN(Number(v)) ? null : Number(v));
  const flags = vitalFlags({ temperature: num(vForm.temperature), pulseRate: num(vForm.pulseRate), respiratoryRate: num(vForm.respiratoryRate), bloodPressureSystolic: num(vForm.bloodPressureSystolic), spo2: num(vForm.spo2) }, childDob);
  const needsPews = isChild && (vForm.pulseRate !== "" || vForm.respiratoryRate !== "");
  const pewsResult = calculatePews(pews, { pulseRate: num(vForm.pulseRate), respiratoryRate: num(vForm.respiratoryRate) }, childDob);
  const hint = (k: keyof typeof flags, r: { min: number; max: number }) =>
    isChild || flags[k] ? (
      <div style={{ fontSize: "0.68rem", marginTop: 2, color: flags[k] ? "var(--red-400)" : "var(--text-muted)", fontWeight: flags[k] ? 600 : 400 }}>
        {flags[k] === "HIGH" ? "↑ " : flags[k] === "LOW" ? "↓ " : ""}normal {r.min}–{r.max}
      </div>
    ) : null;
  const flagStyle = (k: keyof typeof flags) => (flags[k] ? { borderColor: "var(--red-400)" } : undefined);

  const submitVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (needsPews && !pewsResult.complete) {
      toast.error("Complete all the PEWS observations for this child before saving.");
      return;
    }
    setSavingVitals(true);
    try {
      const payload: any = {};
      const stringFields = ["notes", "bowels", "fetalHeartRate"];
      for (const [k, v] of Object.entries(vForm)) {
        if (v !== "") payload[k] = stringFields.includes(k) ? v : Number(v);
      }
      if (needsPews) payload.pews = pews;
      if (isChild) for (const [k, v] of Object.entries(growth)) if (v !== "") payload[k] = Number(v);
      if (meowsStatus.eligible && avpu) payload.avpu = avpu;
      const meowsNow = meowsStatus.eligible ? calculateMeows({ ...vForm, avpu }) : null;
      const saved = await api.post(`/inpatient/admissions/${admissionId}/vitals`, payload);
      if (saved.data?.pewsScore != null && saved.data.pewsScore >= 5) {
        toast.error(`PEWS ${saved.data.pewsScore}: urgent medical review — the doctors have been alerted.`, { duration: 8000 });
      }
      if (meowsNow?.triggered) {
        toast.error("MEOWS trigger: urgent obstetric review — the doctors have been alerted.", { duration: 8000 });
      }
      setPews(emptyPews());
      setAvpu("");
      setGrowth(emptyGrowth());
      refetchVitals();
      setVForm({
        temperature: "", bloodPressureSystolic: "", bloodPressureDiastolic: "",
        pulseRate: "", respiratoryRate: "", spo2: "", painScore: "", gcs: "", bloodGlucose: "",
        oralFluid: "", ivFluid: "", urineOutput: "", drainOutput: "", bowels: "", fetalHeartRate: "", notes: ""
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to save vitals");
    } finally {
      setSavingVitals(false);
    }
  };

  const administerDose = async (lineId: string) => {
    try {
      await api.post(`/inpatient/mar/${lineId}`, { status: "GIVEN" });
      refetchPrescriptions();
      toast.success("Dose recorded successfully");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record dose");
    }
  };

  const handleAddComment = async (lineId: string) => {
    const comment = prompt("Enter your comment or report a reaction:");
    if (!comment) return;
    try {
      await api.patch(`/inpatient/admissions/${admissionId}/prescriptions/lines/${lineId}`, { action: "ADD_COMMENT", comment });
      refetchPrescriptions();
    } catch (err) {
      toast.error("Failed to add comment");
    }
  };

  const getIvForm = (lineId: string) => ivForm[lineId] || { dropsPerMinute: "", volumeMl: "", notes: "" };

  const startIvFluid = async (lineId: string) => {
    const f = getIvForm(lineId);
    try {
      await api.post(`/inpatient/admissions/${admissionId}/iv-fluids/${lineId}`, {
        dropsPerMinute: f.dropsPerMinute || undefined,
        volumeMl: f.volumeMl || undefined,
        notes: f.notes || undefined,
      });
      setIvForm((p) => ({ ...p, [lineId]: { dropsPerMinute: "", volumeMl: "", notes: "" } }));
      refetchPrescriptions();
      toast.success("IV fluid started");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to start IV fluid");
    }
  };

  const adjustIvRate = async (administrationId: string) => {
    const rate = prompt("New rate (drops per minute):");
    if (!rate) return;
    const reason = prompt("Reason for the change (optional):") || undefined;
    try {
      await api.patch(`/inpatient/iv-fluids/${administrationId}`, { dropsPerMinute: rate, reason });
      toast.success("Rate change recorded");
      refetchPrescriptions();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update rate");
    }
  };

  const stopIvFluid = async (administrationId: string) => {
    if (!confirm("Mark this IV fluid as finished/stopped?")) return;
    const notes = prompt("Note (optional) — e.g. completed, stopped early, reaction:") || undefined;
    try {
      await api.patch(`/inpatient/iv-fluids/${administrationId}`, { stop: true, notes });
      refetchPrescriptions();
      toast.success("IV fluid stopped");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to stop IV fluid");
    }
  };

  if (!admission) return <div className="page-content">Loading chart...</div>;

  return (
    <>
      <TopBar title="Inpatient Charting" subtitle={`Patient: ${(admission.patient ? admission.patient.firstName + ' ' + admission.patient.lastName : '')} | Ward: ${admission.bed?.ward?.name} (Bed ${admission.bed?.bedNo})`} />
      
      <div className="page-content">
        <div style={{ display: "flex", gap: 10, marginBottom: 20, position: "sticky", top: 64, zIndex: 10, background: "var(--navy-900)", padding: "10px 0", borderBottom: "1px solid var(--border-color)" }}>
          <button className={`btn ${activeTab === "vitals" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("vitals")}>
            Vitals & I/O
          </button>
          <button className={`btn ${activeTab === "mar" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("mar")}>
            Medications (MAR)
          </button>
          <button className={`btn ${activeTab === "ivfluids" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("ivfluids")}>
            IV Fluids
          </button>
          <button className={`btn ${activeTab === "plan" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("plan")}>
            Doctor&apos;s Plan
          </button>
          {childDob && (Date.now() - new Date(childDob).getTime()) / 86400000 < 90 && (
            <a className="btn btn-secondary" href={`/nurse/scbu/${admissionId}`} style={{ borderColor: "var(--teal-400)" }}>
              🍼 Newborn chart
            </a>
          )}
          <a className="btn btn-secondary" href={`/nurse/icu/${admissionId}`}>
            🫁 ICU / HDU chart
          </a>
        </div>

        {/* Doctor's latest diagnosis and management plan, so the nurse charting
            against this admission can see what the doctor wants done. */}
        {activeTab === "plan" && (
          <div className="glass animate-fade-up max-md:!grid-cols-1" style={{ padding: 20, display: "grid", gridTemplateColumns: "1fr 2fr", gap: 24 }}>
            <div>
              <h3 style={{ margin: "0 0 16px 0", fontSize: "1.1rem" }}>Doctor&apos;s Diagnosis</h3>
              <div style={{ fontSize: "0.9rem" }}>
                <LatestDiagnosis latest={admission.latestDiagnosis} fallback={admission.admissionDiagnosis} />
              </div>
            </div>
            <div>
              <h3 style={{ margin: "0 0 16px 0", fontSize: "1.1rem" }}>Management Plan</h3>
              <div style={{ fontSize: "0.9rem" }}>
                <LatestPlan latest={admission.latestPlan} />
              </div>
            </div>
          </div>
        )}

        {activeTab === "vitals" && (
          <>
            <div className="max-lg:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "350px 1fr", gap: 24 }}>
            <div className="glass animate-fade-up" style={{ padding: 20, display: "flex", flexDirection: "column" }}>
              <h3 style={{ margin: "0 0 16px 0", fontSize: "1.1rem" }}>Record New Entry</h3>
              {isChild && ageBand(childDob) && (
                <div style={{ marginBottom: 12, padding: "8px 12px", borderRadius: "var(--radius-md)", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.25)", fontSize: "0.78rem" }}>
                  🧒 <strong>Child — {formatAge(childDob, { estimated: admission.patient?.dobEstimated })}</strong> ({AGE_BAND_LABELS[ageBand(childDob)!]}). Normal ranges for this age are shown; PEWS 5+ alerts the doctors.
                </div>
              )}
              <form id="vitals-form" onSubmit={submitVitals} style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1 }}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div><label className="form-label">Temp (°C)</label><input type="number" step="0.1" className="form-control" style={flagStyle("temperature")} value={vForm.temperature} onChange={e => setVForm(p => ({...p, temperature: e.target.value}))} />{flags.temperature && hint("temperature", ranges.temperature)}</div>
                  <div><label className="form-label">Pulse (bpm)</label><input type="number" className="form-control" style={flagStyle("pulseRate")} value={vForm.pulseRate} onChange={e => setVForm(p => ({...p, pulseRate: e.target.value}))} />{hint("pulseRate", ranges.heartRate)}</div>
                  <div><label className="form-label">Resp Rate</label><input type="number" className="form-control" style={flagStyle("respiratoryRate")} value={vForm.respiratoryRate} onChange={e => setVForm(p => ({...p, respiratoryRate: e.target.value}))} />{hint("respiratoryRate", ranges.respiratoryRate)}</div>
                  <div><label className="form-label">SpO2 (%)</label><input type="number" className="form-control" style={flagStyle("spo2")} value={vForm.spo2} onChange={e => setVForm(p => ({...p, spo2: e.target.value}))} />{flags.spo2 && <div style={{ fontSize: "0.68rem", marginTop: 2, color: "var(--red-400)", fontWeight: 600 }}>↓ normal ≥ {ranges.spo2Min}</div>}</div>
                  <div><label className="form-label">BP Systolic</label><input type="number" className="form-control" style={flagStyle("bloodPressureSystolic")} value={vForm.bloodPressureSystolic} onChange={e => setVForm(p => ({...p, bloodPressureSystolic: e.target.value}))} />{hint("bloodPressureSystolic", ranges.systolicBp)}</div>
                  <div><label className="form-label">BP Diastolic</label><input type="number" className="form-control" value={vForm.bloodPressureDiastolic} onChange={e => setVForm(p => ({...p, bloodPressureDiastolic: e.target.value}))} /></div>
                  <div><label className="form-label">Pain (0-10)</label><input type="number" className="form-control" value={vForm.painScore} onChange={e => setVForm(p => ({...p, painScore: e.target.value}))} /></div>
                  <div><label className="form-label">GCS (3-15)</label><input type="number" className="form-control" value={vForm.gcs} onChange={e => setVForm(p => ({...p, gcs: e.target.value}))} /></div>
                </div>

                {isChild && (
                  <div>
                    <h4 style={{ margin: "6px 0 4px 0", borderBottom: "1px solid var(--border-color)", paddingBottom: 5 }}>🧒 PEWS</h4>
                    {needsPews ? (
                      <PewsFields value={pews} onChange={setPews} result={pewsResult} />
                    ) : (
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Enter heart or breathing rate to score PEWS (required for a set of observations).</div>
                    )}
                  </div>
                )}

                {isChild && <ChildGrowthFields value={growth} onChange={setGrowth} sex={admission.patient?.gender} dob={childDob} />}

                <MeowsPanel status={meowsStatus} avpu={avpu} onAvpu={setAvpu} values={vForm} />

                {admission.patient?.gender === "FEMALE" && !isChild && (
                  <FetalHeartSoundsField value={vForm.fetalHeartRate} onChange={(v) => setVForm((p) => ({ ...p, fetalHeartRate: v }))} />
                )}

                <h4 style={{ margin: "10px 0 0 0", borderBottom: "1px solid var(--border-color)", paddingBottom: 5 }}>Fluid Balance (I/O)</h4>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div><label className="form-label">Oral Intake (ml)</label><input type="number" className="form-control" value={vForm.oralFluid} onChange={e => setVForm(p => ({...p, oralFluid: e.target.value}))} /></div>
                  <div><label className="form-label">IV Fluid (ml)</label><input type="number" className="form-control" value={vForm.ivFluid} onChange={e => setVForm(p => ({...p, ivFluid: e.target.value}))} /></div>
                  <div><label className="form-label">Urine (ml)</label><input type="number" className="form-control" value={vForm.urineOutput} onChange={e => setVForm(p => ({...p, urineOutput: e.target.value}))} /></div>
                  <div><label className="form-label">Drain (ml)</label><input type="number" className="form-control" value={vForm.drainOutput} onChange={e => setVForm(p => ({...p, drainOutput: e.target.value}))} /></div>
                </div>

                <div>
                  <label className="form-label">Bowels</label>
                  <input className="form-control" placeholder="e.g. Opened x 1" value={vForm.bowels} onChange={e => setVForm(p => ({...p, bowels: e.target.value}))} />
                </div>
                <div>
                  <label className="form-label">Nursing Notes</label>
                  <textarea className="form-control" rows={2} value={vForm.notes} onChange={e => setVForm(p => ({...p, notes: e.target.value}))} />
                </div>
                
                <div style={{ position: "sticky", bottom: 0, padding: "16px 0", background: "var(--navy-800)", borderTop: "1px solid var(--border-color)", zIndex: 10, marginTop: "auto" }}>
                  <button type="submit" className="btn btn-primary btn-lg" disabled={savingVitals} style={{ width: "100%" }}>
                    {savingVitals ? "Saving..." : "✅ Save Entry"}
                  </button>
                </div>
              </form>
            </div>

            <div className="glass animate-fade-up" style={{ padding: 20 }}>
              <h3 style={{ margin: "0 0 16px 0", fontSize: "1.1rem" }}>Chart History</h3>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Temp/PR/RR/SpO2</th>
                      <th>BP</th>
                      <th>Other Vitals</th>
                      <th>I/O (In - Out) / Bowels</th>
                      <th>Notes / By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vitals.length === 0 && <tr><td colSpan={6} style={{ textAlign: "center", padding: 20 }}>No records yet.</td></tr>}
                    {vitals.map((v: any) => {
                      const totalIn = (v.oralFluid || 0) + (v.ivFluid || 0);
                      const totalOut = (v.urineOutput || 0) + (v.drainOutput || 0);
                      return (
                        <tr key={v.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{new Date(v.recordedAt).toLocaleString()}</td>
                          <td>
                            {v.temperature && `${v.temperature}°C `} 
                            {v.pulseRate && `| ${v.pulseRate}bpm `}
                            {v.respiratoryRate && `| ${v.respiratoryRate}rr `}
                            {v.spo2 && `| ${v.spo2}%`}
                          </td>
                          <td>{v.bloodPressureSystolic ? `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic}` : "-"}</td>
                          <td>
                            <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                              {v.pewsScore != null && <span style={{ fontWeight: 700, color: pewsColor(v.pewsScore) }}>PEWS: {v.pewsScore}/9{v.pewsScore >= 5 ? " ⚠️" : ""}<br/></span>}
                              {(v.weight != null || v.height != null || v.muac != null) && <span>{[v.weight != null && `Wt ${v.weight} kg`, v.height != null && `Len/Ht ${v.height} cm`, v.muac != null && `MUAC ${v.muac} cm`].filter(Boolean).join(" · ")}<br/></span>}
                              {isChild && <GrowthResult weight={v.weight} height={v.height} muac={v.muac} sex={admission.patient?.gender} dob={childDob} on={v.recordedAt} />}
                              {meowsStatus.eligible && <span>MEOWS: <MeowsBadge values={v} /><br/></span>}
                              {v.avpu && <span>AVPU: {v.avpu}<br/></span>}
                              {v.painScore !== null && <span>Pain: {v.painScore}/10<br/></span>}
                              {v.gcs !== null && <span>GCS: {v.gcs}/15<br/></span>}
                              {v.bloodGlucose !== null && <span>Gluc: {v.bloodGlucose}<br/></span>}
                              {v.fetalHeartRate && <span>FHR: {v.fetalHeartRate}</span>}
                            </div>
                          </td>
                          <td>
                            {totalIn > 0 || totalOut > 0 ? (
                              <div>
                                <span style={{ color: "var(--teal-400)" }}>{totalIn}ml</span> - <span style={{ color: "var(--amber-400)" }}>{totalOut}ml</span>
                                <div style={{ fontSize: "0.8rem", marginTop: 4, fontWeight: "bold", color: totalIn - totalOut > 0 ? "var(--teal-400)" : (totalIn - totalOut < 0 ? "var(--amber-400)" : "var(--text-muted)") }}>
                                  Balance: {totalIn - totalOut > 0 ? "+" : ""}{totalIn - totalOut}ml
                                </div>
                              </div>
                            ) : <div>-</div>}
                            {v.bowels && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>Bowels: {v.bowels}</div>}
                          </td>
                            <td>
                              <div style={{ fontSize: "0.8rem" }}>{v.notes}</div>
                              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 4 }}>By: {v.recordedBy?.firstName} {v.recordedBy?.lastName}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        )}

        {activeTab === "mar" && (
          <div className="glass animate-fade-up" style={{ padding: 20 }}>
            <h3 style={{ margin: "0 0 16px 0", fontSize: "1.1rem" }}>Medication Administration Record</h3>
            {prescriptions.length === 0 && <p style={{ color: "var(--text-muted)" }}>No active prescriptions.</p>}
            
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {prescriptions.map((rx: any) => (
                <div key={rx.id} style={{ border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
                  <div style={{ background: "rgba(255,255,255,0.02)", padding: "10px 16px", borderBottom: "1px solid var(--border-color)", fontSize: "0.85rem", color: "var(--text-muted)" }}>
                    Prescribed by Dr. {(rx.doctor ? rx.doctor.firstName + ' ' + rx.doctor.lastName : '')} on {new Date(rx.createdAt).toLocaleDateString()}
                  </div>
                  <div className="overflow-x-auto"><table className="emr-table" style={{ margin: 0 }}>
                    <thead>
                      <tr>
                        <th>Drug & Dose</th>
                        <th>Frequency</th>
                        <th>Route</th>
                        <th>Administration History</th>
                        <th style={{ width: 150 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rx.lines.map((line: any, idx: number) => {
                        // Loading-dose regimen lines (0h/12h/24h/daily) share a regimenGroupId —
                        // render a small header row before the first step of each regimen so
                        // they read as one connected schedule instead of unrelated drug rows.
                        const isFirstOfRegimen = !!line.regimenGroupId && rx.lines.findIndex((l: any) => l.regimenGroupId === line.regimenGroupId) === idx;
                        return (
                        <Fragment key={line.id}>
                          {isFirstOfRegimen && (
                            <tr key={`${line.regimenGroupId}-header`}>
                              <td colSpan={5} style={{ background: "rgba(245,158,11,0.08)", padding: "6px 12px" }}>
                                <span className="badge badge-amber">🕐 Loading Dose Regimen</span>{" "}
                                <span style={{ fontWeight: 700, fontSize: "0.85rem" }}>{line.drugName}</span>
                              </td>
                            </tr>
                          )}
                          <tr key={line.id} style={{ opacity: line.status === "CANCELLED" ? 0.6 : line.status === "PENDING" ? 0.5 : 1, borderLeft: line.regimenGroupId ? "3px solid var(--amber-400)" : undefined }}>
                          <td>
                            <strong>{line.regimenStep ? (line.regimenStep === "Maintenance" ? "Then" : `At ${line.regimenStep}`) : line.drugName}</strong>
                            {line.status === "CANCELLED" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--red-400)", color: "#fff", padding: "2px 6px", borderRadius: 10 }}>Discontinued</span>}
                            {line.status === "PENDING" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--amber-500)", color: "#000", padding: "2px 6px", borderRadius: 10 }}>Awaiting pharmacy</span>}
                            <br/>
                            <span style={{ color: "var(--teal-400)" }}>{line.dose}</span>
                            {line.notes && (
                              <div style={{ fontSize: "0.75rem", color: "var(--orange-400)", marginTop: 4, display: "flex", flexDirection: "column", gap: 2 }}>
                                {line.notes.split(" | ").map((note: string, i: number) => (
                                  <div key={i}>{note}</div>
                                ))}
                              </div>
                            )}
                            {line.dispenses && line.dispenses[0] && (
                              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 4 }}>
                                Dispensed: {new Date(line.dispenses[0].dispensedAt).toLocaleDateString()}
                              </div>
                            )}
                          </td>
                          <td>{line.frequency} <br/> <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>for {line.duration}</span></td>
                          <td>{line.route}</td>
                          <td>
                            {line.administrations.length > 0 ? (
                              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                {(expandedMar[line.id] ? line.administrations : line.administrations.slice(0, 2)).map((admin: any) => (
                                  <div key={admin.id} style={{ fontSize: "0.8rem", background: "rgba(52,211,153,0.1)", color: "var(--green-400)", padding: "2px 8px", borderRadius: 10, display: "inline-block", width: "fit-content" }}>
                                    ✓ Given {new Date(admin.administeredAt).toLocaleDateString([], { day: '2-digit', month: 'short' })} {new Date(admin.administeredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} by {admin.administeredBy?.firstName} {admin.administeredBy?.lastName}
                                  </div>
                                ))}
                                {line.administrations.length > 2 && (
                                  <button onClick={() => setExpandedMar(p => ({ ...p, [line.id]: !p[line.id] }))} style={{ background: "none", border: "none", color: "var(--teal-400)", cursor: "pointer", fontSize: "0.75rem", padding: 0, textAlign: "left", width: "fit-content" }}>
                                    {expandedMar[line.id] ? "Collapse ↑" : `+${line.administrations.length - 2} more ↓`}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: "var(--text-muted)", fontStyle: "italic", fontSize: "0.85rem" }}>Not given yet</span>
                            )}
                          </td>
                          <td>
                            {line.status !== "CANCELLED" && (
                              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                {line.status === "PENDING" ? (
                                  <button className="btn btn-secondary btn-sm" disabled title="Pharmacy hasn't dispensed this drug yet">Awaiting pharmacy</button>
                                ) : (
                                  <button className="btn btn-primary btn-sm" onClick={() => administerDose(line.id)}>Give Dose</button>
                                )}
                                <button className="btn btn-sm" style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)" }} onClick={() => handleAddComment(line.id)}>Add Comment</button>
                              </div>
                            )}
                          </td>
                        </tr>
                        </Fragment>
                        );
                      })}
                    </tbody>
                  </table></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "ivfluids" && (
          <div className="glass animate-fade-up" style={{ padding: 20 }}>
            <h3 style={{ margin: "0 0 16px 0", fontSize: "1.1rem" }}>IV Fluids</h3>
            {ivFluidLines.length === 0 && <p style={{ color: "var(--text-muted)" }}>No IV fluids prescribed.</p>}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {ivFluidLines.map((line: any) => {
                const running = line.ivFluidAdministrations?.find((a: any) => !a.stoppedAt);
                const history = line.ivFluidAdministrations?.filter((a: any) => a.stoppedAt) || [];
                const f = getIvForm(line.id);
                return (
                  <div key={line.id} style={{ border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: 16, opacity: line.status === "CANCELLED" ? 0.6 : 1 }}>
                    <div>
                      <strong>{line.drugItem?.brandName ? `${line.drugItem.brandName} — ${line.drugItem.genericName}` : line.drugName}</strong>{" "}
                      <span style={{ color: "var(--teal-400)" }}>{line.dose}</span>
                      {line.status === "CANCELLED" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--red-400)", color: "#fff", padding: "2px 6px", borderRadius: 10 }}>Discontinued</span>}
                      {line.status === "PENDING" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--amber-500)", color: "#000", padding: "2px 6px", borderRadius: 10 }}>Awaiting pharmacy</span>}
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{line.frequency} for {line.duration} • {line.route}</div>
                    </div>

                    {running ? (
                      <div style={{ marginTop: 12, padding: "10px 12px", background: "rgba(52,211,153,0.08)", border: "1px solid rgba(52,211,153,0.3)", borderRadius: "var(--radius-md)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                          <div style={{ fontSize: "0.85rem" }}>
                            <span style={{ color: "var(--green-400)", fontWeight: 700 }}>● Running</span> — started {new Date(running.startedAt).toLocaleString()} by {running.startedBy?.firstName} {running.startedBy?.lastName}
                            {running.dropsPerMinute != null && <> • {running.dropsPerMinute} drops/min</>}
                            {running.volumeMl != null && <> • {running.volumeMl} ml</>}
                          </div>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button className="btn btn-secondary btn-sm" onClick={() => adjustIvRate(running.id)}>Adjust Rate</button>
                            <button className="btn btn-danger btn-sm" onClick={() => stopIvFluid(running.id)}>Stop / Finished</button>
                          </div>
                        </div>
                        {running.notes && <div style={{ fontSize: "0.75rem", color: "var(--orange-400)", marginTop: 6 }}>{running.notes}</div>}
                        <IvRateHistory changes={running.changes} />
                      </div>
                    ) : line.status !== "CANCELLED" && (
                      <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
                        <div>
                          <label className="form-label">Drops/min</label>
                          <input type="number" className="form-control" style={{ width: 100 }} value={f.dropsPerMinute} onChange={(e) => setIvForm((p) => ({ ...p, [line.id]: { ...getIvForm(line.id), dropsPerMinute: e.target.value } }))} />
                        </div>
                        <div>
                          <label className="form-label">Volume (ml)</label>
                          <input type="number" className="form-control" style={{ width: 100 }} value={f.volumeMl} onChange={(e) => setIvForm((p) => ({ ...p, [line.id]: { ...getIvForm(line.id), volumeMl: e.target.value } }))} />
                        </div>
                        <div style={{ flex: 1, minWidth: 140 }}>
                          <label className="form-label">Notes</label>
                          <input className="form-control" value={f.notes} onChange={(e) => setIvForm((p) => ({ ...p, [line.id]: { ...getIvForm(line.id), notes: e.target.value } }))} />
                        </div>
                        <button className="btn btn-primary btn-sm" disabled={line.status === "PENDING"} title={line.status === "PENDING" ? "Awaiting pharmacy" : undefined} onClick={() => startIvFluid(line.id)}>Start Bag</button>
                      </div>
                    )}

                    {history.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 4 }}>History</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          {history.map((a: any) => (
                            <div key={a.id} style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                              {new Date(a.startedAt).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} → {new Date(a.stoppedAt).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                              {a.dropsPerMinute != null && ` • ${a.dropsPerMinute} drops/min`}
                              {a.volumeMl != null && ` • ${a.volumeMl} ml`}
                              {" "}by {a.startedBy?.firstName} {a.startedBy?.lastName}
                              {a.notes && <span style={{ color: "var(--orange-400)" }}> — {a.notes}</span>}
                              {a.stoppedBy && <span> · stopped by {a.stoppedBy.firstName} {a.stoppedBy.lastName}</span>}
                              <IvRateHistory changes={a.changes} />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
