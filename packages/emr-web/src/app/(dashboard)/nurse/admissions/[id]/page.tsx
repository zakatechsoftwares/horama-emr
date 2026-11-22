"use client";
import { useState, useEffect, Fragment } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { LatestDiagnosis, LatestPlan } from "@/components/LatestDiagnosis";
import { FetalHeartSoundsField } from "@/components/FetalHeartSoundsField";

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

  const submitVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVitals(true);
    try {
      const payload: any = {};
      const stringFields = ["notes", "bowels", "fetalHeartRate"];
      for (const [k, v] of Object.entries(vForm)) {
        if (v !== "") payload[k] = stringFields.includes(k) ? v : Number(v);
      }
      await api.post(`/inpatient/admissions/${admissionId}/vitals`, payload);
      refetchVitals();
      setVForm({
        temperature: "", bloodPressureSystolic: "", bloodPressureDiastolic: "",
        pulseRate: "", respiratoryRate: "", spo2: "", painScore: "", gcs: "", bloodGlucose: "",
        oralFluid: "", ivFluid: "", urineOutput: "", drainOutput: "", bowels: "", fetalHeartRate: "", notes: ""
      });
    } catch (err) {
      toast.error("Failed to save vitals");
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
          <button className={`btn ${activeTab === "plan" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("plan")}>
            Doctor&apos;s Plan
          </button>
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
              <form id="vitals-form" onSubmit={submitVitals} style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1 }}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div><label className="form-label">Temp (°C)</label><input type="number" step="0.1" className="form-control" value={vForm.temperature} onChange={e => setVForm(p => ({...p, temperature: e.target.value}))} /></div>
                  <div><label className="form-label">Pulse (bpm)</label><input type="number" className="form-control" value={vForm.pulseRate} onChange={e => setVForm(p => ({...p, pulseRate: e.target.value}))} /></div>
                  <div><label className="form-label">Resp Rate</label><input type="number" className="form-control" value={vForm.respiratoryRate} onChange={e => setVForm(p => ({...p, respiratoryRate: e.target.value}))} /></div>
                  <div><label className="form-label">SpO2 (%)</label><input type="number" className="form-control" value={vForm.spo2} onChange={e => setVForm(p => ({...p, spo2: e.target.value}))} /></div>
                  <div><label className="form-label">BP Systolic</label><input type="number" className="form-control" value={vForm.bloodPressureSystolic} onChange={e => setVForm(p => ({...p, bloodPressureSystolic: e.target.value}))} /></div>
                  <div><label className="form-label">BP Diastolic</label><input type="number" className="form-control" value={vForm.bloodPressureDiastolic} onChange={e => setVForm(p => ({...p, bloodPressureDiastolic: e.target.value}))} /></div>
                  <div><label className="form-label">Pain (0-10)</label><input type="number" className="form-control" value={vForm.painScore} onChange={e => setVForm(p => ({...p, painScore: e.target.value}))} /></div>
                  <div><label className="form-label">GCS (3-15)</label><input type="number" className="form-control" value={vForm.gcs} onChange={e => setVForm(p => ({...p, gcs: e.target.value}))} /></div>
                </div>

                {admission.patient?.gender === "FEMALE" && (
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
      </div>
    </>
  );
}
