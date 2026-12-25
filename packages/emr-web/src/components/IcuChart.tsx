"use client";
/**
 * ICU / HDU chart for one admission: the critical-care stay (doctors start, change
 * level, end), hourly observations with GCS, ventilation and fluids, the running
 * fluid balance, infusions, and the daily SOFA score. Data: /api/icu.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import {
  ICU_OXYGEN_DEVICES, ICU_VENT_MODES, RASS_SCALE, SOFA_CVS_OPTIONS, calculateSofa, gcsTotal, icuAlerts, meanArterialPressure,
} from "@emr/shared";

const EMPTY = {
  recordedAt: "", heartRate: "", bloodPressureSystolic: "", bloodPressureDiastolic: "", respiratoryRate: "", spo2: "", temperature: "", cvp: "",
  gcsEye: "", gcsVerbal: "", gcsMotor: "", pupils: "", rass: "", painScore: "",
  oxygenDevice: "", fio2: "", oxygenFlowLMin: "", ventMode: "", peep: "", tidalVolumeMl: "", setRate: "", peakPressure: "",
  ivIntakeMl: "", enteralIntakeMl: "", oralIntakeMl: "", urineMl: "", drainMl: "", ngMl: "", otherOutputMl: "", bloodGlucose: "", notes: "",
};
const SOFA_EMPTY = { pao2Fio2: "", respiratorySupport: "", plateletsK: "", bilirubinUmolL: "", cardiovascular: "", gcs: "", creatinineUmolL: "", urineMl24h: "" };
const INF_EMPTY = { drug: "", concentration: "", rateMlHr: "", dose: "" };
const OUTCOMES = ["Stepped down to ward", "Transferred out", "Discharged", "Died"];
const n = (v: string) => (v === "" ? null : Number(v));
const dt = (d: string) => new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function IcuChart({ admissionId, canPrescribe }: { admissionId: string; canPrescribe: boolean }) {
  const { data, refetch } = useQuery<any>({
    queryKey: ["icu", admissionId],
    queryFn: () => api.get(`/icu/admissions/${admissionId}`).then((r) => r.data),
    enabled: !!admissionId,
  });
  const [f, setF] = useState({ ...EMPTY });
  const [sofa, setSofa] = useState({ ...SOFA_EMPTY });
  const [inf, setInf] = useState({ ...INF_EMPTY });
  const [start, setStart] = useState({ level: "ICU", reason: "" });
  const [outcome, setOutcome] = useState("");
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [tab, setTab] = useState<"record" | "chart" | "infusions" | "sofa">("record");

  if (!data) return <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading ICU chart…</div>;
  const stay = data.currentStay, s = data.summary;
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10 };

  const call = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); toast.success(ok); await refetch(); return r; }
    catch (err: any) { toast.error(err.response?.data?.error || "Could not save"); if (err.response?.status === 409) await refetch(); return null; }
    finally { setBusy(false); }
  };

  // ── Not in ICU ───────────────────────────────────────────────────────────────
  if (!stay) {
    const past = data.stays as any[];
    return (
      <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
        <div className="glass" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Not currently in ICU / HDU</h3>
          {canPrescribe ? (
            data.admission.status === "DISCHARGED" ? <p style={{ color: "var(--text-muted)" }}>This patient has been discharged.</p> : (
              <div style={{ display: "grid", gridTemplateColumns: "140px 1fr auto", gap: 10, alignItems: "end" }}>
                <div><span style={lbl}>Level</span><select className="form-control" value={start.level} onChange={(e) => setStart({ ...start, level: e.target.value })}><option value="ICU">ICU</option><option value="HDU">HDU</option></select></div>
                <div><span style={lbl}>Reason</span><input className="form-control" value={start.reason} onChange={(e) => setStart({ ...start, reason: e.target.value })} placeholder="e.g. Severe pre-eclampsia, post-op ventilation" /></div>
                <button className="btn btn-primary" disabled={busy} onClick={() => call(() => api.post(`/icu/admissions/${admissionId}/stays`, start), `Moved into ${start.level}`)}>Move into {start.level}</button>
              </div>
            )
          ) : <p style={{ color: "var(--text-muted)" }}>A doctor moves the patient into ICU or HDU from here. Transfer the bed the usual way if the patient changes ward.</p>}
        </div>
        {data.infusions.length > 0 && (
          <div className="glass" style={{ padding: 16 }}>
            <h4 style={{ marginTop: 0 }}>Earlier infusions</h4>
            {data.infusions.map((i: any) => (
              <div key={i.id} style={{ marginTop: 8 }}>
                <strong>{i.drug}</strong> {i.concentration ? `(${i.concentration})` : ""}: {dt(i.startedAt)} → {i.stoppedAt ? dt(i.stoppedAt) : "Stop not recorded"}{i.stoppedBy ? ` · stopped by ${i.stoppedBy.firstName} ${i.stoppedBy.lastName}` : ""}
                <InfusionHistory inf={i} />
              </div>
            ))}
          </div>
        )}
        {past.length > 0 && (
          <div className="glass" style={{ padding: 16 }}>
            <h4 style={{ marginTop: 0 }}>Earlier ICU / HDU stays</h4>
            {past.map((p) => <div key={p.id}>{p.level}: {dt(p.startedAt)} → {p.endedAt ? dt(p.endedAt) : "—"} · {p.outcome || ""}{p.reason ? ` · ${p.reason}` : ""}</div>)}
          </div>
        )}
      </div>
    );
  }

  // ── Observation form ─────────────────────────────────────────────────────────
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const fld = (label: string, k: keyof typeof EMPTY, ph = "", type = "number") => (
    <div><span style={lbl}>{label}</span><input type={type} step="any" className="form-control" value={f[k]} onChange={set(k)} placeholder={ph} /></div>
  );
  const sel = (label: string, k: keyof typeof EMPTY, opts: readonly (string | { value: number | string; label: string })[]) => (
    <div><span style={lbl}>{label}</span><select className="form-control" value={f[k]} onChange={set(k)}><option value="">—</option>{opts.map((o) => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
  );
  const gcs = gcsTotal(n(f.gcsEye), f.gcsVerbal === "T" ? "T" : n(f.gcsVerbal), n(f.gcsMotor));
  const liveMap = meanArterialPressure(n(f.bloodPressureSystolic), n(f.bloodPressureDiastolic));
  const liveAlerts = icuAlerts({
    heartRate: n(f.heartRate), bloodPressureSystolic: n(f.bloodPressureSystolic), bloodPressureDiastolic: n(f.bloodPressureDiastolic),
    respiratoryRate: n(f.respiratoryRate), spo2: n(f.spo2), temperature: n(f.temperature), bloodGlucose: n(f.bloodGlucose),
    gcs: gcs.total, previousGcs: s.latest.gcs,
  });
  const ventilated = f.oxygenDevice === "Ventilator" || f.oxygenDevice === "BiPAP" || f.oxygenDevice === "CPAP";

  const saveObs = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(f)) if (v !== "") payload[k] = k === "recordedAt" ? new Date(v).toISOString() : v;
      const r = await api.post(`/icu/admissions/${admissionId}/observations`, payload);
      const urgent = (r.data.alerts || []).filter((a: any) => a.level === "URGENT");
      if (urgent.length) toast.error(`${urgent.map((a: any) => a.text).join("; ")} — the doctors have been alerted.`, { duration: 8000 });
      else toast.success("Observations saved");
      setF({ ...EMPTY, oxygenDevice: f.oxygenDevice, fio2: f.fio2, ventMode: f.ventMode, peep: f.peep, tidalVolumeMl: f.tidalVolumeMl, setRate: f.setRate });
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Could not save");
    } finally { setBusy(false); }
  };

  // ── SOFA ─────────────────────────────────────────────────────────────────────
  const sofaLive = calculateSofa({
    pao2Fio2: n(sofa.pao2Fio2), respiratorySupport: sofa.respiratorySupport === "true", plateletsK: n(sofa.plateletsK),
    bilirubinUmolL: n(sofa.bilirubinUmolL), cardiovascular: n(sofa.cardiovascular), gcs: n(sofa.gcs),
    creatinineUmolL: n(sofa.creatinineUmolL), urineMl24h: n(sofa.urineMl24h),
  });
  const prefillSofa = () => setSofa((x) => ({
    ...x,
    gcs: x.gcs || (s.latest.gcs != null ? String(s.latest.gcs) : ""),
    urineMl24h: x.urineMl24h || (s.balance24h.urineMl ? String(s.balance24h.urineMl) : ""),
    respiratorySupport: x.respiratorySupport || (["Ventilator", "CPAP", "BiPAP"].includes(s.latest.oxygenDevice) ? "true" : ""),
    cardiovascular: x.cardiovascular || (s.latest.map != null && s.latest.map < 70 && s.runningInfusions === 0 ? "1" : ""),
  }));
  const sofaFld = (label: string, k: keyof typeof SOFA_EMPTY, ph = "") => (
    <div><span style={lbl}>{label}</span><input type="number" step="any" className="form-control" value={sofa[k]} onChange={(e) => setSofa({ ...sofa, [k]: e.target.value })} placeholder={ph} /></div>
  );

  const obs = [...data.observations].reverse();
  const shown = showAll ? obs : obs.slice(0, 24);
  const days = Math.floor((Date.now() - new Date(stay.startedAt).getTime()) / 86400000);
  const running = data.infusions.filter((i: any) => !i.stoppedAt);
  const stopped = data.infusions.filter((i: any) => i.stoppedAt);

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      {/* Stay header */}
      <div className="glass" style={{ padding: 16, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
        <div><span style={lbl}>Unit</span><span className={`badge ${stay.level === "ICU" ? "badge-red" : "badge-amber"}`} style={{ fontSize: "0.9rem" }}>{stay.level}</span> <span style={{ color: "var(--text-muted)" }}>day {days + 1}</span></div>
        <div><span style={lbl}>Since</span><strong>{dt(stay.startedAt)}</strong></div>
        {stay.reason && <div><span style={lbl}>Reason</span>{stay.reason}</div>}
        <div><span style={lbl}>Balance 24 h</span><strong style={{ color: s.balance24h.balanceMl > 0 ? "var(--teal-400)" : "var(--amber-400)" }}>{s.balance24h.balanceMl > 0 ? "+" : ""}{s.balance24h.balanceMl} ml</strong> <span style={{ color: "var(--text-muted)" }}>(in {s.balance24h.intakeMl} / out {s.balance24h.outputMl}, urine {s.balance24h.urineMl})</span></div>
        <div><span style={lbl}>Since admission to unit</span>{s.balanceTotal.balanceMl > 0 ? "+" : ""}{s.balanceTotal.balanceMl} ml</div>
        {s.sofa && <div><span style={lbl}>SOFA</span><strong>{s.sofa.total}</strong>{s.sofa.previous != null && <span style={{ color: "var(--text-muted)" }}> (previous {s.sofa.previous})</span>}</div>}
        {canPrescribe && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => call(() => api.patch(`/icu/stays/${stay.id}`, { level: stay.level === "ICU" ? "HDU" : "ICU" }), `Changed to ${stay.level === "ICU" ? "HDU" : "ICU"}`)}>
              Change to {stay.level === "ICU" ? "HDU" : "ICU"}
            </button>
            <select className="form-control" style={{ width: 180 }} value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="">End stay: outcome…</option>{OUTCOMES.map((o) => <option key={o}>{o}</option>)}</select>
            <button className="btn btn-danger btn-sm" disabled={busy || !outcome} onClick={() => call(() => api.patch(`/icu/stays/${stay.id}`, { end: true, outcome }), "ICU / HDU stay ended")}>End stay</button>
          </div>
        )}
      </div>

      {s.alerts.length > 0 && (
        <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--red-400)" }}>
          {s.alerts.map((a: any, i: number) => <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text}</div>)}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {([["record", "Record observations"], ["chart", `Chart (${obs.length})`], ["infusions", `Infusions (${running.length} running)`], ["sofa", "Daily SOFA"]] as const).map(([k, label]) => (
          <button key={k} type="button" className={`btn btn-sm ${tab === k ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {/* Hourly observations */}
      {tab === "record" && (
      <form className="glass" style={{ padding: 16, display: "grid", gap: 12 }} onSubmit={saveObs}>
        <h3 style={{ margin: 0 }}>Record observations</h3>
        <div style={grid}>
          {fld("Time", "recordedAt", "", "datetime-local")}
          {fld("Heart rate", "heartRate", "bpm")}
          {fld("BP systolic", "bloodPressureSystolic", "mmHg")}
          {fld("BP diastolic", "bloodPressureDiastolic", "mmHg")}
          <div><span style={lbl}>MAP</span><strong style={{ lineHeight: "36px", color: liveMap != null && liveMap < 65 ? "var(--red-400)" : undefined }}>{liveMap ?? "—"}</strong></div>
          {fld("Resp. rate", "respiratoryRate", "/min")}
          {fld("SpO₂ %", "spo2")}
          {fld("Temp °C", "temperature")}
          {fld("CVP", "cvp", "cmH₂O")}
          {fld("Glucose", "bloodGlucose", "mmol/L")}
        </div>
        <div style={grid}>
          {sel("GCS eyes", "gcsEye", ["4", "3", "2", "1"])}
          {sel("GCS verbal", "gcsVerbal", ["5", "4", "3", "2", "1", { value: "T", label: "T (intubated)" }])}
          {sel("GCS motor", "gcsMotor", ["6", "5", "4", "3", "2", "1"])}
          <div><span style={lbl}>GCS</span><strong style={{ lineHeight: "36px" }}>{gcs.text ?? "—"}</strong></div>
          {fld("Pupils", "pupils", "L 3 R, R 3 R", "text")}
          {sel("Sedation (RASS)", "rass", RASS_SCALE)}
          {fld("Pain 0–10", "painScore")}
        </div>
        <div style={grid}>
          {sel("Oxygen / support", "oxygenDevice", ICU_OXYGEN_DEVICES)}
          {fld("FiO₂ %", "fio2")}
          {!ventilated && fld("Flow L/min", "oxygenFlowLMin")}
          {ventilated && sel("Vent mode", "ventMode", ICU_VENT_MODES)}
          {ventilated && fld("PEEP", "peep", "cmH₂O")}
          {f.oxygenDevice === "Ventilator" && fld("Tidal vol. ml", "tidalVolumeMl")}
          {f.oxygenDevice === "Ventilator" && fld("Set rate", "setRate")}
          {ventilated && fld("Peak pressure", "peakPressure", "cmH₂O")}
        </div>
        <div style={grid}>
          {fld("IV in ml", "ivIntakeMl")}
          {fld("Enteral in ml", "enteralIntakeMl")}
          {fld("Oral in ml", "oralIntakeMl")}
          {fld("Urine ml", "urineMl")}
          {fld("Drain ml", "drainMl")}
          {fld("NG out ml", "ngMl")}
          {fld("Other out ml", "otherOutputMl")}
        </div>
        <div><span style={lbl}>Notes</span><textarea className="form-control" rows={2} value={f.notes} onChange={set("notes")} /></div>
        {liveAlerts.length > 0 && liveAlerts.map((a, i) => <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text}{a.level === "URGENT" ? " — doctors will be alerted on save" : ""}</div>)}
        <div><button className="btn btn-primary" disabled={busy} type="submit">Save observations</button></div>
      </form>
      )}

      {/* Chart history */}
      {tab === "chart" && (
      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <div style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between" }}><h3 style={{ margin: 0 }}>Chart</h3>{obs.length > 24 && <button className="btn btn-secondary btn-sm" onClick={() => setShowAll(!showAll)}>{showAll ? "Last 24 entries" : `Show all ${obs.length}`}</button>}</div>
        <table className="emr-table" style={{ fontSize: "0.76rem" }}>
          <thead><tr><th>Time</th><th>HR</th><th>BP (MAP)</th><th>RR</th><th>SpO₂</th><th>T</th><th>GCS</th><th>RASS</th><th>Support</th><th>In</th><th>Out</th><th>Glu</th><th>By</th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={13} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>No observations yet.</td></tr>}
            {shown.map((o: any) => {
              const map = meanArterialPressure(o.bloodPressureSystolic, o.bloodPressureDiastolic);
              const inn = (o.ivIntakeMl || 0) + (o.enteralIntakeMl || 0) + (o.oralIntakeMl || 0);
              const out = (o.urineMl || 0) + (o.drainMl || 0) + (o.ngMl || 0) + (o.otherOutputMl || 0);
              return (
                <tr key={o.id} title={o.notes || undefined}>
                  <td>{dt(o.recordedAt)}</td>
                  <td>{o.heartRate ?? ""}</td>
                  <td style={{ color: map != null && map < 65 ? "var(--red-400)" : undefined }}>{o.bloodPressureSystolic != null ? `${o.bloodPressureSystolic}/${o.bloodPressureDiastolic ?? "?"}` : ""}{map != null ? ` (${map})` : ""}</td>
                  <td>{o.respiratoryRate ?? ""}</td>
                  <td style={{ color: o.spo2 != null && o.spo2 < 90 ? "var(--red-400)" : undefined }}>{o.spo2 ?? ""}</td>
                  <td>{o.temperature ?? ""}</td>
                  <td>{o.gcsTotal != null ? `${o.gcsTotal}${o.gcsVerbal === "T" ? "T" : ""}` : ""}</td>
                  <td>{o.rass ?? ""}</td>
                  <td>{[o.oxygenDevice, o.fio2 ? `${o.fio2}%` : null, o.ventMode, o.peep != null ? `PEEP ${o.peep}` : null].filter(Boolean).join(" · ")}</td>
                  <td>{inn || ""}</td>
                  <td>{out || ""}{o.urineMl != null ? <span style={{ color: "var(--text-muted)" }}> (U {o.urineMl})</span> : null}</td>
                  <td>{o.bloodGlucose ?? ""}</td>
                  <td>{o.recordedBy ? `${o.recordedBy.firstName} ${o.recordedBy.lastName?.[0] ?? ""}.` : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}

      {/* Infusions */}
      {tab === "infusions" && (
      <div className="glass" style={{ padding: 16, display: "grid", gap: 10 }}>
        <h3 style={{ margin: 0 }}>Infusions</h3>
        {running.length === 0 && <div style={{ color: "var(--text-muted)" }}>No infusions running.</div>}
        {running.map((i: any) => (
          <InfusionRow key={i.id} inf={i} busy={busy} onChange={(body, ok) => call(() => api.patch(`/icu/infusions/${i.id}`, body), ok)} />
        ))}
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1.5fr 1fr 1.5fr auto", gap: 8, alignItems: "end" }}>
          <div><span style={lbl}>Drug</span><input className="form-control" value={inf.drug} onChange={(e) => setInf({ ...inf, drug: e.target.value })} placeholder="e.g. Noradrenaline" /></div>
          <div><span style={lbl}>Concentration</span><input className="form-control" value={inf.concentration} onChange={(e) => setInf({ ...inf, concentration: e.target.value })} placeholder="4 mg in 50 ml" /></div>
          <div><span style={lbl}>Rate ml/h</span><input type="number" step="any" className="form-control" value={inf.rateMlHr} onChange={(e) => setInf({ ...inf, rateMlHr: e.target.value })} /></div>
          <div><span style={lbl}>Dose</span><input className="form-control" value={inf.dose} onChange={(e) => setInf({ ...inf, dose: e.target.value })} placeholder="0.05 µg/kg/min" /></div>
          <button className="btn btn-primary" disabled={busy || !inf.drug} onClick={async () => { if (await call(() => api.post(`/icu/admissions/${admissionId}/infusions`, inf), "Infusion started")) setInf({ ...INF_EMPTY }); }}>Start</button>
        </div>
        {stopped.length > 0 && <details><summary style={{ cursor: "pointer", color: "var(--text-muted)" }}>Stopped infusions ({stopped.length})</summary>{stopped.map((i: any) => (
          <div key={i.id} style={{ marginTop: 8 }}>
            <strong>{i.drug}</strong> {i.concentration ? `(${i.concentration})` : ""}: {dt(i.startedAt)} → {dt(i.stoppedAt)}{i.stoppedBy ? ` · stopped by ${i.stoppedBy.firstName} ${i.stoppedBy.lastName}` : ""}
            <InfusionHistory inf={i} />
          </div>
        ))}</details>}
      </div>
      )}

      {/* SOFA */}
      {tab === "sofa" && (
      <div className="glass" style={{ padding: 16, display: "grid", gap: 10 }}>
        <h3 style={{ margin: 0 }}>Daily SOFA score</h3>
        {canPrescribe && (
          <>
            <div style={grid}>
              {sofaFld("PaO₂/FiO₂", "pao2Fio2", "e.g. 80 ÷ 0.4 = 200")}
              <div><span style={lbl}>Ventilated / CPAP</span><select className="form-control" value={sofa.respiratorySupport} onChange={(e) => setSofa({ ...sofa, respiratorySupport: e.target.value })}><option value="">—</option><option value="true">Yes</option><option value="false">No</option></select></div>
              {sofaFld("Platelets ×10⁹/L", "plateletsK")}
              {sofaFld("Bilirubin µmol/L", "bilirubinUmolL")}
              <div style={{ gridColumn: "span 2" }}><span style={lbl}>Cardiovascular</span><select className="form-control" value={sofa.cardiovascular} onChange={(e) => setSofa({ ...sofa, cardiovascular: e.target.value })}><option value="">—</option>{SOFA_CVS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
              {sofaFld("GCS", "gcs")}
              {sofaFld("Creatinine µmol/L", "creatinineUmolL")}
              {sofaFld("Urine ml / 24 h", "urineMl24h")}
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <button className="btn btn-secondary btn-sm" type="button" onClick={prefillSofa}>Fill GCS, urine and support from the chart</button>
              <span>Score: <strong>{sofaLive.total}</strong> <span style={{ color: "var(--text-muted)" }}>(resp {sofaLive.respiratory}, coag {sofaLive.coagulation}, liver {sofaLive.liver}, CVS {sofaLive.cardiovascular}, CNS {sofaLive.cns}, renal {sofaLive.renal})</span></span>
              {sofaLive.missing.length > 0 && sofaLive.missing.length < 6 && <span style={{ color: "var(--amber-400)" }}>Not entered (scored 0): {sofaLive.missing.join(", ")}</span>}
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={async () => { if (await call(() => api.post(`/icu/admissions/${admissionId}/sofa`, sofa), "SOFA score saved")) setSofa({ ...SOFA_EMPTY }); }}>Save SOFA</button>
            </div>
          </>
        )}
        {data.sofa.length === 0 ? <div style={{ color: "var(--text-muted)" }}>No SOFA scores yet{canPrescribe ? "" : " (recorded by the doctor)"}.</div> : (
          <table className="emr-table" style={{ fontSize: "0.78rem" }}>
            <thead><tr><th>Date</th><th>Total</th><th>Resp</th><th>Coag</th><th>Liver</th><th>CVS</th><th>CNS</th><th>Renal</th><th>Not entered</th><th>By</th></tr></thead>
            <tbody>
              {[...data.sofa].reverse().map((x: any) => (
                <tr key={x.id}><td>{dt(x.assessedAt)}</td><td><strong>{x.total}</strong></td><td>{x.breakdown.respiratory}</td><td>{x.breakdown.coagulation}</td><td>{x.breakdown.liver}</td><td>{x.breakdown.cardiovascular}</td><td>{x.breakdown.cns}</td><td>{x.breakdown.renal}</td><td style={{ color: "var(--text-muted)" }}>{(x.breakdown.missing || []).join(", ")}</td><td>{x.recordedBy?.firstName} {x.recordedBy?.lastName}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      )}
    </div>
  );
}

/** Every start, rate/dose change and stop of an infusion: when, old → new, who, why. */
function InfusionHistory({ inf, open = false }: { inf: any; open?: boolean }) {
  const rows: any[] = inf.changes || [];
  if (!rows.length) return inf.notes ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "pre-line" }}>{inf.notes}</div> : null;
  const rate = (v: any) => (v == null ? "?" : `${v} ml/h`);
  const what = (c: any) =>
    c.action === "START" ? `Started${c.toRateMlHr == null ? " (initial rate not recorded)" : ` at ${rate(c.toRateMlHr)}`}${c.toDose ? ` (${c.toDose})` : ""}`
    : c.action === "STOP" ? `Stopped (was ${rate(c.fromRateMlHr)}${c.fromDose ? `, ${c.fromDose}` : ""})`
    : `${rate(c.fromRateMlHr)} → ${rate(c.toRateMlHr)}${c.toDose && c.toDose !== c.fromDose ? ` · dose ${c.fromDose || "—"} → ${c.toDose}` : ""}`;
  return (
    <>
    {inf.notes && <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "pre-line" }}>{inf.notes}</div>}
    <details open={open} style={{ fontSize: "0.75rem", marginTop: 2 }}>
      <summary style={{ cursor: "pointer", color: "var(--text-muted)" }}>Rate history ({rows.length})</summary>
      <table className="emr-table" style={{ fontSize: "0.75rem", marginTop: 4 }}>
        <thead><tr><th>Time</th><th>Change</th><th>By</th><th>Reason</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td style={{ whiteSpace: "nowrap" }}>{new Date(c.changedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
              <td>{what(c)}</td>
              <td>{c.changedBy ? `${c.changedBy.firstName} ${c.changedBy.lastName}` : "—"}</td>
              <td>{c.reason || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
    </>
  );
}

function InfusionRow({ inf, busy, onChange }: { inf: any; busy: boolean; onChange: (body: any, ok: string) => Promise<any> }) {
  const [rate, setRate] = useState("");
  const [dose, setDose] = useState("");
  const [reason, setReason] = useState("");
  return (
    <div style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
    <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1.5fr 1.5fr auto auto", gap: 8, alignItems: "center" }}>
      <div><strong>{inf.drug}</strong> {inf.concentration && <span style={{ color: "var(--text-muted)" }}>({inf.concentration})</span>}<div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>since {new Date(inf.startedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} · now {inf.rateMlHr ?? "?"} ml/h{inf.dose ? ` · ${inf.dose}` : ""}</div></div>
      <input type="number" step="any" className="form-control" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="new ml/h" />
      <input className="form-control" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="new dose (optional)" />
      <input className="form-control" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="reason (optional)" />
      <button className="btn btn-secondary btn-sm" disabled={busy || (rate === "" && dose === "")} onClick={async () => { if (await onChange({ rateMlHr: rate, dose, reason }, "Change recorded")) { setRate(""); setDose(""); setReason(""); } }}>Change</button>
      <button className="btn btn-danger btn-sm" disabled={busy} onClick={async () => { if (await onChange({ stop: true, reason }, "Infusion stopped")) setReason(""); }}>Stop</button>
    </div>
    <InfusionHistory inf={inf} />
    </div>
  );
}
