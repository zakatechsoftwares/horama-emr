"use client";
/** Dialysis unit board: today's sessions, the unit's patients, machines, and adding a patient. */
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { formatAge } from "@emr/shared";

const hhmm = (d: string) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const STATUS_BADGE: Record<string, string> = { IN_PROGRESS: "badge-teal", COMPLETED: "badge-green", ABANDONED: "badge-amber" };

export function DialysisUnit({ base }: { base: string }) {
  const { data, refetch, isLoading } = useQuery<any>({ queryKey: ["dialysis-board"], queryFn: () => api.get("/dialysis/board").then((r) => r.data), refetchInterval: 60_000 });
  const [q, setQ] = useState("");
  const { data: found = [] } = useQuery<any[]>({ queryKey: ["dialysis-search", q], queryFn: () => api.get("/dialysis/patient-search", { params: { q } }).then((r) => r.data), enabled: q.trim().length >= 2 });
  const [machine, setMachine] = useState({ name: "", isolation: "None" });

  const addMachine = async () => {
    try { await api.post("/dialysis/machines", machine); toast.success("Machine added"); setMachine({ name: "", isolation: "None" }); refetch(); }
    catch (e: any) { toast.error(e.response?.data?.error || "Could not add"); }
  };
  const toggleMachine = async (m: any) => {
    try { await api.patch(`/dialysis/machines/${m.id}`, { active: !m.active }); refetch(); }
    catch (e: any) { toast.error(e.response?.data?.error || "Could not change"); }
  };

  if (isLoading || !data) return <div style={{ color: "var(--text-muted)" }}>Loading…</div>;
  const empty = (cols: number, text: string) => <tr><td colSpan={cols} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>{text}</td></tr>;

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <h3 style={{ margin: 0, padding: "12px 16px" }}>Today&apos;s sessions</h3>
        <table className="emr-table">
          <thead><tr><th>Patient</th><th>Machine</th><th>Started</th><th>Status</th><th>Latest check</th><th>UF</th><th /></tr></thead>
          <tbody>
            {data.sessions.length === 0 && empty(7, "No sessions today. Open a patient below to start one.")}
            {data.sessions.map((s: any) => {
              const o = s.observations[0];
              return (
                <tr key={s.id}>
                  <td><strong>{s.patient.firstName} {s.patient.lastName}</strong><div style={{ fontSize: "0.72rem", fontFamily: "monospace", color: "var(--teal-400)" }}>{s.patient.hospitalNumber}</div></td>
                  <td>{s.machine?.name || "—"}{s.machine?.isolation && s.machine.isolation !== "None" ? <div style={{ fontSize: "0.72rem", color: "var(--amber-400)" }}>{s.machine.isolation}</div> : null}</td>
                  <td>{hhmm(s.startedAt)}{s.durationHours ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{s.durationHours} h planned</div> : null}</td>
                  <td><span className={`badge ${STATUS_BADGE[s.status] || ""}`}>{s.status.replace("_", " ").toLowerCase()}</span></td>
                  <td style={{ fontSize: "0.78rem" }}>{o ? `${hhmm(o.recordedAt)}: BP ${o.systolic ?? "—"}/${o.diastolic ?? "—"}, P ${o.pulse ?? "—"}` : "—"}</td>
                  <td style={{ fontSize: "0.78rem" }}>{s.status === "COMPLETED" ? `${s.ufAchievedMl ?? "—"} ml` : o?.ufRemovedMl != null ? `${o.ufRemovedMl} / ${s.ufGoalMl ?? "?"} ml` : s.ufGoalMl ? `goal ${s.ufGoalMl} ml` : "—"}</td>
                  <td><Link className="btn btn-primary btn-sm" href={`${base}/sessions/${s.id}`}>{s.status === "IN_PROGRESS" ? "Open" : "View"}</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <div style={{ padding: "12px 16px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Dialysis patients</h3>
          <div style={{ position: "relative", marginLeft: "auto", width: 320 }}>
            <input className="form-control" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a patient: search name or number…" />
            {q.trim().length >= 2 && (
              <div className="glass" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, maxHeight: 260, overflowY: "auto", padding: 4 }}>
                {found.length === 0 && <div style={{ padding: 8, color: "var(--text-muted)" }}>No patients found</div>}
                {found.map((p) => (
                  <Link key={p.id} href={`${base}/patients/${p.id}`} style={{ display: "block", padding: "6px 8px" }}>
                    {p.firstName} {p.lastName} <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span>{p.dialysisProfile?.active ? " · on the unit" : ""}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
        <table className="emr-table">
          <thead><tr><th>Patient</th><th>Indication</th><th>Access</th><th>Hepatitis B / C</th><th>Schedule</th><th>Last session</th><th /></tr></thead>
          <tbody>
            {data.profiles.length === 0 && empty(7, "No patients on the unit yet. Search above to add one; a doctor sets up the dialysis profile.")}
            {data.profiles.map((pr: any) => {
              const p = pr.patient, last = p.dialysisSessions[0];
              return (
                <tr key={pr.id}>
                  <td><strong>{p.firstName} {p.lastName}</strong><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}><span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span> · {p.gender} · {formatAge(p.dob)}</div></td>
                  <td style={{ fontSize: "0.8rem" }}>{pr.indication || "—"}<div style={{ color: "var(--text-muted)" }}>{pr.modality}{pr.dryWeightKg ? ` · dry ${pr.dryWeightKg} kg` : ""}</div></td>
                  <td style={{ fontSize: "0.8rem" }}>{pr.accessType || "—"}{pr.accessSite ? <div style={{ color: "var(--text-muted)" }}>{pr.accessSite}</div> : null}</td>
                  <td style={{ fontSize: "0.8rem" }}>
                    <span style={{ color: pr.hbsAg === "Positive" ? "var(--red-400)" : pr.hbsAg === "Unknown" ? "var(--amber-400)" : undefined, fontWeight: pr.hbsAg === "Positive" ? 700 : 400 }}>HBsAg {pr.hbsAg}</span>
                    <div style={{ color: pr.hcv === "Positive" ? "var(--red-400)" : "var(--text-muted)" }}>HCV {pr.hcv}</div>
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>{pr.sessionsPerWeek ? `${pr.sessionsPerWeek}× / week` : "—"}{pr.durationHours ? ` · ${pr.durationHours} h` : ""}</td>
                  <td style={{ fontSize: "0.8rem" }}>{last ? new Date(last.startedAt).toLocaleDateString("en-GB") : "—"}{last?.urr != null ? <div style={{ color: last.urr < 65 ? "var(--red-400)" : "var(--green-400)" }}>URR {last.urr}%{last.ktv != null ? ` · Kt/V ${last.ktv}` : ""}</div> : null}</td>
                  <td><Link className="btn btn-primary btn-sm" href={`${base}/patients/${p.id}`}>Open</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="glass" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Machines</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          {data.machines.length === 0 && <span style={{ color: "var(--text-muted)" }}>No machines yet. Add the unit&apos;s machines below.</span>}
          {data.machines.map((m: any) => (
            <span key={m.id} className="badge" style={{ padding: "6px 10px", background: m.inUse ? "rgba(20,184,166,0.15)" : "rgba(148,163,184,0.12)" }}>
              {m.name}{m.isolation !== "None" ? ` · ${m.isolation}` : ""} · {m.inUse ? "in use" : "free"}
              {!m.inUse && <button onClick={() => toggleMachine(m)} title="Take out of service" style={{ marginLeft: 6, background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>✕</button>}
            </span>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input className="form-control" style={{ width: 180 }} value={machine.name} onChange={(e) => setMachine({ ...machine, name: e.target.value })} placeholder="Machine name / no." />
          <select className="form-control" style={{ width: 160 }} value={machine.isolation} onChange={(e) => setMachine({ ...machine, isolation: e.target.value })}>
            <option value="None">General</option><option value="Hepatitis B">Hepatitis B</option><option value="Hepatitis C">Hepatitis C</option>
          </select>
          <button className="btn btn-secondary btn-sm" disabled={!machine.name.trim()} onClick={addMachine}>Add machine</button>
        </div>
      </div>
    </div>
  );
}
