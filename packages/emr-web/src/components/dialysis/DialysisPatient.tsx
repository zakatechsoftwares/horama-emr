"use client";
/** A dialysis patient: profile (doctor edits), starting a session with pre-dialysis checks, and session history. */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import {
  DIALYSIS_ANTICOAGULATION, DIALYSIS_INDICATIONS, DIALYSIS_MODALITIES, VASCULAR_ACCESS_TYPES, VIRAL_STATUS, formatAge, interdialyticWeightGain,
} from "@emr/shared";

const PROFILE_EMPTY = {
  modality: "Haemodialysis", indication: "", dryWeightKg: "", accessType: "", accessSite: "", accessCreatedAt: "",
  hbsAg: "Unknown", hcv: "Unknown", hiv: "Unknown", virologyDate: "", sessionsPerWeek: "", durationHours: "", bloodFlow: "",
  dialysateFlow: "", dialyser: "", anticoagulation: "", heparinDose: "", notes: "",
};
const START_EMPTY = { machineId: "", preWeightKg: "", preSystolic: "", preDiastolic: "", prePulse: "", preTemperature: "", accessCheck: "", ufGoalMl: "", serviceId: "" };
const d10 = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "");

export function DialysisPatient({ patientId, base, canPrescribe }: { patientId: string; base: string; canPrescribe: boolean }) {
  const router = useRouter();
  const { data, refetch } = useQuery<any>({ queryKey: ["dialysis-patient", patientId], queryFn: () => api.get(`/dialysis/patients/${patientId}`).then((r) => r.data) });
  const { data: machines = [] } = useQuery<any[]>({ queryKey: ["dialysis-machines"], queryFn: () => api.get("/dialysis/machines").then((r) => r.data) });
  const { data: services = [] } = useQuery<any[]>({ queryKey: ["dialysis-services"], queryFn: () => api.get("/dialysis/services").then((r) => r.data) });
  const [pf, setPf] = useState({ ...PROFILE_EMPTY });
  const [editing, setEditing] = useState(false);
  const [st, setSt] = useState({ ...START_EMPTY });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const p = data?.profile;
    if (p) setPf(Object.fromEntries(Object.keys(PROFILE_EMPTY).map((k) => [k, k.endsWith("At") || k === "virologyDate" ? d10(p[k]) : p[k] == null ? "" : String(p[k])])) as typeof PROFILE_EMPTY);
  }, [data?.profile]);

  if (!data) return <div style={{ color: "var(--text-muted)" }}>Loading…</div>;
  const p = data.patient, profile = data.profile;
  const running = data.sessions.find((s: any) => s.status === "IN_PROGRESS");
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 };
  const pIn = (label: string, k: keyof typeof PROFILE_EMPTY, type = "text", ph = "") => (
    <div><span style={lbl}>{label}</span><input type={type} step="any" className="form-control" value={pf[k]} onChange={(e) => setPf({ ...pf, [k]: e.target.value })} placeholder={ph} /></div>
  );
  const pSel = (label: string, k: keyof typeof PROFILE_EMPTY, opts: readonly string[], blank = true) => (
    <div><span style={lbl}>{label}</span><select className="form-control" value={pf[k]} onChange={(e) => setPf({ ...pf, [k]: e.target.value })}>{blank && <option value="">—</option>}{opts.map((o) => <option key={o}>{o}</option>)}</select></div>
  );
  const sIn = (label: string, k: keyof typeof START_EMPTY, ph = "") => (
    <div><span style={lbl}>{label}</span><input type="number" step="any" className="form-control" value={st[k]} onChange={(e) => setSt({ ...st, [k]: e.target.value })} placeholder={ph} /></div>
  );

  const saveProfile = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(pf)) body[k] = v === "" ? null : v;
      await api.put(`/dialysis/patients/${patientId}/profile`, body);
      toast.success("Dialysis profile saved");
      setEditing(false);
      refetch();
    } catch (e: any) { toast.error(e.response?.data?.error || "Could not save"); }
    finally { setBusy(false); }
  };
  const start = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(st)) if (v !== "") body[k] = v;
      const r = await api.post(`/dialysis/patients/${patientId}/sessions`, body);
      if (r.data.warning) toast(r.data.warning, { icon: "⚠️", duration: 8000 });
      if (r.data.weightGain?.high) toast(`Weight gain ${r.data.weightGain.kg} kg${r.data.weightGain.percentOfDryWeight != null ? ` (${r.data.weightGain.percentOfDryWeight}% of dry weight)` : ""} since last session`, { icon: "⚠️", duration: 8000 });
      if (r.data.billing) toast(r.data.billing, { icon: "🧾" });
      toast.success("Session started");
      router.push(`${base}/sessions/${r.data.session.id}`);
    } catch (e: any) { toast.error(e.response?.data?.error || "Could not start"); }
    finally { setBusy(false); }
  };

  const gain = interdialyticWeightGain(st.preWeightKg ? Number(st.preWeightKg) : null, data.lastPostWeightKg, profile?.dryWeightKg);
  const suggestedUf = st.preWeightKg && profile?.dryWeightKg ? Math.max(0, Math.round((Number(st.preWeightKg) - profile.dryWeightKg) * 1000)) : null;
  const chosenMachine = machines.find((m) => m.id === st.machineId);

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 16, display: "flex", gap: 24, flexWrap: "wrap", alignItems: "center" }}>
        <div><span style={lbl}>Patient</span><strong style={{ fontSize: "1.05rem" }}>{p.firstName} {p.lastName}</strong> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span> · {p.gender} · {formatAge(p.dob)}</div>
        {data.admission && <div><span style={lbl}>Admitted</span>{data.admission.ward?.name || "awaiting bed"}</div>}
        {profile && <div><span style={lbl}>Dry weight</span><strong>{profile.dryWeightKg ?? "—"} kg</strong></div>}
        {data.lastPostWeightKg != null && <div><span style={lbl}>Last post weight</span>{data.lastPostWeightKg} kg</div>}
      </div>

      {/* Profile */}
      <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Dialysis profile {profile && !profile.active && <span className="badge badge-amber">inactive</span>}</h3>
          {canPrescribe && !editing && <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>{profile ? "Edit" : "Set up profile"}</button>}
        </div>
        {!profile && !editing && <div style={{ color: "var(--text-muted)" }}>{canPrescribe ? "Not on the dialysis unit yet. Set up the profile to start sessions." : "A doctor needs to set up this patient's dialysis profile before the first session."}</div>}
        {profile && !editing && (
          <div style={grid}>
            <div><span style={lbl}>Indication</span>{profile.indication || "—"} <span style={{ color: "var(--text-muted)" }}>({profile.modality})</span></div>
            <div><span style={lbl}>Access</span>{profile.accessType || "—"}{profile.accessSite ? `, ${profile.accessSite}` : ""}{profile.accessCreatedAt ? <span style={{ color: "var(--text-muted)" }}> · {new Date(profile.accessCreatedAt).toLocaleDateString("en-GB")}</span> : null}</div>
            <div><span style={lbl}>Virology</span><span style={{ color: profile.hbsAg === "Positive" ? "var(--red-400)" : undefined }}>HBsAg {profile.hbsAg}</span> · HCV {profile.hcv} · HIV {profile.hiv}{profile.virologyDate ? <div style={{ color: "var(--text-muted)" }}>tested {new Date(profile.virologyDate).toLocaleDateString("en-GB")}</div> : null}</div>
            <div><span style={lbl}>Prescription</span>{profile.sessionsPerWeek ? `${profile.sessionsPerWeek}×/wk` : "—"}{profile.durationHours ? ` · ${profile.durationHours} h` : ""}{profile.bloodFlow ? ` · Qb ${profile.bloodFlow}` : ""}{profile.dialysateFlow ? ` · Qd ${profile.dialysateFlow}` : ""}</div>
            <div><span style={lbl}>Dialyser / anticoagulation</span>{profile.dialyser || "—"} · {profile.anticoagulation || "—"}{profile.heparinDose ? ` (${profile.heparinDose})` : ""}</div>
            {profile.notes && <div><span style={lbl}>Notes</span>{profile.notes}</div>}
          </div>
        )}
        {editing && (
          <>
            <div style={grid}>
              {pSel("Modality", "modality", DIALYSIS_MODALITIES, false)}
              {pSel("Indication", "indication", DIALYSIS_INDICATIONS)}
              {pIn("Dry weight kg", "dryWeightKg", "number")}
              {pSel("Access", "accessType", VASCULAR_ACCESS_TYPES)}
              {pIn("Access site", "accessSite", "text", "e.g. Left radiocephalic")}
              {pIn("Access created", "accessCreatedAt", "date")}
            </div>
            <div style={grid}>
              {pSel("HBsAg", "hbsAg", VIRAL_STATUS, false)}
              {pSel("Anti-HCV", "hcv", VIRAL_STATUS, false)}
              {pSel("HIV", "hiv", VIRAL_STATUS, false)}
              {pIn("Virology date", "virologyDate", "date")}
            </div>
            <div style={grid}>
              {pIn("Sessions / week", "sessionsPerWeek", "number")}
              {pIn("Hours / session", "durationHours", "number")}
              {pIn("Blood flow ml/min", "bloodFlow", "number")}
              {pIn("Dialysate flow ml/min", "dialysateFlow", "number")}
              {pIn("Dialyser", "dialyser", "text", "e.g. F6HPS")}
              {pSel("Anticoagulation", "anticoagulation", DIALYSIS_ANTICOAGULATION)}
              {pIn("Heparin dose", "heparinDose", "text", "e.g. 2000 IU bolus + 1000 IU/h")}
            </div>
            <div><span style={lbl}>Notes</span><textarea className="form-control" rows={2} value={pf.notes} onChange={(e) => setPf({ ...pf, notes: e.target.value })} /></div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-primary" disabled={busy} onClick={saveProfile}>Save profile</button>
              <button className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </>
        )}
      </div>

      {/* Start a session */}
      {profile?.active && (
        running ? (
          <div className="glass" style={{ padding: 16 }}>
            Session running since {new Date(running.startedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}{running.machine ? ` on ${running.machine.name}` : ""}. <Link className="btn btn-primary btn-sm" href={`${base}/sessions/${running.id}`}>Open session</Link>
          </div>
        ) : (
          <div className="glass" style={{ padding: 16, display: "grid", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Start a session</h3>
            <div style={grid}>
              <div>
                <span style={lbl}>Machine</span>
                <select className="form-control" value={st.machineId} onChange={(e) => setSt({ ...st, machineId: e.target.value })}>
                  <option value="">—</option>
                  {machines.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}{m.isolation !== "None" ? ` (${m.isolation})` : ""}</option>)}
                </select>
                {machines.filter((m) => m.active).length === 0 && <div style={{ fontSize: "0.75rem", color: "var(--amber-400)" }}>No machines yet. <Link href={base} style={{ textDecoration: "underline" }}>Add them on the Dialysis unit page</Link> (Machines box at the bottom).</div>}
                {chosenMachine && profile.hbsAg === "Positive" && chosenMachine.isolation !== "Hepatitis B" && <div style={{ color: "var(--red-400)", fontSize: "0.75rem" }}>HBsAg positive: needs a Hepatitis B machine</div>}
              </div>
              {sIn("Pre weight kg", "preWeightKg")}
              {sIn("BP systolic", "preSystolic")}
              {sIn("BP diastolic", "preDiastolic")}
              {sIn("Pulse", "prePulse")}
              {sIn("Temp °C", "preTemperature")}
              {sIn("UF goal ml", "ufGoalMl", suggestedUf != null ? `to dry weight: ${suggestedUf}` : "")}
            </div>
            {gain && <div style={{ color: gain.high ? "var(--amber-400)" : "var(--text-muted)" }}>Weight gain since last session: {gain.kg} kg{gain.percentOfDryWeight != null ? ` (${gain.percentOfDryWeight}% of dry weight)` : ""}{gain.high ? " — high" : ""}</div>}
            <div style={grid}>
              <div style={{ gridColumn: "span 2" }}><span style={lbl}>Access check</span><input className="form-control" value={st.accessCheck} onChange={(e) => setSt({ ...st, accessCheck: e.target.value })} placeholder="e.g. Good thrill and bruit, no redness" /></div>
              <div style={{ gridColumn: "span 2" }}>
                <span style={lbl}>Bill as</span>
                <select className="form-control" value={st.serviceId} onChange={(e) => setSt({ ...st, serviceId: e.target.value })}>
                  <option value="">Don&apos;t bill here</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name} — ₦{Number(s.price).toLocaleString()}</option>)}
                </select>
              </div>
            </div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.78rem" }}>Prescription from the profile: {profile.durationHours ?? "?"} h, blood flow {profile.bloodFlow ?? "?"}, {profile.dialyser || "dialyser not set"}, {profile.anticoagulation || "anticoagulation not set"}.</div>
            <div><button className="btn btn-primary" disabled={busy} onClick={start}>Start session</button></div>
          </div>
        )
      )}

      {/* History */}
      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <h3 style={{ margin: 0, padding: "12px 16px" }}>Sessions</h3>
        <table className="emr-table" style={{ fontSize: "0.8rem" }}>
          <thead><tr><th>Date</th><th>Machine</th><th>Weight pre → post</th><th>BP pre → post</th><th>UF</th><th>URR</th><th>Kt/V</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data.sessions.length === 0 && <tr><td colSpan={9} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>No sessions yet.</td></tr>}
            {data.sessions.map((s: any) => (
              <tr key={s.id}>
                <td>{new Date(s.startedAt).toLocaleDateString("en-GB")}</td>
                <td>{s.machine?.name || "—"}</td>
                <td>{s.preWeightKg ?? "—"} → {s.postWeightKg ?? "—"}</td>
                <td>{s.preSystolic ?? "—"}/{s.preDiastolic ?? "—"} → {s.postSystolic ?? "—"}/{s.postDiastolic ?? "—"}</td>
                <td>{s.ufAchievedMl ?? "—"}</td>
                <td style={{ color: s.urr != null ? (s.urr < 65 ? "var(--red-400)" : "var(--green-400)") : undefined }}>{s.urr != null ? `${s.urr}%` : "—"}</td>
                <td style={{ color: s.ktv != null ? (s.ktv < 1.2 ? "var(--red-400)" : "var(--green-400)") : undefined }}>{s.ktv ?? "—"}</td>
                <td>{s.status.replace("_", " ").toLowerCase()}</td>
                <td><Link className="btn btn-secondary btn-sm" href={`${base}/sessions/${s.id}`}>View</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
