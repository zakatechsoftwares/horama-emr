"use client";
/** A treatment cycle: follicle-tracking scans with a growth chart, trigger, IUI / egg collection, transfer, βhCG and outcome. */
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { FERTILITY_OUTCOMES, follicleSummary, isIvfCycle, parseFollicles } from "@emr/shared";

const SCAN_EMPTY = { scannedAt: "", rightFollicles: "", leftFollicles: "", endometriumMm: "", oestradiol: "", notes: "" };
const NOTE_COLOR = { INFO: "var(--teal-400)", WATCH: "var(--amber-400)", URGENT: "var(--red-400)" } as const;
const local = (v: string) => (v ? new Date(v).toISOString() : undefined);
const dstr = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

export function FertilityCycle({ cycleId, base, canPrescribe }: { cycleId: string; base: string; canPrescribe: boolean }) {
  const { data: c, refetch } = useQuery<any>({ queryKey: ["fertility-cycle", cycleId], queryFn: () => api.get(`/fertility/cycles/${cycleId}`).then((r) => r.data) });
  const [scan, setScan] = useState({ ...SCAN_EMPTY });
  const [act, setAct] = useState<any>({ triggerAt: "", triggerDrug: "", procedureAt: "", oocytesRetrieved: "", matureOocytes: "", fertilised: "", transferAt: "", embryosTransferred: "", embryosFrozen: "", betaHcg: "", betaHcgAt: "", outcome: "", cancelReason: "" });
  const [busy, setBusy] = useState(false);

  if (!c) return <div style={{ color: "var(--text-muted)" }}>Loading…</div>;
  const ivf = isIvfCycle(c.type), fet = c.type === "Frozen embryo transfer", iui = c.type === "IUI";
  const open = ["ACTIVE", "TRIGGERED", "PROCEDURE_DONE"].includes(c.status);
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 };
  const day = Math.floor((Date.now() - new Date(c.cycleStartDate).getTime()) / 86400000) + 1;
  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); toast.success(ok); await refetch(); return r; }
    catch (e: any) { toast.error(e.response?.data?.error || "Could not save"); return null; }
    finally { setBusy(false); }
  };
  const doAction = (action: string, fields: string[], ok: string) => {
    const body: Record<string, unknown> = { action };
    for (const k of fields) if (act[k] !== "") body[k] = k.endsWith("At") ? local(act[k]) : act[k];
    return run(() => api.patch(`/fertility/cycles/${cycleId}`, body), ok);
  };
  const aIn = (label: string, k: string, type = "number", ph = "") => <div><span style={lbl}>{label}</span><input type={type} step="any" className="form-control" value={act[k]} onChange={(e) => setAct({ ...act, [k]: e.target.value })} placeholder={ph} /></div>;
  const live = follicleSummary(parseFollicles(scan.rightFollicles), parseFollicles(scan.leftFollicles), c.type, scan.endometriumMm ? Number(scan.endometriumMm) : null);

  // Growth chart: lead follicle and endometrium by cycle day
  const pts = c.scans.filter((s: any) => s.summary.lead != null || s.endometriumMm != null);
  const W = 520, H = 180, P = { l: 34, r: 12, t: 10, b: 24 };
  const maxDay = Math.max(16, ...pts.map((s: any) => s.cycleDay + 1));
  const x = (d: number) => P.l + ((d - 1) / (maxDay - 1)) * (W - P.l - P.r);
  const y = (mm: number) => H - P.b - (Math.min(mm, 30) / 30) * (H - P.t - P.b);
  const line = (k: (s: any) => number | null) => pts.filter((s: any) => k(s) != null).map((s: any) => `${x(s.cycleDay)},${y(k(s)!)}`).join(" ");

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 16, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
        <div><span style={lbl}>Couple</span><Link href={`${base}/${c.coupleId}`}><strong>{c.couple.female.firstName} {c.couple.female.lastName}</strong></Link>{c.couple.male ? ` & ${c.couple.male.firstName}` : c.couple.partnerName ? ` & ${c.couple.partnerName}` : ""}</div>
        <div><span style={lbl}>Cycle</span><strong>{c.type}</strong></div>
        <div><span style={lbl}>Day 1</span>{new Date(c.cycleStartDate).toLocaleDateString("en-GB")}{open && <span style={{ color: "var(--text-muted)" }}> · today is day {day}</span>}</div>
        {c.protocol && <div><span style={lbl}>Protocol</span>{c.protocol}</div>}
        {c.medications && <div><span style={lbl}>Medications</span>{c.medications}</div>}
        <div><span style={lbl}>Status</span><strong>{c.outcome || c.status.replace("_", " ").toLowerCase()}</strong>{c.cancelReason ? <span style={{ color: "var(--text-muted)" }}> — {c.cancelReason}</span> : null}</div>
      </div>

      {/* Scans */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
        <h3 style={{ margin: 0 }}>Follicle tracking</h3>
        {pts.length > 0 && (
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: W }}>
            {[0, 10, 18, 20, 30].map((mm) => <g key={mm}><line x1={P.l} x2={W - P.r} y1={y(mm)} y2={y(mm)} stroke={mm === 18 ? "var(--teal-400)" : "var(--border)"} strokeDasharray={mm === 18 ? "4 3" : undefined} /><text x={P.l - 4} y={y(mm) + 3} fontSize="9" textAnchor="end" fill="var(--text-muted)">{mm}</text></g>)}
            {Array.from({ length: maxDay }, (_, i) => i + 1).filter((d) => d % 2 === 1).map((d) => <text key={d} x={x(d)} y={H - 8} fontSize="9" textAnchor="middle" fill="var(--text-muted)">{d}</text>)}
            <polyline points={line((s) => s.summary.lead)} fill="none" stroke="var(--teal-400)" strokeWidth="2" />
            <polyline points={line((s) => s.endometriumMm)} fill="none" stroke="#f472b6" strokeWidth="2" strokeDasharray="5 3" />
            {pts.map((s: any) => s.summary.lead != null && <circle key={s.id} cx={x(s.cycleDay)} cy={y(s.summary.lead)} r="3" fill="var(--teal-400)" />)}
            <text x={W - P.r} y={P.t + 8} fontSize="10" textAnchor="end" fill="var(--teal-400)">lead follicle (mm)</text>
            <text x={W - P.r} y={P.t + 20} fontSize="10" textAnchor="end" fill="#f472b6">endometrium (mm)</text>
          </svg>
        )}
        {c.scans.length === 0 ? <div style={{ color: "var(--text-muted)" }}>No scans yet.</div> : (
          <table className="emr-table" style={{ fontSize: "0.78rem" }}>
            <thead><tr><th>Day</th><th>Date</th><th>Right (mm)</th><th>Left (mm)</th><th>Lead</th><th>≥14 / ≥17</th><th>Endometrium</th><th>E2</th><th>Assessment</th><th>By</th></tr></thead>
            <tbody>
              {c.scans.map((s: any) => (
                <tr key={s.id}>
                  <td><strong>D{s.cycleDay}</strong></td><td>{dstr(s.scannedAt)}</td>
                  <td>{(s.rightFollicles || []).join(", ") || "—"}</td><td>{(s.leftFollicles || []).join(", ") || "—"}</td>
                  <td>{s.summary.lead ?? "—"}</td><td>{s.summary.atLeast14} / {s.summary.atLeast17}</td>
                  <td>{s.endometriumMm ?? "—"}</td><td>{s.oestradiol ?? "—"}</td>
                  <td>{s.summary.notes.map((nt: any, i: number) => <div key={i} style={{ color: NOTE_COLOR[nt.level as keyof typeof NOTE_COLOR] }}>{nt.text}</div>)}{s.notes && <div style={{ color: "var(--text-muted)" }}>{s.notes}</div>}</td>
                  <td>{s.recordedBy?.firstName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {open && (
          <>
            <div style={grid}>
              <div><span style={lbl}>Scan time</span><input type="datetime-local" className="form-control" value={scan.scannedAt} onChange={(e) => setScan({ ...scan, scannedAt: e.target.value })} /></div>
              <div><span style={lbl}>Right ovary follicles (mm)</span><input className="form-control" value={scan.rightFollicles} onChange={(e) => setScan({ ...scan, rightFollicles: e.target.value })} placeholder="e.g. 18, 14, 11" /></div>
              <div><span style={lbl}>Left ovary follicles (mm)</span><input className="form-control" value={scan.leftFollicles} onChange={(e) => setScan({ ...scan, leftFollicles: e.target.value })} placeholder="e.g. 12, 9" /></div>
              <div><span style={lbl}>Endometrium (mm)</span><input type="number" step="any" className="form-control" value={scan.endometriumMm} onChange={(e) => setScan({ ...scan, endometriumMm: e.target.value })} /></div>
              <div><span style={lbl}>Oestradiol (pmol/L)</span><input type="number" step="any" className="form-control" value={scan.oestradiol} onChange={(e) => setScan({ ...scan, oestradiol: e.target.value })} /></div>
            </div>
            <div><span style={lbl}>Notes</span><input className="form-control" value={scan.notes} onChange={(e) => setScan({ ...scan, notes: e.target.value })} placeholder="e.g. Free fluid, cysts" /></div>
            {live.count > 0 && <div>{live.count} follicles · lead {live.lead} mm · {live.atLeast14} ≥ 14 mm{live.notes.map((nt, i) => <div key={i} style={{ color: NOTE_COLOR[nt.level], fontWeight: 600 }}>{nt.text}</div>)}</div>}
            <div><button className="btn btn-primary" disabled={busy} onClick={async () => {
              const body: Record<string, unknown> = {};
              for (const [k, v] of Object.entries(scan)) if (v !== "") body[k] = k === "scannedAt" ? local(v) : v;
              if (await run(() => api.post(`/fertility/cycles/${cycleId}/scans`, body), "Scan saved")) setScan({ ...SCAN_EMPTY });
            }}>Save scan</button></div>
          </>
        )}
      </div>

      {/* Trigger, procedure, transfer */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 14 }}>
        <h3 style={{ margin: 0 }}>Trigger and procedures</h3>
        <div style={grid}>
          <div><span style={lbl}>Trigger</span>{c.triggerAt ? `${dstr(c.triggerAt)} · ${c.triggerDrug}` : "—"}</div>
          {(iui || ivf) && <div><span style={lbl}>{ivf ? "Egg collection" : "IUI"}</span>{c.procedureAt ? dstr(c.procedureAt) : "—"}{ivf && c.oocytesRetrieved != null ? ` · ${c.oocytesRetrieved} eggs, ${c.matureOocytes ?? "?"} mature, ${c.fertilised ?? "?"} fertilised` : ""}</div>}
          {(ivf || fet) && <div><span style={lbl}>Embryo transfer</span>{c.transferAt ? `${dstr(c.transferAt)} · ${c.embryosTransferred} transferred${c.embryosFrozen ? `, ${c.embryosFrozen} frozen` : ""}` : "—"}</div>}
        </div>
        {canPrescribe && open && (
          <>
            {!c.triggerAt && !fet && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1.5fr auto", gap: 8, alignItems: "end" }}>
                {aIn("Trigger time", "triggerAt", "datetime-local")}{aIn("Trigger drug", "triggerDrug", "text", "e.g. hCG 5000 IU IM / GnRH agonist")}
                <button className="btn btn-primary btn-sm" disabled={busy || !act.triggerDrug} onClick={() => doAction("trigger", ["triggerAt", "triggerDrug"], "Trigger recorded")}>Record trigger</button>
              </div>
            )}
            {(iui || ivf) && !c.procedureAt && (
              <div style={{ display: "grid", gridTemplateColumns: ivf ? "1fr 1fr 1fr 1fr auto" : "1fr auto", gap: 8, alignItems: "end" }}>
                {aIn(ivf ? "Egg collection" : "IUI date/time", "procedureAt", "datetime-local")}
                {ivf && aIn("Eggs collected", "oocytesRetrieved")}{ivf && aIn("Mature (MII)", "matureOocytes")}{ivf && aIn("Fertilised (2PN)", "fertilised")}
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => doAction("procedure", ["procedureAt", "oocytesRetrieved", "matureOocytes", "fertilised"], ivf ? "Egg collection recorded" : "IUI recorded")}>Record {ivf ? "collection" : "IUI"}</button>
              </div>
            )}
            {(ivf || fet) && !c.transferAt && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr auto", gap: 8, alignItems: "end" }}>
                {aIn("Transfer date", "transferAt", "datetime-local")}{aIn("Embryos transferred", "embryosTransferred")}{aIn("Embryos frozen", "embryosFrozen")}
                <button className="btn btn-primary btn-sm" disabled={busy || act.embryosTransferred === ""} onClick={() => doAction("transfer", ["transferAt", "embryosTransferred", "embryosFrozen"], "Transfer recorded")}>Record transfer</button>
              </div>
            )}
          </>
        )}
      </div>

      {/* βhCG and outcome */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
        <h3 style={{ margin: 0 }}>Pregnancy test and outcome</h3>
        <div style={grid}>
          <div><span style={lbl}>βhCG</span>{c.betaHcg != null ? `${c.betaHcg} IU/L on ${new Date(c.betaHcgAt).toLocaleDateString("en-GB")}` : "—"}</div>
          <div><span style={lbl}>Outcome</span><strong style={{ color: c.outcome === "Clinical pregnancy" ? "var(--green-400)" : undefined }}>{c.outcome || "—"}</strong></div>
        </div>
        {c.status !== "CANCELLED" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "end", maxWidth: 520 }}>
            {aIn("βhCG IU/L", "betaHcg")}{aIn("Date", "betaHcgAt", "date")}
            <button className="btn btn-secondary btn-sm" disabled={busy || act.betaHcg === ""} onClick={() => run(() => api.post(`/fertility/cycles/${cycleId}/hcg`, { betaHcg: act.betaHcg, betaHcgAt: act.betaHcgAt ? new Date(act.betaHcgAt).toISOString() : undefined }), "βhCG saved")}>Save βhCG</button>
          </div>
        )}
        {canPrescribe && c.status !== "CANCELLED" && (
          <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
            <div><span style={lbl}>Outcome</span><select className="form-control" style={{ width: 240 }} value={act.outcome} onChange={(e) => setAct({ ...act, outcome: e.target.value })}><option value="">—</option>{FERTILITY_OUTCOMES.filter((o) => o !== "Cycle cancelled").map((o) => <option key={o}>{o}</option>)}</select></div>
            <button className="btn btn-primary btn-sm" disabled={busy || !act.outcome} onClick={() => doAction("outcome", ["outcome"], "Outcome recorded")}>Record outcome</button>
            {open && (
              <>
                <input className="form-control" style={{ width: 260, marginLeft: 24 }} value={act.cancelReason} onChange={(e) => setAct({ ...act, cancelReason: e.target.value })} placeholder="Cancel reason (e.g. over-response)" />
                <button className="btn btn-danger btn-sm" disabled={busy || !act.cancelReason.trim()} onClick={() => doAction("cancel", ["cancelReason"], "Cycle cancelled")}>Cancel cycle</button>
              </>
            )}
          </div>
        )}
        {c.outcome === "Clinical pregnancy" && <div style={{ color: "var(--green-400)" }}>Book her into the antenatal clinic in the usual way — the fertility record then closes automatically.</div>}
      </div>
    </div>
  );
}
