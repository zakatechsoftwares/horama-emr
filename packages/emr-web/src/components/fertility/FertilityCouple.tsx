"use client";
/** A couple's fertility record: history, work-up, diagnosis, semen analyses (WHO 2021) and treatment cycles. */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { FERTILITY_CYCLE_TYPES, FERTILITY_DIAGNOSES, WHO_2021_SEMEN, classifySemen, formatAge } from "@emr/shared";

const WORKUP_FIELDS: [string, string][] = [
  ["cycle", "Menstrual cycle"], ["amh", "AMH (pmol/L)"], ["fsh", "Day 2–3 FSH (IU/L)"], ["lh", "Day 2–3 LH (IU/L)"], ["e2", "Day 2–3 E2 (pmol/L)"],
  ["prolactin", "Prolactin"], ["tsh", "TSH"], ["day21Progesterone", "Day 21 progesterone (nmol/L)"], ["afc", "Antral follicle count"],
  ["hsg", "HSG / tubal patency"], ["pelvicScan", "Pelvic scan"], ["hysteroscopy", "Hysteroscopy / laparoscopy"],
];
const SEMEN_EMPTY = { collectedAt: "", abstinenceDays: "", volumeMl: "", concentrationMPerMl: "", totalMotilityPct: "", progressivePct: "", morphologyNormalPct: "", vitalityPct: "", ph: "", wbcMPerMl: "", notes: "" };
const n = (v: string) => (v === "" ? null : Number(v));
const today = () => new Date().toISOString().slice(0, 10);

export function FertilityCouple({ coupleId, base, canPrescribe }: { coupleId: string; base: string; canPrescribe: boolean }) {
  const router = useRouter();
  const { data: c, refetch } = useQuery<any>({ queryKey: ["fertility-couple", coupleId], queryFn: () => api.get(`/fertility/couples/${coupleId}`).then((r) => r.data) });
  const [edit, setEdit] = useState(false);
  const [rec, setRec] = useState<any>({ diagnoses: [], femaleHistory: "", maleHistory: "", notes: "", workup: {} });
  const [semen, setSemen] = useState({ ...SEMEN_EMPTY });
  const [showSemen, setShowSemen] = useState(false);
  const [cy, setCy] = useState({ type: "", cycleStartDate: today(), protocol: "", medications: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (c) setRec({ diagnoses: c.diagnoses || [], femaleHistory: c.femaleHistory || "", maleHistory: c.maleHistory || "", notes: c.notes || "", workup: c.workup || {} });
  }, [c]);

  if (!c) return <div style={{ color: "var(--text-muted)" }}>Loading…</div>;
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 };
  const openCycle = c.cycles.find((x: any) => ["ACTIVE", "TRIGGERED", "PROCEDURE_DONE"].includes(x.status));
  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); toast.success(ok); await refetch(); return r; }
    catch (e: any) { toast.error(e.response?.data?.error || "Could not save"); return null; }
    finally { setBusy(false); }
  };
  const semenLive = classifySemen({
    volumeMl: n(semen.volumeMl), concentrationMPerMl: n(semen.concentrationMPerMl), totalMotilityPct: n(semen.totalMotilityPct), progressivePct: n(semen.progressivePct),
    morphologyNormalPct: n(semen.morphologyNormalPct), vitalityPct: n(semen.vitalityPct), ph: n(semen.ph), wbcMPerMl: n(semen.wbcMPerMl),
  });
  const sIn = (label: string, k: keyof typeof SEMEN_EMPTY, ph = "", type = "number") => <div><span style={lbl}>{label}</span><input type={type} step="any" className="form-control" value={semen[k]} onChange={(e) => setSemen({ ...semen, [k]: e.target.value })} placeholder={ph} /></div>;
  const L = WHO_2021_SEMEN;

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 16, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
        <div><span style={lbl}>Woman</span><strong>{c.female.firstName} {c.female.lastName}</strong> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{c.female.hospitalNumber}</span> · {formatAge(c.female.dob)}</div>
        <div><span style={lbl}>Partner</span>{c.male ? <><strong>{c.male.firstName} {c.male.lastName}</strong> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{c.male.hospitalNumber}</span> · {formatAge(c.male.dob)}</> : c.partnerName || "—"}</div>
        <div><span style={lbl}>Infertility</span>{c.infertilityType || "—"}{c.durationYears ? `, ${c.durationYears} years` : ""}</div>
        <div><span style={lbl}>Status</span><span className={`badge ${c.status === "PREGNANT" ? "badge-green" : c.status === "CLOSED" ? "" : "badge-teal"}`}>{c.status.toLowerCase()}</span>{c.status === "CLOSED" && c.closeReason && <span style={{ color: "var(--text-muted)" }}> — {c.closeReason}{c.closedAt ? `, ${new Date(c.closedAt).toLocaleDateString("en-GB")}` : ""}</span>}</div>
        {canPrescribe && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
            {c.status !== "ACTIVE" && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => api.patch(`/fertility/couples/${coupleId}`, { status: "ACTIVE" }), "Reopened")}>Reopen</button>}
            {c.status !== "CLOSED" && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => api.patch(`/fertility/couples/${coupleId}`, { status: "CLOSED" }), "Record closed")}>Close record</button>}
          </div>
        )}
      </div>

      {/* History, work-up and diagnosis */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}><h3 style={{ margin: 0 }}>History, work-up and diagnosis</h3>{canPrescribe && !edit && <button className="btn btn-secondary btn-sm" onClick={() => setEdit(true)}>Edit</button>}</div>
        {!edit ? (
          <>
            <div><span style={lbl}>Diagnosis</span>{(c.diagnoses || []).length ? c.diagnoses.join(", ") : <span style={{ color: "var(--text-muted)" }}>Not yet recorded</span>}</div>
            <div style={grid}>
              {c.femaleHistory && <div style={{ gridColumn: "span 2" }}><span style={lbl}>Her history</span><span style={{ whiteSpace: "pre-wrap" }}>{c.femaleHistory}</span></div>}
              {c.maleHistory && <div style={{ gridColumn: "span 2" }}><span style={lbl}>His history</span><span style={{ whiteSpace: "pre-wrap" }}>{c.maleHistory}</span></div>}
            </div>
            <div style={grid}>{WORKUP_FIELDS.filter(([k]) => c.workup?.[k]).map(([k, label]) => <div key={k}><span style={lbl}>{label}</span>{String(c.workup[k])}</div>)}</div>
            {c.notes && <div><span style={lbl}>Notes</span><span style={{ whiteSpace: "pre-wrap" }}>{c.notes}</span></div>}
          </>
        ) : (
          <>
            <div>
              <span style={lbl}>Diagnosis</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {FERTILITY_DIAGNOSES.map((d) => <button key={d} type="button" className={`btn btn-sm ${rec.diagnoses.includes(d) ? "btn-primary" : "btn-secondary"}`} onClick={() => setRec({ ...rec, diagnoses: rec.diagnoses.includes(d) ? rec.diagnoses.filter((x: string) => x !== d) : [...rec.diagnoses, d] })}>{d}</button>)}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><span style={lbl}>Her history</span><textarea className="form-control" rows={4} value={rec.femaleHistory} onChange={(e) => setRec({ ...rec, femaleHistory: e.target.value })} placeholder="Cycles, previous pregnancies, PID, surgery, medical history…" /></div>
              <div><span style={lbl}>His history</span><textarea className="form-control" rows={4} value={rec.maleHistory} onChange={(e) => setRec({ ...rec, maleHistory: e.target.value })} placeholder="Previous children, mumps, varicocele, surgery, drugs, occupation…" /></div>
            </div>
            <div style={grid}>{WORKUP_FIELDS.map(([k, label]) => <div key={k}><span style={lbl}>{label}</span><input className="form-control" value={rec.workup[k] ?? ""} onChange={(e) => setRec({ ...rec, workup: { ...rec.workup, [k]: e.target.value } })} /></div>)}</div>
            <div><span style={lbl}>Notes</span><textarea className="form-control" rows={2} value={rec.notes} onChange={(e) => setRec({ ...rec, notes: e.target.value })} /></div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-primary" disabled={busy} onClick={async () => { if (await run(() => api.patch(`/fertility/couples/${coupleId}`, rec), "Saved")) setEdit(false); }}>Save</button>
              <button className="btn btn-secondary" onClick={() => setEdit(false)}>Cancel</button>
            </div>
          </>
        )}
      </div>

      {/* Semen analysis */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}><h3 style={{ margin: 0 }}>Semen analysis</h3><button className="btn btn-secondary btn-sm" onClick={() => setShowSemen(!showSemen)}>{showSemen ? "Close" : "+ Add result"}</button></div>
        {showSemen && (
          <>
            <div style={grid}>
              {sIn("Collected", "collectedAt", "", "datetime-local")}{sIn("Abstinence days", "abstinenceDays")}
              {sIn(`Volume ml (≥ ${L.volumeMl})`, "volumeMl")}{sIn(`Concentration M/ml (≥ ${L.concentration})`, "concentrationMPerMl", "0 if none seen")}
              {sIn(`Total motility % (≥ ${L.totalMotility})`, "totalMotilityPct")}{sIn(`Progressive % (≥ ${L.progressive})`, "progressivePct")}
              {sIn(`Normal forms % (≥ ${L.normalForms})`, "morphologyNormalPct")}{sIn(`Vitality % (≥ ${L.vitality})`, "vitalityPct")}
              {sIn(`pH (≥ ${L.ph})`, "ph")}{sIn("WBC M/ml (≤ 1)", "wbcMPerMl")}
            </div>
            <div><span style={lbl}>Notes</span><input className="form-control" value={semen.notes} onChange={(e) => setSemen({ ...semen, notes: e.target.value })} /></div>
            {semen.concentrationMPerMl !== "" && (
              <div>
                <strong style={{ color: semenLive.normal ? "var(--green-400)" : "var(--amber-400)" }}>{semenLive.diagnosis}</strong>
                {semenLive.totalCount != null && <span style={{ color: "var(--text-muted)" }}> · total count {semenLive.totalCount} M (≥ {L.totalCount})</span>}
                {semenLive.findings.length > 0 && <div style={{ color: "var(--text-muted)" }}>{semenLive.findings.join("; ")}</div>}
              </div>
            )}
            <div><button className="btn btn-primary" disabled={busy || semen.concentrationMPerMl === ""} onClick={async () => {
              const body: Record<string, unknown> = {};
              for (const [k, v] of Object.entries(semen)) if (v !== "") body[k] = k === "collectedAt" ? new Date(v).toISOString() : v;
              if (await run(() => api.post(`/fertility/couples/${coupleId}/semen`, body), "Semen analysis saved")) { setSemen({ ...SEMEN_EMPTY }); setShowSemen(false); }
            }}>Save result</button></div>
          </>
        )}
        {c.semenAnalyses.length === 0 ? <div style={{ color: "var(--text-muted)" }}>No semen analyses yet.</div> : (
          <table className="emr-table" style={{ fontSize: "0.78rem" }}>
            <thead><tr><th>Date</th><th>Vol</th><th>Conc.</th><th>Total</th><th>Motility (prog.)</th><th>Normal forms</th><th>Vitality</th><th>Result</th><th>By</th></tr></thead>
            <tbody>
              {c.semenAnalyses.map((s: any) => (
                <tr key={s.id} title={[...(s.findings || []), s.notes].filter(Boolean).join("; ") || undefined}>
                  <td>{new Date(s.collectedAt).toLocaleDateString("en-GB")}</td><td>{s.volumeMl ?? "—"}</td><td>{s.concentrationMPerMl ?? "—"}</td><td>{s.totalCount ?? "—"}</td>
                  <td>{s.totalMotilityPct ?? "—"}% ({s.progressivePct ?? "—"}%)</td><td>{s.morphologyNormalPct ?? "—"}%</td><td>{s.vitalityPct ?? "—"}{s.vitalityPct != null ? "%" : ""}</td>
                  <td style={{ color: s.diagnosis === "Normozoospermia" ? "var(--green-400)" : "var(--amber-400)", fontWeight: 600 }}>{s.diagnosis}</td>
                  <td>{s.reportedBy?.firstName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Reference: WHO laboratory manual for the examination of human semen, 6th edition (2021), lower reference limits.</div>
      </div>

      {/* Cycles */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
        <h3 style={{ margin: 0 }}>Treatment cycles</h3>
        {canPrescribe && c.status !== "CLOSED" && !openCycle && (
          <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1.5fr 1.5fr auto", gap: 8, alignItems: "end" }}>
            <div><span style={lbl}>Type</span><select className="form-control" value={cy.type} onChange={(e) => setCy({ ...cy, type: e.target.value })}><option value="">—</option>{FERTILITY_CYCLE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><span style={lbl}>Day 1 (LMP)</span><input type="date" className="form-control" value={cy.cycleStartDate} onChange={(e) => setCy({ ...cy, cycleStartDate: e.target.value })} /></div>
            <div><span style={lbl}>Protocol</span><input className="form-control" value={cy.protocol} onChange={(e) => setCy({ ...cy, protocol: e.target.value })} placeholder="e.g. Letrozole D3–7; Antagonist" /></div>
            <div><span style={lbl}>Medications</span><input className="form-control" value={cy.medications} onChange={(e) => setCy({ ...cy, medications: e.target.value })} placeholder="e.g. Letrozole 5 mg daily" /></div>
            <button className="btn btn-primary" disabled={busy || !cy.type} onClick={async () => { const r = await run(() => api.post(`/fertility/couples/${coupleId}/cycles`, cy), "Cycle started"); if (r) router.push(`${base}/cycles/${r.data.id}`); }}>Start cycle</button>
          </div>
        )}
        {openCycle && <div>Open cycle: <strong>{openCycle.type}</strong> from {new Date(openCycle.cycleStartDate).toLocaleDateString("en-GB")}. <Link className="btn btn-primary btn-sm" href={`${base}/cycles/${openCycle.id}`}>Open cycle</Link></div>}
        {c.cycles.length === 0 ? <div style={{ color: "var(--text-muted)" }}>No cycles yet.</div> : (
          <table className="emr-table" style={{ fontSize: "0.8rem" }}>
            <thead><tr><th>Day 1</th><th>Type</th><th>Protocol</th><th>Scans</th><th>Eggs / embryos</th><th>βhCG</th><th>Outcome</th><th /></tr></thead>
            <tbody>
              {c.cycles.map((x: any) => (
                <tr key={x.id}>
                  <td>{new Date(x.cycleStartDate).toLocaleDateString("en-GB")}</td><td>{x.type}</td><td>{x.protocol || "—"}</td><td>{x._count?.scans ?? 0}</td>
                  <td>{x.oocytesRetrieved != null ? `${x.oocytesRetrieved} eggs${x.fertilised != null ? `, ${x.fertilised} fertilised` : ""}` : ""}{x.embryosTransferred != null ? `${x.oocytesRetrieved != null ? "; " : ""}${x.embryosTransferred} transferred${x.embryosFrozen ? `, ${x.embryosFrozen} frozen` : ""}` : ""}{x.oocytesRetrieved == null && x.embryosTransferred == null ? "—" : ""}</td>
                  <td>{x.betaHcg != null ? `${x.betaHcg} IU/L` : "—"}</td>
                  <td style={{ color: x.outcome === "Clinical pregnancy" ? "var(--green-400)" : undefined, fontWeight: x.outcome === "Clinical pregnancy" ? 700 : 400 }}>{x.outcome || x.status.replace("_", " ").toLowerCase()}</td>
                  <td><Link className="btn btn-secondary btn-sm" href={`${base}/cycles/${x.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
