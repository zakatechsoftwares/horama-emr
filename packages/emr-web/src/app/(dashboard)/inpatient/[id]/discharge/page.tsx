"use client";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useRouter, useParams } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useAuthStore } from "@/store/authStore";
import { SearchableSelect } from "@/components/SearchableSelect";

export default function DischargeFormPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack();
  const qc = useQueryClient();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  
  const [formData, setFormData] = useState({
    admissionDiagnosis: "",
    principalDiagnosis: "",
    clinicalSummary: "",
    dischargeCondition: "STABLE",
    followUpPlan: "",
    scheduleFollowUp: false,
    followUpDate: "",
    followUpTime: "",
    followUpReason: "",
    // Ids the doctor removed from the auto-populated investigation results below —
    // sent to the server, which re-resolves everything else about each result itself.
    excludedInvestigationIds: [] as string[],
  });

  const { data: admission, isLoading } = useQuery({
    queryKey: ["admission", id],
    queryFn: () => api.get(`/inpatient/admissions/${id}`).then((r) => r.data),
  });

  // Discharge medications (TTO) come from the latest ward round's prescription and
  // can't be typed here — the doctor prescribes them on the admission page instead
  // (see GET /inpatient/admissions/:id/discharge-medications). Refetched on focus so
  // they appear as soon as the doctor comes back from prescribing.
  const { data: dischargeMeds = [], isLoading: loadingMeds } = useQuery<any[]>({
    queryKey: ["discharge-medications", id],
    queryFn: () => api.get(`/inpatient/admissions/${id}/discharge-medications`).then((r) => r.data),
    refetchOnWindowFocus: true,
  });

  // Investigation results completed during this admission, auto-added to the summary —
  // the doctor can drop individual ones below (tracked in excludedInvestigationIds) but
  // can't type new ones; the server resolves what each result actually was at save time.
  const { data: dischargeInvestigations = [], isLoading: loadingInvestigations } = useQuery<any[]>({
    queryKey: ["discharge-investigations", id],
    queryFn: () => api.get(`/inpatient/admissions/${id}/discharge-investigations`).then((r) => r.data),
    refetchOnWindowFocus: true,
  });
  const visibleInvestigations = dischargeInvestigations.filter((i: any) => !formData.excludedInvestigationIds.includes(i.id));
  const removeInvestigation = (investigationId: string) =>
    setFormData((p) => ({ ...p, excludedInvestigationIds: [...p.excludedInvestigationIds, investigationId] }));

  // The doctor may leave this page to prescribe TTO, so keep what they've typed.
  const draftKey = `emr_draft_discharge_${id}`;
  const [draftLoaded, setDraftLoaded] = useState(false);

  useEffect(() => {
    if (!admission || draftLoaded) return;
    let restored = false;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        setFormData((prev) => ({ ...prev, ...JSON.parse(raw) }));
        restored = true;
      }
    } catch { /* ignore unreadable draft */ }
    if (!restored) setFormData(prev => ({ ...prev, admissionDiagnosis: admission.admissionDiagnosis || "" }));
    setDraftLoaded(true);
  }, [admission, draftLoaded, draftKey]);

  useEffect(() => {
    if (!draftLoaded) return;
    try { localStorage.setItem(draftKey, JSON.stringify(formData)); } catch { /* storage unavailable */ }
  }, [formData, draftLoaded, draftKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.principalDiagnosis || !formData.clinicalSummary) {
      setError("Principal Diagnosis and Clinical Summary are required.");
      return;
    }

    if (!confirm("Are you sure you want to discharge this patient? This action will permanently release their bed and mark their admission as completed.")) {
      return;
    }

    setLoading(true);
    setError("");

    try {
      await api.post(`/inpatient/admissions/${id}/discharge`, { summary: formData });
      try { localStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
      
      // Schedule follow-up appointment if requested
      if (formData.scheduleFollowUp && formData.followUpDate && formData.followUpTime) {
        const user = useAuthStore.getState().user;
        const dateTime = new Date(`${formData.followUpDate}T${formData.followUpTime}`);
        
        await api.post("/appointments", {
          patientId: admission.patientId,
          doctorId: null, // Unassigned as requested
          date: dateTime.toISOString(),
          reason: formData.followUpReason || "Discharge Follow-up",
          notes: `Follow-up from discharge.\n\n[SCHEDULER_ID:${user?.id}]\n[SCHEDULER_NAME:Dr. ${user?.firstName} ${user?.lastName}]`
        });
      }

      await qc.invalidateQueries({ queryKey: ["admission", id] });
      await qc.invalidateQueries({ queryKey: ["admissions"] });
      await qc.invalidateQueries({ queryKey: ["wards"] });
      
      router.push(`/inpatient/${id}/discharge-summary`);
    } catch (err: any) {
      const errMsg: string = err.response?.data?.error || "Failed to discharge patient";
      
      // Always re-fetch admission so UI reflects real server state
      await qc.invalidateQueries({ queryKey: ["admission", id] });

      // If they're already discharged, navigate to the summary instead of showing an error
      if (errMsg.toLowerCase().includes("already discharged")) {
        router.push(`/inpatient/${id}/discharge-summary`);
        return;
      }

      setError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || !admission) {
    return (
      <>
        <TopBar title="Discharge Summary" />
        <div className="page-content" style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
          <span style={{ color: "var(--text-muted)" }}>Loading admission...</span>
        </div>
      </>
    );
  }

  if (admission.status === "DISCHARGED") {
    return (
      <>
        <TopBar title="Discharge Summary" />
        <div className="page-content">
          <div className="glass" style={{ padding: 40, textAlign: "center", maxWidth: 600, margin: "0 auto" }}>
            <h2 style={{ color: "var(--amber-400)" }}>Patient Already Discharged</h2>
            <p style={{ color: "var(--text-muted)", marginBottom: 24 }}>This patient has already been discharged from the hospital.</p>
            <button className="btn btn-primary" onClick={() => router.push(`/inpatient/${id}/discharge-summary`)}>
              View Discharge Document
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar 
        title="Write Discharge Summary" 
        subtitle={`${admission.patient?.firstName} ${admission.patient?.lastName} — ${admission.patient?.hospitalNumber}`} 
      />
      <div className="page-content" style={{ paddingBottom: 60 }}>
        
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <button className="btn btn-secondary" onClick={() => goBack(`/doctor/admissions/${id}`)}>← Back</button>
            <div className="badge badge-amber" style={{ padding: "8px 16px" }}>⚠️ Discharging will release Bed {admission.bed?.bedNo}</div>
          </div>

          <form onSubmit={handleSubmit} className="glass animate-fade-up" style={{ padding: 32 }}>
            <h3 style={{ marginTop: 0, marginBottom: 24, borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: 16 }}>
              Discharge Form
            </h3>

            {error && (
              <div style={{ padding: 16, background: "rgba(239,68,68,0.15)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 24, border: "1px solid rgba(239,68,68,0.3)" }}>
                {error}
              </div>
            )}

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
              <div>
                <label className="form-label">Admission Diagnosis</label>
                <input 
                  type="text" 
                  className="form-control" 
                  value={formData.admissionDiagnosis}
                  onChange={(e) => setFormData({...formData, admissionDiagnosis: e.target.value})}
                />
              </div>
              <div>
                <label className="form-label">Principal Discharge Diagnosis <span style={{ color: "var(--red-400)" }}>*</span></label>
                <input 
                  type="text" 
                  className="form-control" 
                  value={formData.principalDiagnosis}
                  onChange={(e) => setFormData({...formData, principalDiagnosis: e.target.value})}
                  required
                />
              </div>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label className="form-label">Brief Clinical Summary & Hospital Course <span style={{ color: "var(--red-400)" }}>*</span></label>
              <textarea 
                className="form-control" 
                rows={6}
                value={formData.clinicalSummary}
                onChange={(e) => setFormData({...formData, clinicalSummary: e.target.value})}
                placeholder="Describe history of presenting complaint, key examination findings, and the management provided during the hospital stay..."
                required
              />
            </div>

            <div style={{ marginBottom: 20 }}>
              <label className="form-label">Key Investigations & Results</label>
              <div className="glass" style={{ padding: 16, background: "rgba(255,255,255,0.02)" }}>
                {loadingInvestigations ? (
                  <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>Loading investigation results...</div>
                ) : visibleInvestigations.length === 0 ? (
                  <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>No completed investigation results during this admission.</div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", fontSize: "0.9rem", lineHeight: 1.7 }}>
                    {visibleInvestigations.map((i: any) => (
                      <li key={i.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, padding: "4px 0" }}>
                        <span><strong>{i.serviceName}</strong> — {i.summary}</span>
                        <button
                          type="button"
                          onClick={() => removeInvestigation(i.id)}
                          title="Remove from discharge summary"
                          style={{ flexShrink: 0, border: "none", background: "none", color: "var(--red-400)", cursor: "pointer", fontSize: "1rem", lineHeight: 1, padding: 2 }}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-color)", fontSize: "0.82rem", color: "var(--text-muted)" }}>
                  Automatically added from every completed investigation this admission. Click ✕ to drop one from the discharge summary — removed results stay out even if you come back to this page.
                </div>
              </div>
            </div>

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
              <div>
                <label className="form-label">Condition on Discharge</label>
                <SearchableSelect 
                  className="form-control"
                  value={formData.dischargeCondition}
                  onChange={(e) => setFormData({...formData, dischargeCondition: e.target.value})}
                >
                  <option value="STABLE">Stable / Improved</option>
                  <option value="REFERRED">Referred / Transferred</option>
                  <option value="AMA">Discharged Against Medical Advice (DAMA)</option>
                  <option value="DECEASED">Deceased</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="form-label">Follow-up Plan</label>
                <input 
                  type="text" 
                  className="form-control" 
                  value={formData.followUpPlan}
                  onChange={(e) => setFormData({...formData, followUpPlan: e.target.value})}
                  placeholder="e.g. Clinic in 2 weeks"
                />
              </div>
            </div>

            <div style={{ marginBottom: 32 }}>
              <label className="form-label">Discharge Medications (TTO)</label>
              <div className="glass" style={{ padding: 16, background: "rgba(255,255,255,0.02)" }}>
                {loadingMeds ? (
                  <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>Loading medications...</div>
                ) : dischargeMeds.length === 0 ? (
                  <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>No medications prescribed in the latest ward round.</div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 20, fontSize: "0.9rem", lineHeight: 1.7 }}>
                    {dischargeMeds.map((m: any) => (
                      <li key={m.id}>
                        <strong>{m.drugName}</strong>{m.regimenStep ? ` [${m.regimenStep}]` : ""} — {m.dose} {m.frequency} ({m.duration}){m.route ? `, ${m.route}` : ""}
                        {m.continuing && (
                          <span className="badge badge-amber" style={{ marginLeft: 8, fontSize: "0.7rem" }} title="Ordered earlier in this admission and not yet completed — continuing at discharge">
                            Continuing
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 240, fontSize: "0.82rem", color: "var(--text-muted)" }}>
                    These are taken from the latest ward round&apos;s prescription, plus any drug ordered earlier this admission that&apos;s marked <strong>Continuing</strong> above because the patient hasn&apos;t finished it yet. Can&apos;t be edited here — to add or change discharge medications, prescribe them in a ward round and they&apos;ll be added here automatically. What you&apos;ve typed on this form is kept.
                  </span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.push(`/doctor/admissions/${id}`)}>
                    💊 Prescribe in Ward Round
                  </button>
                </div>
              </div>
            </div>

            <div className="glass" style={{ padding: 20, marginBottom: 32, background: "rgba(20, 184, 166, 0.05)", border: "1px solid rgba(20, 184, 166, 0.2)" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontWeight: 600, color: "var(--teal-400)" }}>
                <input 
                  type="checkbox" 
                  checked={formData.scheduleFollowUp}
                  onChange={(e) => setFormData({...formData, scheduleFollowUp: e.target.checked})}
                  style={{ width: 18, height: 18, accentColor: "var(--teal-500)" }}
                />
                Schedule Follow-up Appointment (Calendar)
              </label>

              {formData.scheduleFollowUp && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16 }} className="max-md:!grid-cols-1 animate-fade-up">
                  <div>
                    <label className="form-label">Date</label>
                    <input type="date" className="form-control" value={formData.followUpDate} onChange={(e) => setFormData({...formData, followUpDate: e.target.value})} required={formData.scheduleFollowUp} />
                  </div>
                  <div>
                    <label className="form-label">Time</label>
                    <input type="time" className="form-control" value={formData.followUpTime} onChange={(e) => setFormData({...formData, followUpTime: e.target.value})} required={formData.scheduleFollowUp} />
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label">Reason</label>
                    <input type="text" className="form-control" placeholder="e.g. 2-week post-discharge review" value={formData.followUpReason} onChange={(e) => setFormData({...formData, followUpReason: e.target.value})} required={formData.scheduleFollowUp} />
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 24 }}>
              <button type="button" className="btn btn-secondary" onClick={() => router.back()}>Cancel</button>
              <button type="submit" className="btn btn-primary" style={{ padding: "12px 32px", fontSize: "1rem" }} disabled={loading}>
                {loading ? "Processing..." : "Discharge Patient"}
              </button>
            </div>
          </form>

        </div>
      </div>
    </>
  );
}
