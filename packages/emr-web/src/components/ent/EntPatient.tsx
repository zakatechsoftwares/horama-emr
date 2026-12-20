"use client";
/** A patient's ENT record: structured examination, audiograms (WHO 2021 grades) with tympanometry, and procedures. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { AUDIO_FREQUENCIES, ENT_PROCEDURES, TYMPANOGRAM_TYPES, analyseAudiogram, formatAge } from "@emr/shared";

const EAR_FIELDS: [string, string][] = [["pinna", "Pinna / mastoid"], ["canal", "Ear canal"], ["tm", "Tympanic membrane"]];
const NOSE_FIELDS: [string, string][] = [["external", "External nose"], ["septum", "Septum"], ["turbinates", "Turbinates"], ["mucosa", "Mucosa / polyps / discharge"], ["sinuses", "Sinus tenderness"]];
const THROAT_FIELDS: [string, string][] = [["oral", "Oral cavity / teeth"], ["tonsils", "Tonsils"], ["pharynx", "Pharynx"], ["larynx", "Larynx (IDL / scope)"], ["voice", "Voice"]];
const NECK_FIELDS: [string, string][] = [["nodes", "Lymph nodes"], ["thyroid", "Thyroid"], ["masses", "Other masses"]];
const EXAM_EMPTY = () => ({ complaint: "", history: "", diagnosis: "", plan: "", ears: { right: {} as Record<string, string>, left: {} as Record<string, string>, rinneRight: "", rinneLeft: "", weber: "" }, nose: {} as Record<string, string>, throat: { tonsilGrade: "" } as Record<string, string>, neck: {} as Record<string, string> });
const AUD_EMPTY = () => ({ testedAt: "", rightAir: {} as Record<string, string>, rightBone: {} as Record<string, string>, leftAir: {} as Record<string, string>, leftBone: {} as Record<string, string>, tympRight: "", tympLeft: "", notes: "" });
const PROC_EMPTY = { procedure: "", side: "", anaesthesia: "", performedAt: "", findings: "", complications: "", notes: "", serviceId: "" };
const nums = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)]));
const fmt = (d: string) => new Date(d).toLocaleDateString("en-GB");

/** Audiogram chart: right air O (red), left air X (blue), bone < and >. */
function AudiogramChart({ a }: { a: any }) {
  const W = 360, H = 260, P = { l: 36, r: 10, t: 22, b: 10 };
  const fx = (i: number) => P.l + (i / (AUDIO_FREQUENCIES.length - 1)) * (W - P.l - P.r);
  const dy = (db: number) => P.t + ((db + 10) / 130) * (H - P.t - P.b);
  const series = (t: any, color: string, mark: string, dash?: string) => {
    if (!t) return null;
    const pts = AUDIO_FREQUENCIES.map((f, i) => (t[f] ?? t[String(f)]) != null ? { x: fx(i), y: dy(Number(t[f] ?? t[String(f)])) } : null).filter(Boolean) as { x: number; y: number }[];
    return (
      <g>
        <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={color} strokeWidth="1.5" strokeDasharray={dash} />
        {pts.map((p, i) => <text key={i} x={p.x} y={p.y + 4} fontSize="12" textAnchor="middle" fill={color} fontWeight={700}>{mark}</text>)}
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: W, background: "rgba(255,255,255,0.02)", borderRadius: 8 }}>
      {[[-10, 20, "rgba(34,197,94,0.06)"], [20, 35, "rgba(250,204,21,0.05)"], [35, 65, "rgba(251,146,60,0.05)"], [65, 120, "rgba(239,68,68,0.05)"]].map(([a1, b1, c]) => <rect key={String(a1)} x={P.l} y={dy(a1 as number)} width={W - P.l - P.r} height={dy(b1 as number) - dy(a1 as number)} fill={c as string} />)}
      {Array.from({ length: 14 }, (_, i) => -10 + i * 10).map((db) => <g key={db}><line x1={P.l} x2={W - P.r} y1={dy(db)} y2={dy(db)} stroke="var(--border)" strokeWidth="0.5" /><text x={P.l - 4} y={dy(db) + 3} fontSize="8" textAnchor="end" fill="var(--text-muted)">{db}</text></g>)}
      {AUDIO_FREQUENCIES.map((f, i) => <g key={f}><line x1={fx(i)} x2={fx(i)} y1={P.t} y2={H - P.b} stroke="var(--border)" strokeWidth="0.5" /><text x={fx(i)} y={P.t - 8} fontSize="8" textAnchor="middle" fill="var(--text-muted)">{f >= 1000 ? `${f / 1000}k` : f}</text></g>)}
      {series(a.rightAir, "#ef4444", "O")}
      {series(a.leftAir, "#3b82f6", "X")}
      {series(a.rightBone, "#ef4444", "<", "3 3")}
      {series(a.leftBone, "#3b82f6", ">", "3 3")}
    </svg>
  );
}

export function EntPatient({ patientId, canPrescribe }: { patientId: string; canPrescribe: boolean }) {
  const { data, refetch } = useQuery<any>({ queryKey: ["ent-patient", patientId], queryFn: () => api.get(`/ent/patients/${patientId}`).then((r) => r.data) });
  const { data: services = [] } = useQuery<any[]>({ queryKey: ["ent-services"], queryFn: () => api.get("/ent/services").then((r) => r.data), enabled: canPrescribe });
  const [ex, setEx] = useState(EXAM_EMPTY());
  const [aud, setAud] = useState(AUD_EMPTY());
  const [pr, setPr] = useState({ ...PROC_EMPTY });
  const [tab, setTab] = useState<"exam" | "audio" | "proc">(canPrescribe ? "exam" : "audio");
  const [busy, setBusy] = useState(false);

  if (!data) return <div style={{ color: "var(--text-muted)" }}>Loading…</div>;
  const p = data.patient;
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 };
  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); toast.success(ok); await refetch(); return r; }
    catch (e: any) { toast.error(e.response?.data?.error || "Could not save"); return null; }
    finally { setBusy(false); }
  };
  const sectionInputs = (fields: [string, string][], value: Record<string, string>, set: (v: Record<string, string>) => void) => (
    <div style={grid}>{fields.map(([k, label]) => <div key={k}><span style={lbl}>{label}</span><input className="form-control" value={value[k] ?? ""} onChange={(e) => set({ ...value, [k]: e.target.value })} /></div>)}</div>
  );
  const audLive = analyseAudiogram({ rightAir: nums(aud.rightAir), rightBone: nums(aud.rightBone), leftAir: nums(aud.leftAir), leftBone: nums(aud.leftBone) });
  const thrRow = (label: string, k: "rightAir" | "rightBone" | "leftAir" | "leftBone", color: string) => (
    <tr><td style={{ color, fontWeight: 600, whiteSpace: "nowrap" }}>{label}</td>{AUDIO_FREQUENCIES.map((f) => <td key={f}><input type="number" step="5" className="form-control" style={{ width: 64, padding: "2px 6px" }} value={aud[k][f] ?? ""} onChange={(e) => setAud({ ...aud, [k]: { ...aud[k], [f]: e.target.value } })} /></td>)}</tr>
  );
  const show = (o: any, fields: [string, string][]) => fields.filter(([k]) => o?.[k]).map(([k, label]) => <div key={k}><span style={{ color: "var(--text-muted)" }}>{label}:</span> {o[k]}</div>);
  const earLine = (e: any) => e && EAR_FIELDS.filter(([k]) => e[k]).map(([k, l]) => `${l.toLowerCase()} ${e[k]}`).join("; ");

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 16 }}>
        <strong style={{ fontSize: "1.05rem" }}>{p.firstName} {p.lastName}</strong> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span> · {p.gender} · {formatAge(p.dob)}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        {canPrescribe && <button className={`btn ${tab === "exam" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("exam")}>Examination ({data.assessments.length})</button>}
        <button className={`btn ${tab === "audio" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("audio")}>Audiograms ({data.audiograms.length})</button>
        <button className={`btn ${tab === "proc" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("proc")}>Procedures ({data.procedures.length})</button>
      </div>

      {tab === "exam" && canPrescribe && (
        <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0 }}>New ENT examination</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
            <div><span style={lbl}>Complaint</span><input className="form-control" value={ex.complaint} onChange={(e) => setEx({ ...ex, complaint: e.target.value })} placeholder="e.g. Right ear discharge 2 weeks" /></div>
            <div><span style={lbl}>History</span><input className="form-control" value={ex.history} onChange={(e) => setEx({ ...ex, history: e.target.value })} /></div>
          </div>
          <h4 style={{ margin: "4px 0 0" }}>Ears</h4>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {(["right", "left"] as const).map((side) => (
              <div key={side}><div style={{ fontWeight: 600, color: side === "right" ? "#ef4444" : "#3b82f6", marginBottom: 4 }}>{side === "right" ? "Right" : "Left"}</div>
                {sectionInputs(EAR_FIELDS, ex.ears[side], (v) => setEx({ ...ex, ears: { ...ex.ears, [side]: v } }))}</div>
            ))}
          </div>
          <div style={grid}>
            <div><span style={lbl}>Rinne right</span><select className="form-control" value={ex.ears.rinneRight} onChange={(e) => setEx({ ...ex, ears: { ...ex.ears, rinneRight: e.target.value } })}><option value="">—</option><option>Positive (AC &gt; BC)</option><option>Negative (BC &gt; AC)</option></select></div>
            <div><span style={lbl}>Rinne left</span><select className="form-control" value={ex.ears.rinneLeft} onChange={(e) => setEx({ ...ex, ears: { ...ex.ears, rinneLeft: e.target.value } })}><option value="">—</option><option>Positive (AC &gt; BC)</option><option>Negative (BC &gt; AC)</option></select></div>
            <div><span style={lbl}>Weber</span><select className="form-control" value={ex.ears.weber} onChange={(e) => setEx({ ...ex, ears: { ...ex.ears, weber: e.target.value } })}><option value="">—</option><option>Central</option><option>Lateralises right</option><option>Lateralises left</option></select></div>
          </div>
          <h4 style={{ margin: "4px 0 0" }}>Nose</h4>
          {sectionInputs(NOSE_FIELDS, ex.nose, (v) => setEx({ ...ex, nose: v }))}
          <h4 style={{ margin: "4px 0 0" }}>Throat</h4>
          <div style={grid}>
            <div><span style={lbl}>Tonsil size (Brodsky)</span><select className="form-control" value={ex.throat.tonsilGrade ?? ""} onChange={(e) => setEx({ ...ex, throat: { ...ex.throat, tonsilGrade: e.target.value } })}><option value="">—</option><option>0 (removed)</option><option>1 (within pillars)</option><option>2 (to pillars)</option><option>3 (beyond pillars)</option><option>4 (kissing)</option></select></div>
          </div>
          {sectionInputs(THROAT_FIELDS, ex.throat, (v) => setEx({ ...ex, throat: v }))}
          <h4 style={{ margin: "4px 0 0" }}>Neck</h4>
          {sectionInputs(NECK_FIELDS, ex.neck, (v) => setEx({ ...ex, neck: v }))}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><span style={lbl}>Diagnosis</span><input className="form-control" value={ex.diagnosis} onChange={(e) => setEx({ ...ex, diagnosis: e.target.value })} placeholder="e.g. Right CSOM, tubotympanic" /></div>
            <div><span style={lbl}>Plan</span><input className="form-control" value={ex.plan} onChange={(e) => setEx({ ...ex, plan: e.target.value })} /></div>
          </div>
          <div><button className="btn btn-primary" disabled={busy} onClick={async () => { if (await run(() => api.post(`/ent/patients/${patientId}/assessments`, ex), "Examination saved")) setEx(EXAM_EMPTY()); }}>Save examination</button></div>
        </div>
      )}
      {tab === "exam" && data.assessments.map((a: any) => (
        <div key={a.id} className="glass" style={{ padding: 16, display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><strong>{fmt(a.assessedAt)}{a.complaint ? ` — ${a.complaint}` : ""}</strong><span style={{ color: "var(--text-muted)" }}>{a.recordedBy?.firstName} {a.recordedBy?.lastName}</span></div>
          {a.history && <div><span style={{ color: "var(--text-muted)" }}>History:</span> {a.history}</div>}
          {a.ears && (
            <div>
              {a.ears.right && <div><span style={{ color: "#ef4444" }}>Right ear:</span> {earLine(a.ears.right)}</div>}
              {a.ears.left && <div><span style={{ color: "#3b82f6" }}>Left ear:</span> {earLine(a.ears.left)}</div>}
              {(a.ears.rinneRight || a.ears.rinneLeft || a.ears.weber) && <div><span style={{ color: "var(--text-muted)" }}>Tuning forks:</span> Rinne R {a.ears.rinneRight || "—"}, L {a.ears.rinneLeft || "—"}; Weber {a.ears.weber || "—"}</div>}
            </div>
          )}
          {show(a.nose, NOSE_FIELDS)}{show(a.throat, [["tonsilGrade", "Tonsils (Brodsky)"], ...THROAT_FIELDS])}{show(a.neck, NECK_FIELDS)}
          {a.diagnosis && <div><strong>Diagnosis:</strong> {a.diagnosis}</div>}
          {a.plan && <div><strong>Plan:</strong> {a.plan}</div>}
        </div>
      ))}

      {tab === "audio" && (
        <>
          <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>New audiogram (dB HL)</h3>
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table" style={{ fontSize: "0.78rem" }}>
                <thead><tr><th /> {AUDIO_FREQUENCIES.map((f) => <th key={f}>{f} Hz</th>)}</tr></thead>
                <tbody>{thrRow("Right air (O)", "rightAir", "#ef4444")}{thrRow("Right bone (<)", "rightBone", "#ef4444")}{thrRow("Left air (X)", "leftAir", "#3b82f6")}{thrRow("Left bone (>)", "leftBone", "#3b82f6")}</tbody>
              </table>
            </div>
            <div style={grid}>
              <div><span style={lbl}>Test date</span><input type="date" className="form-control" value={aud.testedAt} onChange={(e) => setAud({ ...aud, testedAt: e.target.value })} /></div>
              <div><span style={lbl}>Tympanogram right</span><select className="form-control" value={aud.tympRight} onChange={(e) => setAud({ ...aud, tympRight: e.target.value })}><option value="">—</option>{TYMPANOGRAM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
              <div><span style={lbl}>Tympanogram left</span><select className="form-control" value={aud.tympLeft} onChange={(e) => setAud({ ...aud, tympLeft: e.target.value })}><option value="">—</option>{TYMPANOGRAM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
              <div style={{ gridColumn: "span 2" }}><span style={lbl}>Notes</span><input className="form-control" value={aud.notes} onChange={(e) => setAud({ ...aud, notes: e.target.value })} /></div>
            </div>
            {(audLive.right.pta != null || audLive.left.pta != null) && (
              <div>
                <div><span style={{ color: "#ef4444" }}>Right:</span> PTA {audLive.right.pta ?? "—"} dB · {audLive.right.grade ?? "—"} · {audLive.right.type ?? "—"}{audLive.right.meanAirBoneGap != null ? ` (air–bone gap ${audLive.right.meanAirBoneGap})` : ""}</div>
                <div><span style={{ color: "#3b82f6" }}>Left:</span> PTA {audLive.left.pta ?? "—"} dB · {audLive.left.grade ?? "—"} · {audLive.left.type ?? "—"}{audLive.left.meanAirBoneGap != null ? ` (air–bone gap ${audLive.left.meanAirBoneGap})` : ""}</div>
                {audLive.asymmetric && <div style={{ color: "var(--amber-400)", fontWeight: 600 }}>Asymmetry ≥ 15 dB — consider retrocochlear assessment</div>}
              </div>
            )}
            <div><button className="btn btn-primary" disabled={busy} onClick={async () => {
              const body = { ...aud, rightAir: nums(aud.rightAir), rightBone: nums(aud.rightBone), leftAir: nums(aud.leftAir), leftBone: nums(aud.leftBone), testedAt: aud.testedAt ? new Date(aud.testedAt).toISOString() : undefined };
              if (await run(() => api.post(`/ent/patients/${patientId}/audiograms`, body), "Audiogram saved")) setAud(AUD_EMPTY());
            }}>Save audiogram</button></div>
          </div>
          {data.audiograms.map((a: any) => (
            <div key={a.id} className="glass" style={{ padding: 16, display: "grid", gridTemplateColumns: "minmax(260px, 360px) 1fr", gap: 16, alignItems: "start" }}>
              <AudiogramChart a={a} />
              <div style={{ display: "grid", gap: 6 }}>
                <strong>{fmt(a.testedAt)} <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>· {a.recordedBy?.firstName} {a.recordedBy?.lastName}</span></strong>
                <div><span style={{ color: "#ef4444" }}>Right:</span> PTA {a.rightPta ?? "—"} dB · {a.summary?.right?.grade ?? "—"} · {a.summary?.right?.type ?? "—"}{a.tympRight ? ` · tympanogram ${a.tympRight}` : ""}</div>
                <div><span style={{ color: "#3b82f6" }}>Left:</span> PTA {a.leftPta ?? "—"} dB · {a.summary?.left?.grade ?? "—"} · {a.summary?.left?.type ?? "—"}{a.tympLeft ? ` · tympanogram ${a.tympLeft}` : ""}</div>
                {a.betterEarGrade && <div><strong>Better ear (WHO 2021): {a.betterEarGrade}</strong></div>}
                {a.summary?.asymmetric && <div style={{ color: "var(--amber-400)" }}>Asymmetric hearing (≥ 15 dB)</div>}
                {a.notes && <div style={{ color: "var(--text-muted)" }}>{a.notes}</div>}
              </div>
            </div>
          ))}
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Grades: WHO World Report on Hearing (2021), average of 0.5, 1, 2 and 4 kHz. Conductive or mixed when the mean air–bone gap is 15 dB or more.</div>
        </>
      )}

      {tab === "proc" && (
        <>
          {canPrescribe && (
            <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0 }}>Record a procedure</h3>
              <div style={grid}>
                <div style={{ gridColumn: "span 2" }}><span style={lbl}>Procedure</span><select className="form-control" value={pr.procedure} onChange={(e) => setPr({ ...pr, procedure: e.target.value })}><option value="">—</option>{ENT_PROCEDURES.map((x) => <option key={x}>{x}</option>)}</select></div>
                <div><span style={lbl}>Side</span><select className="form-control" value={pr.side} onChange={(e) => setPr({ ...pr, side: e.target.value })}><option value="">—</option><option>Right</option><option>Left</option><option>Bilateral</option></select></div>
                <div><span style={lbl}>Anaesthesia</span><select className="form-control" value={pr.anaesthesia} onChange={(e) => setPr({ ...pr, anaesthesia: e.target.value })}><option value="">—</option><option>None</option><option>Topical</option><option>Local</option><option>General</option></select></div>
                <div><span style={lbl}>Date</span><input type="datetime-local" className="form-control" value={pr.performedAt} onChange={(e) => setPr({ ...pr, performedAt: e.target.value })} /></div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><span style={lbl}>Findings</span><textarea className="form-control" rows={2} value={pr.findings} onChange={(e) => setPr({ ...pr, findings: e.target.value })} /></div>
                <div><span style={lbl}>Complications</span><textarea className="form-control" rows={2} value={pr.complications} onChange={(e) => setPr({ ...pr, complications: e.target.value })} placeholder="None" /></div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
                <div><span style={lbl}>Notes</span><input className="form-control" value={pr.notes} onChange={(e) => setPr({ ...pr, notes: e.target.value })} placeholder={pr.procedure === "Other" ? "Describe the procedure (required)" : ""} /></div>
                <div><span style={lbl}>Bill as</span><select className="form-control" value={pr.serviceId} onChange={(e) => setPr({ ...pr, serviceId: e.target.value })}><option value="">Don&apos;t bill here</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name} — ₦{Number(s.price).toLocaleString()}</option>)}</select></div>
              </div>
              <div><button className="btn btn-primary" disabled={busy || !pr.procedure} onClick={async () => {
                const body: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(pr)) if (v !== "") body[k] = k === "performedAt" ? new Date(v).toISOString() : v;
                const r = await run(() => api.post(`/ent/patients/${patientId}/procedures`, body), "Procedure recorded");
                if (r) { if (r.data.billing) toast(r.data.billing, { icon: "🧾" }); setPr({ ...PROC_EMPTY }); }
              }}>Save procedure</button></div>
            </div>
          )}
          <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
            <table className="emr-table" style={{ fontSize: "0.8rem" }}>
              <thead><tr><th>Date</th><th>Procedure</th><th>Side</th><th>Anaesthesia</th><th>Findings</th><th>Complications</th><th>Billing</th><th>By</th></tr></thead>
              <tbody>
                {data.procedures.length === 0 && <tr><td colSpan={8} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>No ENT procedures yet.</td></tr>}
                {data.procedures.map((x: any) => (
                  <tr key={x.id}><td>{fmt(x.performedAt)}</td><td>{x.procedure}{x.notes ? <div style={{ color: "var(--text-muted)" }}>{x.notes}</div> : null}</td><td>{x.side || "—"}</td><td>{x.anaesthesia || "—"}</td><td>{x.findings || "—"}</td><td>{x.complications || "—"}</td><td style={{ fontSize: "0.74rem" }}>{x.billingNote || "—"}</td><td>{x.performedBy?.firstName}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
