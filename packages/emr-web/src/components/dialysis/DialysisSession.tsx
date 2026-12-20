"use client";
/** One dialysis session: pre-dialysis values, intradialytic checks, and completion with URR / Kt/V. */
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { DIALYSIS_COMPLICATIONS, dialysisAlerts, ktvDaugirdas, ureaReductionRatio } from "@emr/shared";

const OBS_EMPTY = { recordedAt: "", systolic: "", diastolic: "", pulse: "", temperature: "", bloodFlow: "", venousPressure: "", arterialPressure: "", tmp: "", ufRemovedMl: "", notes: "" };
const END_EMPTY = { postWeightKg: "", postSystolic: "", postDiastolic: "", postPulse: "", ufAchievedMl: "", preUrea: "", postUrea: "", notes: "", reason: "" };
const n = (v: string) => (v === "" ? null : Number(v));
const hhmm = (d: string) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function DialysisSession({ sessionId, base }: { sessionId: string; base: string }) {
  const { data, refetch } = useQuery<any>({ queryKey: ["dialysis-session", sessionId], queryFn: () => api.get(`/dialysis/sessions/${sessionId}`).then((r) => r.data) });
  const [o, setO] = useState({ ...OBS_EMPTY });
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [e, setE] = useState({ ...END_EMPTY });
  const [complications, setComplications] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  if (!data) return <div style={{ color: "var(--text-muted)" }}>Loading…</div>;
  const s = data.session, p = s.patient, running = s.status === "IN_PROGRESS";
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10 };
  const oIn = (label: string, k: keyof typeof OBS_EMPTY, type = "number") => <div><span style={lbl}>{label}</span><input type={type} step="any" className="form-control" value={o[k]} onChange={(ev) => setO({ ...o, [k]: ev.target.value })} /></div>;
  const eIn = (label: string, k: keyof typeof END_EMPTY, ph = "") => <div><span style={lbl}>{label}</span><input type="number" step="any" className="form-control" value={e[k]} onChange={(ev) => setE({ ...e, [k]: ev.target.value })} placeholder={ph} /></div>;
  const chips = (list: string[], set: (v: string[]) => void) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {DIALYSIS_COMPLICATIONS.map((c) => (
        <button key={c} type="button" className={`btn btn-sm ${list.includes(c) ? "btn-primary" : "btn-secondary"}`} onClick={() => set(list.includes(c) ? list.filter((x) => x !== c) : [...list, c])}>{c}</button>
      ))}
    </div>
  );
  const elapsedH = (Date.now() - new Date(s.startedAt).getTime()) / 3600000;
  const liveAlerts = dialysisAlerts({ systolic: n(o.systolic), preSystolic: s.preSystolic, pulse: n(o.pulse), temperature: n(o.temperature), symptoms });

  const saveObs = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { symptoms };
      for (const [k, v] of Object.entries(o)) if (v !== "") body[k] = k === "recordedAt" ? new Date(v).toISOString() : v;
      const r = await api.post(`/dialysis/sessions/${sessionId}/observations`, body);
      const urgent = r.data.alerts.filter((a: any) => a.level === "URGENT");
      if (urgent.length) toast.error(`${urgent.map((a: any) => a.text).join("; ")} — the doctors have been alerted.`, { duration: 8000 });
      else toast.success("Check saved");
      setO({ ...OBS_EMPTY }); setSymptoms([]); refetch();
    } catch (err: any) { toast.error(err.response?.data?.error || "Could not save"); }
    finally { setBusy(false); }
  };
  const finish = async (abandon: boolean) => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { complications, abandon };
      for (const [k, v] of Object.entries(e)) if (v !== "") body[k] = v;
      const r = await api.post(`/dialysis/sessions/${sessionId}/complete`, body);
      if (abandon) toast.success("Session stopped");
      else toast.success(r.data.urr != null ? `Session completed · URR ${r.data.urr}%${r.data.ktv != null ? ` · Kt/V ${r.data.ktv}` : ""}` : "Session completed");
      refetch();
    } catch (err: any) { toast.error(err.response?.data?.error || "Could not save"); }
    finally { setBusy(false); }
  };

  const hours = s.durationHours ?? elapsedH;
  const liveUrr = ureaReductionRatio(n(e.preUrea), n(e.postUrea));
  const liveKtv = ktvDaugirdas(n(e.preUrea), n(e.postUrea), hours, e.ufAchievedMl ? Number(e.ufAchievedMl) / 1000 : s.preWeightKg && e.postWeightKg ? Math.max(0, s.preWeightKg - Number(e.postWeightKg)) : 0, n(e.postWeightKg));
  const lastUf = [...s.observations].reverse().find((x: any) => x.ufRemovedMl != null)?.ufRemovedMl;

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 16, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
        <div><span style={lbl}>Patient</span><Link href={`${base}/patients/${p.id}`}><strong>{p.firstName} {p.lastName}</strong></Link> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span></div>
        <div><span style={lbl}>Status</span><strong>{s.status.replace("_", " ").toLowerCase()}</strong>{running && <span style={{ color: "var(--text-muted)" }}> · {Math.floor(elapsedH)} h {Math.round((elapsedH % 1) * 60)} min{s.durationHours ? ` of ${s.durationHours} h` : ""}</span>}</div>
        <div><span style={lbl}>Machine</span>{s.machine?.name || "—"}{s.machine?.isolation && s.machine.isolation !== "None" ? ` (${s.machine.isolation})` : ""}</div>
        <div><span style={lbl}>Pre</span>{s.preWeightKg ?? "—"} kg · BP {s.preSystolic ?? "—"}/{s.preDiastolic ?? "—"} · P {s.prePulse ?? "—"}{s.preTemperature ? ` · T ${s.preTemperature}` : ""}</div>
        {data.weightGain && <div><span style={lbl}>Weight gain</span><span style={{ color: data.weightGain.high ? "var(--amber-400)" : undefined }}>{data.weightGain.kg} kg{data.weightGain.percentOfDryWeight != null ? ` (${data.weightGain.percentOfDryWeight}%)` : ""}</span></div>}
        <div><span style={lbl}>Prescription</span>Qb {s.bloodFlow ?? "—"} · Qd {s.dialysateFlow ?? "—"} · {s.dialyser || "—"} · {s.anticoagulation || "—"}</div>
        <div><span style={lbl}>UF goal</span>{s.ufGoalMl ?? "—"} ml{lastUf != null ? <span style={{ color: "var(--text-muted)" }}> (removed {lastUf})</span> : null}</div>
        {s.accessCheck && <div><span style={lbl}>Access</span>{s.accessCheck}</div>}
        {s.billingNote && <div><span style={lbl}>Billing</span>{s.billingNote}</div>}
      </div>

      {/* Intradialytic checks */}
      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <h3 style={{ margin: 0, padding: "12px 16px" }}>Checks during dialysis</h3>
        <table className="emr-table" style={{ fontSize: "0.78rem" }}>
          <thead><tr><th>Time</th><th>BP</th><th>Pulse</th><th>Temp</th><th>Qb</th><th>VP</th><th>AP</th><th>TMP</th><th>UF removed</th><th>Symptoms / notes</th><th>By</th></tr></thead>
          <tbody>
            {s.observations.length === 0 && <tr><td colSpan={11} style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>No checks yet.</td></tr>}
            {s.observations.map((x: any) => (
              <tr key={x.id}>
                <td>{hhmm(x.recordedAt)}</td>
                <td style={{ color: x.systolic != null && x.systolic < 90 ? "var(--red-400)" : undefined }}>{x.systolic ?? "—"}/{x.diastolic ?? "—"}</td>
                <td>{x.pulse ?? ""}</td><td>{x.temperature ?? ""}</td><td>{x.bloodFlow ?? ""}</td><td>{x.venousPressure ?? ""}</td><td>{x.arterialPressure ?? ""}</td><td>{x.tmp ?? ""}</td><td>{x.ufRemovedMl ?? ""}</td>
                <td>{[...(x.symptoms || []), x.notes].filter(Boolean).join("; ")}</td>
                <td>{x.recordedBy?.firstName}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {running && (
          <div style={{ padding: 16, display: "grid", gap: 10 }}>
            <div style={grid}>
              {oIn("Time", "recordedAt", "datetime-local")}
              {oIn("BP systolic", "systolic")}{oIn("BP diastolic", "diastolic")}{oIn("Pulse", "pulse")}{oIn("Temp °C", "temperature")}
              {oIn("Blood flow", "bloodFlow")}{oIn("Venous P", "venousPressure")}{oIn("Arterial P", "arterialPressure")}{oIn("TMP", "tmp")}{oIn("UF removed ml", "ufRemovedMl")}
            </div>
            <div><span style={lbl}>Symptoms</span>{chips(symptoms, setSymptoms)}</div>
            <div><span style={lbl}>Notes</span><input className="form-control" value={o.notes} onChange={(ev) => setO({ ...o, notes: ev.target.value })} placeholder="e.g. UF paused, 200 ml saline given" /></div>
            {liveAlerts.map((a, i) => <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text}{a.level === "URGENT" ? " — doctors will be alerted on save" : ""}</div>)}
            <div><button className="btn btn-primary" disabled={busy} onClick={saveObs}>Save check</button></div>
          </div>
        )}
      </div>

      {/* End of session */}
      {running ? (
        <div className="glass" style={{ padding: 16, display: "grid", gap: 10 }}>
          <h3 style={{ margin: 0 }}>End of session</h3>
          <div style={grid}>
            {eIn("Post weight kg", "postWeightKg")}{eIn("BP systolic", "postSystolic")}{eIn("BP diastolic", "postDiastolic")}{eIn("Pulse", "postPulse")}
            {eIn("UF achieved ml", "ufAchievedMl", lastUf != null ? String(lastUf) : "")}{eIn("Pre urea", "preUrea", "mmol/L")}{eIn("Post urea", "postUrea", "mmol/L")}
          </div>
          {(liveUrr != null || liveKtv != null) && (
            <div>URR <strong style={{ color: liveUrr != null && liveUrr < 65 ? "var(--red-400)" : "var(--green-400)" }}>{liveUrr ?? "—"}%</strong> · Kt/V <strong style={{ color: liveKtv != null && liveKtv < 1.2 ? "var(--red-400)" : "var(--green-400)" }}>{liveKtv ?? "—"}</strong> <span style={{ color: "var(--text-muted)" }}>(targets: URR ≥ 65 %, Kt/V ≥ 1.2)</span></div>
          )}
          <div><span style={lbl}>Complications</span>{chips(complications, setComplications)}</div>
          <div><span style={lbl}>Notes</span><textarea className="form-control" rows={2} value={e.notes} onChange={(ev) => setE({ ...e, notes: ev.target.value })} /></div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn btn-primary" disabled={busy} onClick={() => finish(false)}>Complete session</button>
            <span style={{ color: "var(--text-muted)", marginLeft: 16 }}>or stop early:</span>
            <input className="form-control" style={{ width: 260 }} value={e.reason} onChange={(ev) => setE({ ...e, reason: ev.target.value })} placeholder="Reason (e.g. persistent hypotension)" />
            <button className="btn btn-danger btn-sm" disabled={busy || !e.reason.trim()} onClick={() => finish(true)}>Stop session</button>
          </div>
        </div>
      ) : (
        <div className="glass" style={{ padding: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
          <div><span style={lbl}>Ended</span>{s.endedAt ? new Date(s.endedAt).toLocaleString("en-GB") : "—"}{s.endedBy ? ` by ${s.endedBy.firstName}` : ""}</div>
          <div><span style={lbl}>Post</span>{s.postWeightKg ?? "—"} kg · BP {s.postSystolic ?? "—"}/{s.postDiastolic ?? "—"}</div>
          <div><span style={lbl}>UF achieved</span>{s.ufAchievedMl ?? "—"} ml</div>
          <div><span style={lbl}>Adequacy</span>URR {s.urr ?? "—"}% · Kt/V {s.ktv ?? "—"}{data.adequacy && <div style={{ color: data.adequacy === "ADEQUATE" ? "var(--green-400)" : "var(--red-400)", fontWeight: 600 }}>{data.adequacy === "ADEQUATE" ? "Adequate" : "Below target"}</div>}</div>
          {(s.complications || []).length > 0 && <div><span style={lbl}>Complications</span>{s.complications.join(", ")}</div>}
          {s.notes && <div style={{ gridColumn: "1 / -1" }}><span style={lbl}>Notes</span><span style={{ whiteSpace: "pre-wrap" }}>{s.notes}</span></div>}
        </div>
      )}
    </div>
  );
}
