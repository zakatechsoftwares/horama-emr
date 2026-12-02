"use client";
/**
 * Newborn (SCBU) chart for an admitted baby: birth details and gestation, alerts,
 * observations / feeds / output entry and history, intake against the day-of-life
 * target, weight change from birth, and bilirubin plotted against the NICE
 * phototherapy and exchange thresholds. Data: /api/neonatal.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { BILIRUBIN_MGDL_TO_UMOL, bilirubinLevel, bilirubinThresholds, formatAge, newbornAlerts, type BilirubinLevel } from "@emr/shared";

const BILI_COLOR: Record<BilirubinLevel, string> = { BELOW: "var(--green-400)", NEAR_PHOTOTHERAPY: "var(--amber-400)", PHOTOTHERAPY: "#fb923c", EXCHANGE: "var(--red-400)" };
const BILI_LABEL: Record<BilirubinLevel, string> = { BELOW: "Below treatment line", NEAR_PHOTOTHERAPY: "Within 50 of phototherapy line", PHOTOTHERAPY: "Above phototherapy line", EXCHANGE: "At/above EXCHANGE line" };
const gaLabel = (g: number | null | undefined) => (g == null ? "—" : `${Math.floor(g)}+${Math.round((g % 1) * 10)} weeks`);
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

const EMPTY = { recordedAt: "", temperature: "", heartRate: "", respiratoryRate: "", spo2: "", oxygen: "", bloodGlucose: "", weightG: "", feedType: "", feedVolumeMl: "", ivFluidMl: "", vomitAspirate: "", urine: "", stool: "", jaundice: "", apnoea: "", phototherapy: "", cotOrIncubator: "", notes: "" };

export function NewbornChart({ admissionId }: { admissionId: string }) {
  const { data, refetch } = useQuery<any>({
    queryKey: ["neonatal", admissionId],
    queryFn: () => api.get(`/neonatal/admissions/${admissionId}`).then((r) => r.data),
    enabled: !!admissionId,
  });
  const [f, setF] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);
  const [bili, setBili] = useState({ value: "", unit: "UMOL", measuredAt: "", method: "SERUM" });
  const [gaEdit, setGaEdit] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  if (!data) return <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading newborn chart…</div>;
  const p = data.patient, s = data.summary;
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const liveAlerts = newbornAlerts({
    temperature: f.temperature ? Number(f.temperature) : null, heartRate: f.heartRate ? Number(f.heartRate) : null,
    respiratoryRate: f.respiratoryRate ? Number(f.respiratoryRate) : null, spo2: f.spo2 ? Number(f.spo2) : null,
    bloodGlucose: f.bloodGlucose ? Number(f.bloodGlucose) : null, apnoea: f.apnoea === "true",
  });

  const saveObs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(f)) if (v !== "") payload[k] = k === "recordedAt" ? new Date(v).toISOString() : v;
      const r = await api.post(`/neonatal/admissions/${admissionId}/observations`, payload);
      const urgent = (r.data.alerts || []).filter((a: any) => a.level === "URGENT");
      if (urgent.length) toast.error(`${urgent.map((a: any) => a.text).join("; ")} — the doctors have been alerted.`, { duration: 8000 });
      else toast.success("Observations saved");
      setF({ ...EMPTY });
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const saveBili = async () => {
    try {
      const r = await api.post(`/neonatal/patients/${p.id}/bilirubin`, { ...bili, measuredAt: bili.measuredAt ? new Date(bili.measuredAt).toISOString() : undefined, admissionId });
      const lvl = r.data.level as BilirubinLevel | null;
      if (lvl === "EXCHANGE" || lvl === "PHOTOTHERAPY") toast.error(`${BILI_LABEL[lvl]} — the doctors have been alerted.`, { duration: 8000 });
      else toast.success("Bilirubin saved");
      setBili({ value: "", unit: bili.unit, measuredAt: "", method: bili.method });
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Could not save");
    }
  };

  const saveGa = async () => {
    try {
      await api.patch(`/neonatal/patients/${p.id}/birth`, { gestationAtBirthWeeks: gaEdit === "" ? null : gaEdit });
      setGaEdit(null);
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Could not save");
    }
  };

  // Bilirubin chart
  const points = (data.bilirubin || []).map((b: any) => ({ ...b, h: (new Date(b.measuredAt).getTime() - new Date(p.dob).getTime()) / 3600000 }));
  const maxH = Math.max(120, ...points.map((x: any) => x.h + 24));
  const W = 560, H = 230, P = { l: 40, r: 70, t: 10, b: 28 };
  const thr = Array.from({ length: Math.ceil(maxH / 3) + 1 }, (_, i) => i * 3).map((h) => ({ h, ...bilirubinThresholds(h, data.gestationWeeks) }));
  const yMax = Math.max(...thr.map((t) => t.exchange), ...points.map((x: any) => x.valueUmolL)) * 1.08;
  const x = (h: number) => P.l + (h / maxH) * (W - P.l - P.r);
  const y = (v: number) => H - P.b - (v / yMax) * (H - P.t - P.b);
  const line = (k: "phototherapy" | "exchange") => thr.map((t) => `${x(t.h)},${y(t[k])}`).join(" ");
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const fld = (label: string, k: keyof typeof EMPTY, ph = "", type = "number") => (
    <div><span style={lbl}>{label}</span><input type={type} step="any" className="form-control" value={f[k]} onChange={set(k)} placeholder={ph} /></div>
  );
  const sel = (label: string, k: keyof typeof EMPTY, opts: string[]) => (
    <div><span style={lbl}>{label}</span><select className="form-control" value={f[k]} onChange={set(k)}><option value="">—</option>{opts.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
  );
  const yn = (label: string, k: keyof typeof EMPTY) => (
    <div><span style={lbl}>{label}</span><select className="form-control" value={f[k]} onChange={set(k)}><option value="">—</option><option value="true">Yes</option><option value="false">No</option></select></div>
  );

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      {/* Header */}
      <div className="glass" style={{ padding: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <div><span style={lbl}>Age</span><strong>{s.ageHours != null && s.ageHours < 96 ? `${s.ageHours} hours` : formatAge(p.dob)}</strong></div>
        <div>
          <span style={lbl}>Gestation at birth</span>
          {gaEdit === null ? (
            <span><strong>{gaLabel(data.gestationWeeks)}</strong>{data.gestationSource === "LMP" && <span style={{ color: "var(--text-muted)" }}> (from mother&apos;s LMP)</span>} <button type="button" onClick={() => setGaEdit(data.gestationWeeks != null ? String(data.gestationWeeks) : "")} style={{ background: "none", border: "none", color: "var(--teal-400)", cursor: "pointer", fontSize: "0.75rem", padding: 0 }}>edit</button></span>
          ) : (
            <span style={{ display: "flex", gap: 4 }}><input className="form-control" style={{ width: 80, padding: "2px 6px" }} value={gaEdit} onChange={(e) => setGaEdit(e.target.value)} placeholder="36.3" /><button type="button" className="btn btn-primary btn-sm" onClick={saveGa}>Save</button></span>
          )}
        </div>
        <div><span style={lbl}>Birth weight</span><strong>{data.birthWeightG ? `${data.birthWeightG} g` : "—"}</strong></div>
        <div>
          <span style={lbl}>Current weight</span>
          <strong>{s.latestWeightG ? `${s.latestWeightG} g` : "—"}</strong>
          {s.weightChangePercent != null && <span style={{ color: s.weightChangePercent <= -10 ? "var(--red-400)" : "var(--text-muted)", fontWeight: s.weightChangePercent <= -10 ? 700 : 400 }}> ({s.weightChangePercent > 0 ? "+" : ""}{s.weightChangePercent}% from birth{s.weightChangePercent <= -10 ? " — review" : ""})</span>}
        </div>
        <div>
          <span style={lbl}>Intake last 24 h</span>
          <strong>{s.intakeLast24hMl} ml</strong>
          {s.intakeMlPerKgPerDay != null && <span style={{ color: "var(--text-muted)" }}> = {s.intakeMlPerKgPerDay} ml/kg/day</span>}
          {s.targetMlPerKgPerDay != null && <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Target day {(s.ageDays ?? 0) + 1}: ~{s.targetMlPerKgPerDay} ml/kg/day (term)</div>}
        </div>
        {data.apgar && <div><span style={lbl}>Apgar</span><strong>{data.apgar.oneMin ?? "—"} / {data.apgar.fiveMin ?? "—"}</strong> <span style={{ color: "var(--text-muted)" }}>(1 / 5 min)</span></div>}
      </div>

      {(s.alerts.length > 0 || s.bilirubin?.level === "EXCHANGE" || s.bilirubin?.level === "PHOTOTHERAPY") && (
        <div style={{ padding: "10px 14px", borderRadius: "var(--radius-md)", border: "1px solid var(--red-400)", background: "rgba(239,68,68,0.08)" }}>
          {s.alerts.map((a: any, i: number) => <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text} (last 12 h)</div>)}
          {s.bilirubin && (s.bilirubin.level === "EXCHANGE" || s.bilirubin.level === "PHOTOTHERAPY") && (
            <div style={{ color: BILI_COLOR[s.bilirubin.level as BilirubinLevel], fontWeight: 700 }}>⚠️ Bilirubin {s.bilirubin.value} µmol/L at {s.bilirubin.ageHours} h — {BILI_LABEL[s.bilirubin.level as BilirubinLevel]} (phototherapy {s.bilirubin.thresholds.phototherapy}, exchange {s.bilirubin.thresholds.exchange}){s.phototherapy ? " · phototherapy on" : ""}</div>
          )}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 1fr) minmax(300px, 1fr)", gap: 16 }} className="max-lg:!grid-cols-1">
        {/* Observation entry */}
        <form onSubmit={saveObs} className="glass" style={{ padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Record observations / feed</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            <div style={{ gridColumn: "span 3" }}><span style={lbl}>Time (blank = now)</span><input type="datetime-local" className="form-control" value={f.recordedAt} max={nowLocal()} onChange={set("recordedAt")} /></div>
            {fld("Temp °C", "temperature")}
            {fld("Heart rate", "heartRate")}
            {fld("Resp. rate", "respiratoryRate")}
            {fld("SpO₂ %", "spo2")}
            {fld("Glucose mmol/L", "bloodGlucose", "")}
            {fld("Weight (g)", "weightG", "grams")}
            {sel("Oxygen", "oxygen", ["Room air", "Nasal prongs", "Head box", "CPAP"])}
            {sel("Feed", "feedType", ["Breastfeed", "EBM (cup/spoon)", "EBM via NG/OG", "Formula", "Nil by mouth"])}
            {fld("Feed volume ml", "feedVolumeMl", "")}
            {fld("IV fluid ml (this period)", "ivFluidMl", "")}
            {sel("Jaundice", "jaundice", ["None", "Face", "Chest", "Abdomen", "Legs", "Palms & soles"])}
            {yn("Phototherapy on", "phototherapy")}
            {yn("Passed urine", "urine")}
            {sel("Stool", "stool", ["None", "Meconium", "Changing", "Yellow", "Loose"])}
            {sel("Vomit / aspirate", "vomitAspirate", ["None", "Small milky", "Large", "Bilious", "Blood-stained"])}
            {yn("Apnoea episode", "apnoea")}
            {sel("Cot / incubator", "cotOrIncubator", ["Cot", "Incubator", "Radiant warmer", "Kangaroo care"])}
            <div style={{ gridColumn: "span 3" }}><span style={lbl}>Notes</span><input className="form-control" value={f.notes} onChange={set("notes")} /></div>
          </div>
          {liveAlerts.length > 0 && (
            <div style={{ marginTop: 8 }}>{liveAlerts.map((a, i) => <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600, fontSize: "0.78rem" }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text}{a.level === "URGENT" ? " — doctors will be alerted" : ""}</div>)}</div>
          )}
          <button type="submit" className="btn btn-primary" style={{ marginTop: 10, width: "100%" }} disabled={saving}>{saving ? "Saving…" : "✅ Save"}</button>
        </form>

        {/* Bilirubin */}
        <div className="glass" style={{ padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Jaundice — bilirubin vs treatment thresholds</div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: 6 }}>NICE thresholds for {gaLabel(data.gestationWeeks)}{data.gestationWeeks == null ? " (gestation unknown — term lines used)" : ""}.</div>
          <div style={{ position: "relative" }}>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Bilirubin chart">
              {[0, 100, 200, 300, 400, 500].filter((v) => v < yMax).map((v) => (
                <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="var(--border-color)" /><text x={P.l - 4} y={y(v) + 3} fontSize={9} textAnchor="end" fill="var(--text-muted)">{v}</text></g>
              ))}
              {Array.from({ length: Math.floor(maxH / 24) + 1 }, (_, i) => i * 24).map((h) => (
                <text key={h} x={x(h)} y={H - P.b + 14} fontSize={9} textAnchor="middle" fill="var(--text-muted)">{h}h</text>
              ))}
              <polyline points={line("phototherapy")} fill="none" stroke="var(--text-muted)" strokeWidth={2} strokeDasharray="6 4" />
              <polyline points={line("exchange")} fill="none" stroke="var(--text-muted)" strokeWidth={2} />
              <text x={W - P.r + 4} y={y(thr[thr.length - 1].phototherapy) + 3} fontSize={9} fill="var(--text-muted)">Photo</text>
              <text x={W - P.r + 4} y={y(thr[thr.length - 1].exchange) + 3} fontSize={9} fill="var(--text-muted)">Exchange</text>
              {points.length > 1 && <polyline points={points.map((b: any) => `${x(b.h)},${y(b.valueUmolL)}`).join(" ")} fill="none" stroke="var(--teal-400)" strokeWidth={2} />}
              {points.map((b: any, i: number) => (
                <g key={b.id} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <circle cx={x(b.h)} cy={y(b.valueUmolL)} r={11} fill="transparent" />
                  <circle cx={x(b.h)} cy={y(b.valueUmolL)} r={hover === i ? 6 : 4.5} fill="var(--teal-400)" stroke="var(--bg-primary, #0b1220)" strokeWidth={2} />
                </g>
              ))}
            </svg>
            {hover != null && points[hover] && (() => {
              const b = points[hover];
              const lvl = bilirubinLevel(b.valueUmolL, b.h, data.gestationWeeks);
              return (
                <div style={{ position: "absolute", top: 4, left: `${Math.min(Math.max((x(b.h) / W) * 100, 15), 70)}%`, transform: "translateX(-50%)", background: "var(--bg-secondary, #111827)", border: "1px solid var(--border-color)", borderRadius: 8, padding: "6px 10px", fontSize: "0.75rem", pointerEvents: "none", whiteSpace: "nowrap" }}>
                  <strong>{b.valueUmolL} µmol/L</strong> ({Math.round(b.valueUmolL / BILIRUBIN_MGDL_TO_UMOL * 10) / 10} mg/dL) at {Math.round(b.h)} h · {b.method === "TRANSCUTANEOUS" ? "TcB" : "serum"}
                  <div style={{ color: BILI_COLOR[lvl] }}>{BILI_LABEL[lvl]}</div>
                </div>
              );
            })()}
          </div>
          <div style={{ display: "flex", gap: 12, fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 2 }}>
            <span><span style={{ display: "inline-block", width: 16, borderTop: "2px solid var(--teal-400)", verticalAlign: "middle", marginRight: 4 }} />Baby</span>
            <span><span style={{ display: "inline-block", width: 16, borderTop: "2px dashed var(--text-muted)", verticalAlign: "middle", marginRight: 4 }} />Phototherapy</span>
            <span><span style={{ display: "inline-block", width: 16, borderTop: "2px solid var(--text-muted)", verticalAlign: "middle", marginRight: 4 }} />Exchange transfusion</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 90px 1fr", gap: 6, marginTop: 10 }}>
            <input type="number" step="any" className="form-control" placeholder="Bilirubin" value={bili.value} onChange={(e) => setBili((b) => ({ ...b, value: e.target.value }))} />
            <select className="form-control" value={bili.unit} onChange={(e) => setBili((b) => ({ ...b, unit: e.target.value }))}><option value="UMOL">µmol/L</option><option value="MGDL">mg/dL</option></select>
            <select className="form-control" value={bili.method} onChange={(e) => setBili((b) => ({ ...b, method: e.target.value }))}><option value="SERUM">Serum</option><option value="TRANSCUTANEOUS">Transcutaneous</option></select>
            <input type="datetime-local" className="form-control" style={{ gridColumn: "span 2" }} value={bili.measuredAt} max={nowLocal()} onChange={(e) => setBili((b) => ({ ...b, measuredAt: e.target.value }))} title="Time of sample (blank = now)" />
            <button type="button" className="btn btn-primary btn-sm" onClick={saveBili} disabled={!bili.value}>Add bilirubin</button>
          </div>
        </div>
      </div>

      {/* History */}
      <div className="glass" style={{ padding: 16, overflowX: "auto" }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Chart history</div>
        <table className="emr-table" style={{ fontSize: "0.78rem" }}>
          <thead><tr><th>Time</th><th>T / HR / RR / SpO₂</th><th>Glucose</th><th>Feed / IV</th><th>Output</th><th>Jaundice</th><th>Weight</th><th>Notes / by</th></tr></thead>
          <tbody>
            {data.observations.length === 0 && <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: 16 }}>No observations yet.</td></tr>}
            {[...data.observations].reverse().map((o: any) => {
              const al = newbornAlerts(o);
              return (
                <tr key={o.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{new Date(o.recordedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                  <td style={{ color: al.some((a) => a.level === "URGENT") ? "var(--red-400)" : undefined }}>{[o.temperature && `${o.temperature}°`, o.heartRate, o.respiratoryRate, o.spo2 && `${o.spo2}%`].filter(Boolean).join(" / ") || "—"}{o.oxygen && o.oxygen !== "Room air" ? ` · ${o.oxygen}` : ""}{o.apnoea ? " · APNOEA" : ""}</td>
                  <td style={{ color: o.bloodGlucose != null && o.bloodGlucose < 2.6 ? "var(--red-400)" : undefined }}>{o.bloodGlucose ?? "—"}</td>
                  <td>{[o.feedType, o.feedVolumeMl != null && `${o.feedVolumeMl} ml`, o.ivFluidMl != null && `IV ${o.ivFluidMl} ml`].filter(Boolean).join(" · ") || "—"}</td>
                  <td>{[o.urine === true && "urine", o.urine === false && "no urine", o.stool && o.stool !== "None" && o.stool, o.vomitAspirate && o.vomitAspirate !== "None" && `vomit: ${o.vomitAspirate}`].filter(Boolean).join(", ") || "—"}</td>
                  <td>{o.jaundice || "—"}{o.phototherapy ? " · photo" : ""}</td>
                  <td>{o.weightG ? `${o.weightG} g` : "—"}</td>
                  <td>{o.notes || ""} <span style={{ color: "var(--text-muted)" }}>{o.recordedBy ? `— ${o.recordedBy.firstName} ${o.recordedBy.lastName}` : ""}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
