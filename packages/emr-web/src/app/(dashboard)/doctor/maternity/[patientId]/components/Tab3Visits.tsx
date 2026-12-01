"use client";
import { useState, useEffect } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { ConsultationOrders } from "./ConsultationOrders";
import { buildAncFollowupClinicalDetails } from "@/lib/labClinicalDetails";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { FetalHeartSoundsField } from "@/components/FetalHeartSoundsField";
import { submitAncEncounter } from "../lib/ancBilling";
import { hospitalToday, formatCalendarDate } from "@/lib/pregnancy";

export function Tab3Visits({ booking, patientId, isReadOnly }: { booking: any, patientId: string, isReadOnly?: boolean }) {
  const queryClient = useQueryClient();
  
  // Fetch today's visit for vitals to pre-fill
  const { data: patientVisits = [] } = useQuery({
    queryKey: ["patient-visits", patientId],
    queryFn: () => api.get(`/visits?patientId=${patientId}`).then(r => r.data),
  });

  const activeVisitWithVitals = patientVisits.find((v: any) => v.vitalSigns);
  const latestVitals = activeVisitWithVitals?.vitalSigns || patientVisits[0]?.vitalSigns || null;

  const [formData, setFormData] = useState({
    visitDate: hospitalToday(),
    gaScanWeeks: "",
    gaScanDays: "",
    fundalHeightCm: "",
    lie: "",
    presentationPosition: "",
    presentationOther: "",
    descent: "",
    fetalHeartSounds: "",
    bpMmhg: "",
    weightKg: "",
    oedema: "",
    urineProtein: "",
    urineSugar: "",
    pcv: "",
    vaginalExamination: "",
    presentingComplaint: "",
    historyOfPresentingComplaint: "",
    managementPlan: "",
    remarks: "",
    rxLines: [],
    invOrders: [],
    selectedProcedures: [],
    admissionWardId: ""
  });

  // Bishop Score calculator — same convention as Tab2's Primary Assessment, just
  // inserting into formData.vaginalExamination instead of primaryAssessment's.
  const [showBishopScore, setShowBishopScore] = useState(false);
  const [bishop, setBishop] = useState({ dilation: 0, effacement: 0, station: 0, consistency: 0, position: 0 });
  const totalBishopScore = bishop.dilation + bishop.effacement + bishop.station + bishop.consistency + bishop.position;

  const insertBishopScore = () => {
    const dilationLabels = ["Closed", "1-2cm", "3-4cm", ">4cm"];
    const effacementLabels = ["0-30%", "40-50%", "60-70%", ">80%"];
    const stationLabels = ["-3", "-2", "-1 / 0", "+1 / +2"];
    const consistencyLabels = ["Firm", "Medium", "Soft"];
    const positionLabels = ["Posterior", "Midposition", "Anterior"];

    const text = `[Bishop Score: ${totalBishopScore}/13] Dilation: ${dilationLabels[bishop.dilation]} | Effacement: ${effacementLabels[bishop.effacement]} | Station: ${stationLabels[bishop.station]} | Consistency: ${consistencyLabels[bishop.consistency]} | Position: ${positionLabels[bishop.position]}`;

    const current = formData.vaginalExamination || "";
    setFormData(prev => ({ ...prev, vaginalExamination: current ? current + "\n" + text : text }));
    setShowBishopScore(false);
    setBishop({ dilation: 0, effacement: 0, station: 0, consistency: 0, position: 0 });
  };

  // Pre-fill vitals once they are loaded
  useEffect(() => {
    if (latestVitals && !formData.bpMmhg && !formData.weightKg) {
      setFormData(prev => ({
        ...prev,
        bpMmhg: `${latestVitals.bloodPressureSystolic || ""}/${latestVitals.bloodPressureDiastolic || ""}`,
        weightKg: latestVitals?.weight ? String(latestVitals.weight) : "",
      }));
    }
  }, [latestVitals]);

  const visits = booking.followupVisits || [];
  const [rowSaving, setRowSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rowSaving) return;
    setRowSaving(true);
    try {
      // Calculate gestationalAgeByScanDays if provided
      let gestationalAgeByScanDays = null;
      if (formData.gaScanWeeks || formData.gaScanDays) {
        const weeks = parseInt(formData.gaScanWeeks || "0");
        const days = parseInt(formData.gaScanDays || "0");
        gestationalAgeByScanDays = (weeks * 7) + days;
      }

      // 1. Bill the visit — backend resolves whether a follow-up fee applies (or is
      // waived under an All-Inclusive package's first 8 visits) and any attached
      // investigations/drugs/admission.
      await submitAncEncounter({
        patientId,
        bookingId: booking.id,
        ancVisitType: "followup",
        moduleData: formData,
        notes: "Follow-up visit",
      });

      // 2. Save the visit row itself
      const { rxLines, invOrders, selectedProcedures, admissionWardId, gaScanWeeks, gaScanDays, ...visitData } = formData;
      await api.post("/maternity/visits", { bookingId: booking.id, gestationalAgeByScanDays, ...visitData });

      queryClient.invalidateQueries({ queryKey: ["anc-booking", booking.id] });
      toast.success("Visit and orders recorded successfully");
      // Reset form
      setFormData({
        visitDate: hospitalToday(),
        gaScanWeeks: "",
        gaScanDays: "",
        fundalHeightCm: "",
        lie: "",
        presentationPosition: "",
        presentationOther: "",
        descent: "",
        fetalHeartSounds: "",
        bpMmhg: latestVitals ? `${latestVitals.bloodPressureSystolic || ""}/${latestVitals.bloodPressureDiastolic || ""}` : "",
        weightKg: latestVitals?.weight ? String(latestVitals.weight) : "",
        oedema: "",
        urineProtein: "",
        urineSugar: "",
        pcv: "",
        vaginalExamination: "",
        presentingComplaint: "",
        historyOfPresentingComplaint: "",
        managementPlan: "",
        remarks: "",
        rxLines: [],
        invOrders: [],
        selectedProcedures: [],
        admissionWardId: ""
      });
    } catch (err: any) {
      console.error(err);
      toast.error(err?.response?.data?.error || err?.message || "Failed to save visit completely");
    } finally {
      setRowSaving(false);
    }
  };

  // Chart Data Formatting
  const chartData = visits.map((v: any) => ({
    name: `Visit ${v.visitNumber}`,
    ga: v.gestationalAgeDays ? Math.floor(v.gestationalAgeDays / 7) : 0,
    fundalHeight: v.fundalHeightCm,
    weight: v.weightKg,
    systolic: v.bpMmhg && v.bpMmhg.includes('/') ? parseInt(v.bpMmhg.split("/")[0]) : null,
    diastolic: v.bpMmhg && v.bpMmhg.includes('/') ? parseInt(v.bpMmhg.split("/")[1]) : null,
  })).sort((a: any, b: any) => a.ga - b.ga);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* Record Follow-up Visit Inline Form */}
      <fieldset disabled={isReadOnly} style={{ border: "none", padding: 0, margin: 0 }}>
        <div className="glass" style={{ padding: "20px 24px" }}>
          <h3 className="section-title">Record Follow-up Visit</h3>
        <form className="max-md:!grid-cols-1" onSubmit={handleSave} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: "16px" }}>
          
          <div>
            <label className="form-label">Visit Date</label>
            <input type="date" className="form-control" value={formData.visitDate} readOnly style={{ background: "rgba(0,0,0,0.2)", color: "var(--text-muted)" }} />
          </div>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div>
              <label className="form-label">GA by Scan (Wks)</label>
              <input type="number" className="form-control" placeholder="Weeks" value={formData.gaScanWeeks} onChange={e => setFormData({...formData, gaScanWeeks: e.target.value})} />
            </div>
            <div>
              <label className="form-label">GA by Scan (Days)</label>
              <input type="number" className="form-control" placeholder="Days" value={formData.gaScanDays} onChange={e => setFormData({...formData, gaScanDays: e.target.value})} />
            </div>
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Presenting Complaint <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(if the patient has one beyond routine review)</span></label>
            <textarea className="form-control" rows={2} placeholder="Leave blank for a routine follow-up with no complaint" value={formData.presentingComplaint} onChange={e => setFormData({...formData, presentingComplaint: e.target.value})}></textarea>
          </div>
          {formData.presentingComplaint && (
            <div style={{ gridColumn: "span 2" }}>
              <label className="form-label">History of Presenting Complaint</label>
              <textarea className="form-control" rows={3} placeholder="Onset, duration, associated symptoms, etc." value={formData.historyOfPresentingComplaint} onChange={e => setFormData({...formData, historyOfPresentingComplaint: e.target.value})}></textarea>
            </div>
          )}
          <div>
            <label className="form-label">BP (mmHg)</label>
            <input type="text" className="form-control" placeholder="120/80" value={formData.bpMmhg} onChange={e => setFormData({...formData, bpMmhg: e.target.value})} />
            <small style={{ color: "var(--text-muted)" }}>Pre-filled from Triage</small>
          </div>
          <div>
            <label className="form-label">Weight (kg)</label>
            <input type="number" step="0.1" className="form-control" value={formData.weightKg} onChange={e => setFormData({...formData, weightKg: e.target.value})} />
            <small style={{ color: "var(--text-muted)" }}>Pre-filled from Triage</small>
          </div>
          <div>
            <label className="form-label">Pedal Oedema</label>
            <SearchableSelect className="form-control" value={formData.oedema} onChange={e => setFormData({...formData, oedema: e.target.value})}>
              <option value="">Select...</option>
              <option value="Nil">Nil (Absent)</option>
              <option value="+">+ (Mild)</option>
              <option value="++">++ (Moderate)</option>
              <option value="+++">+++ (Severe)</option>
              <option value="Generalized">Generalized (Anasarca)</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Fundal Height (cm)</label>
            <SearchableSelect className="form-control" value={formData.fundalHeightCm} onChange={e => setFormData({...formData, fundalHeightCm: e.target.value})}>
              <option value="">Select...</option>
              {Array.from({length: 87}, (_, i) => i + 14).map(num => <option key={num} value={num}>{num}</option>)}
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Lie</label>
            <SearchableSelect className="form-control" value={formData.lie} onChange={e => setFormData({...formData, lie: e.target.value})}>
              <option value="">Select...</option>
              <option value="Longitudinal">Longitudinal</option>
              <option value="Transverse">Transverse</option>
              <option value="Oblique">Oblique</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Presentation</label>
            <SearchableSelect className="form-control" value={formData.presentationPosition} onChange={e => {
              setFormData({...formData, presentationPosition: e.target.value});
              if (e.target.value !== "Others") setFormData(prev => ({...prev, presentationOther: ""}));
            }}>
              <option value="">Select...</option>
              <option value="Cephalic">Cephalic</option>
              <option value="Breech">Breech</option>
              <option value="Shoulder">Shoulder</option>
              <option value="Hand">Hand</option>
              <option value="Cord">Cord</option>
              <option value="Others">Others</option>
            </SearchableSelect>
            {formData.presentationPosition === "Others" && (
              <input type="text" className="form-control" style={{ marginTop: 8 }} placeholder="Specify other presentation..." value={formData.presentationOther} onChange={e => setFormData({...formData, presentationOther: e.target.value})} />
            )}
          </div>
          <div>
            <label className="form-label">Descent</label>
            <SearchableSelect className="form-control" value={formData.descent} onChange={e => setFormData({...formData, descent: e.target.value})}>
              <option value="">Select...</option>
              {Array.from({length: 6}, (_, i) => i).map(num => <option key={num} value={num}>{num}/5</option>)}
            </SearchableSelect>
          </div>
          <FetalHeartSoundsField value={formData.fetalHeartSounds} onChange={v => setFormData({...formData, fetalHeartSounds: v})} />
          <div style={{ gridColumn: "span 2" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <label className="form-label" style={{ margin: 0 }}>Vaginal Examination</label>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowBishopScore(!showBishopScore)} style={{ fontSize: "0.8rem", padding: "4px 8px" }}>
                🔢 Calculate Bishop Score
              </button>
            </div>

            {showBishopScore && (
              <div style={{ background: "rgba(0,0,0,0.03)", padding: 16, borderRadius: "var(--radius-md)", marginBottom: 12, border: "1px solid var(--border-color)" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Dilation</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.dilation} onChange={e => setBishop({...bishop, dilation: parseInt(e.target.value)})}>
                      <option value={0}>Closed (0)</option>
                      <option value={1}>1-2cm (1)</option>
                      <option value={2}>3-4cm (2)</option>
                      <option value={3}>&gt;4cm (3)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Effacement</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.effacement} onChange={e => setBishop({...bishop, effacement: parseInt(e.target.value)})}>
                      <option value={0}>0-30% (0)</option>
                      <option value={1}>40-50% (1)</option>
                      <option value={2}>60-70% (2)</option>
                      <option value={3}>&gt;80% (3)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Station</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.station} onChange={e => setBishop({...bishop, station: parseInt(e.target.value)})}>
                      <option value={0}>-3 (0)</option>
                      <option value={1}>-2 (1)</option>
                      <option value={2}>-1 / 0 (2)</option>
                      <option value={3}>+1 / +2 (3)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Consistency</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.consistency} onChange={e => setBishop({...bishop, consistency: parseInt(e.target.value)})}>
                      <option value={0}>Firm (0)</option>
                      <option value={1}>Medium (1)</option>
                      <option value={2}>Soft (2)</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: "0.8rem" }}>Position</label>
                    <SearchableSelect className="form-control form-control-sm" value={bishop.position} onChange={e => setBishop({...bishop, position: parseInt(e.target.value)})}>
                      <option value={0}>Posterior (0)</option>
                      <option value={1}>Midposition (1)</option>
                      <option value={2}>Anterior (2)</option>
                    </SearchableSelect>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontWeight: 600 }}>Total Score: <span style={{ color: "var(--primary-color)", fontSize: "1.1rem" }}>{totalBishopScore}/13</span></div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={insertBishopScore}>Insert Score into Notes</button>
                </div>
              </div>
            )}

            <textarea className="form-control" rows={4} value={formData.vaginalExamination} onChange={e => setFormData({...formData, vaginalExamination: e.target.value})} placeholder="Type findings or use the Bishop Score calculator above..."></textarea>
          </div>
          <div>
            <label className="form-label">Urine Protein</label>
            <SearchableSelect className="form-control" value={formData.urineProtein} onChange={e => setFormData({...formData, urineProtein: e.target.value})}>
              <option value="">Select...</option>
              <option value="-">-</option>
              <option value="1+">1+</option>
              <option value="2+">2+</option>
              <option value="3+">3+</option>
              <option value="4+">4+</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="form-label">Urine Sugar</label>
            <SearchableSelect className="form-control" value={formData.urineSugar} onChange={e => setFormData({...formData, urineSugar: e.target.value})}>
              <option value="">Select...</option>
              <option value="-">-</option>
              <option value="1+">1+</option>
              <option value="2+">2+</option>
              <option value="3+">3+</option>
              <option value="4+">4+</option>
            </SearchableSelect>
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Management Plan</label>
            <textarea className="form-control" rows={3} placeholder="Doctor's management plan for this visit..." value={formData.managementPlan} onChange={e => setFormData({...formData, managementPlan: e.target.value})}></textarea>
          </div>
          <div style={{ gridColumn: "span 2" }}>
            <label className="form-label">Remarks (IPT, TT, etc.)</label>
            <input type="text" className="form-control" value={formData.remarks} onChange={e => setFormData({...formData, remarks: e.target.value})} />
          </div>

          {/* Integrations */}
          <div style={{ gridColumn: "span 2", marginTop: 16, borderTop: "1px solid var(--border-color)", paddingTop: 16 }}>
            <h4 style={{ marginBottom: 12 }}>Follow-up Prescriptions & Investigations</h4>
            <ConsultationOrders 
              rxLines={formData.rxLines} 
              setRxLines={(val: any) => setFormData({...formData, rxLines: typeof val === "function" ? val(formData.rxLines) : val})}
              autoClinicalDetails={buildAncFollowupClinicalDetails(formData)}
              invOrders={formData.invOrders} 
              setInvOrders={(val: any) => setFormData({...formData, invOrders: typeof val === "function" ? val(formData.invOrders) : val})}
              selectedProcedures={formData.selectedProcedures} 
              setSelectedProcedures={(val: any) => setFormData({...formData, selectedProcedures: typeof val === "function" ? val(formData.selectedProcedures) : val})}
              admissionWardId={formData.admissionWardId} 
              setAdmissionWardId={(val: string) => setFormData({...formData, admissionWardId: val})}
            />
          </div>

          <div style={{ gridColumn: "span 2", display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "16px" }}>
            <button type="submit" className="btn btn-primary" disabled={rowSaving}>
              {rowSaving ? "Saving..." : "Save Follow-up Visit"}
            </button>
          </div>
        </form>
      </div>
      </fieldset>

      {/* Visits Table */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "16px", alignItems: "center" }}>
          <h3 className="section-title" style={{ margin: 0 }}>Follow-up Visits History</h3>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>GA (LMP)</th>
                <th>GA (Scan)</th>
                <th>Fundal Ht.</th>
                <th>Lie / Pres.</th>
                <th>FHS</th>
                <th>BP (mmHg)</th>
                <th>Wt (kg)</th>
                <th>Pedal Oedema</th>
                <th>Urine</th>
                <th>Vaginal Exam</th>
                <th>Presenting Complaint</th>
                <th>History of Presenting Complaint</th>
                <th>Management Plan</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {visits.length === 0 && (
                <tr><td colSpan={15} style={{ textAlign: "center", padding: "24px", color: "var(--text-muted)" }}>No visits recorded yet.</td></tr>
              )}
              {visits.map((v: any) => (
                <tr key={v.id}>
                  <td>{formatCalendarDate(v.visitDate)}</td>
                  <td>{v.gestationalAgeDays ? `${Math.floor(v.gestationalAgeDays/7)}w ${v.gestationalAgeDays%7}d` : "—"}</td>
                  <td>{v.gestationalAgeByScanDays ? `${Math.floor(v.gestationalAgeByScanDays/7)}w ${v.gestationalAgeByScanDays%7}d` : "—"}</td>
                  <td>{v.fundalHeightCm || "—"} cm</td>
                  <td>{v.lie} / {v.presentationPosition === "Others" ? v.presentationOther : v.presentationPosition}</td>
                  <td>{v.fetalHeartSounds || "—"}</td>
                  <td style={{ color: v.bpMmhg && v.bpMmhg.includes('/') && parseInt(v.bpMmhg.split("/")[0]) >= 160 ? "var(--red-400)" : "inherit" }}>
                    {v.bpMmhg || "—"}
                  </td>
                  <td>{v.weightKg || "—"}</td>
                  <td>{v.oedema ? <span className={`badge ${v.oedema === "Nil" ? "badge-slate" : "badge-amber"}`}>{v.oedema}</span> : "—"}</td>
                  <td>{v.urineProtein && `Prot: ${v.urineProtein}`}<br/>{v.urineSugar && `Sug: ${v.urineSugar}`}</td>
                  <td style={{ maxWidth: 200, whiteSpace: "pre-wrap" }}>{v.vaginalExamination || "—"}</td>
                  <td style={{ maxWidth: 200, whiteSpace: "pre-wrap" }}>{v.presentingComplaint || "—"}</td>
                  <td style={{ maxWidth: 200, whiteSpace: "pre-wrap" }}>{v.historyOfPresentingComplaint || "—"}</td>
                  <td style={{ maxWidth: 200, whiteSpace: "pre-wrap" }}>{v.managementPlan || "—"}</td>
                  <td>{v.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts */}
      {visits.length > 0 && (
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px" }}>
          <div className="glass" style={{ padding: "20px" }}>
            <h4 style={{ marginBottom: "16px", fontSize: "1rem" }}>Fundal Height Trend</h4>
            <div style={{ height: "250px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis dataKey="ga" name="GA (weeks)" stroke="rgba(255,255,255,0.5)" />
                  <YAxis stroke="rgba(255,255,255,0.5)" />
                  <Tooltip contentStyle={{ background: "#111", border: "1px solid #333", borderRadius: 8 }} />
                  <Line type="monotone" dataKey="fundalHeight" name="SFH (cm)" stroke="var(--teal-400)" strokeWidth={3} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="glass" style={{ padding: "20px" }}>
            <h4 style={{ marginBottom: "16px", fontSize: "1rem" }}>Blood Pressure Trend</h4>
            <div style={{ height: "250px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis dataKey="ga" name="GA (weeks)" stroke="rgba(255,255,255,0.5)" />
                  <YAxis stroke="rgba(255,255,255,0.5)" />
                  <Tooltip contentStyle={{ background: "#111", border: "1px solid #333", borderRadius: 8 }} />
                  <Legend />
                  <Line type="monotone" dataKey="systolic" name="Systolic" stroke="var(--red-400)" strokeWidth={2} />
                  <Line type="monotone" dataKey="diastolic" name="Diastolic" stroke="var(--blue-400)" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}


    </div>
  );
}
