"use client";
/** Fertility clinic list: couples with their latest cycle and semen result, and opening a new couple record. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { formatAge } from "@emr/shared";

function PatientPicker({ gender, value, onPick, placeholder }: { gender: "FEMALE" | "MALE"; value: any; onPick: (p: any) => void; placeholder: string }) {
  const [q, setQ] = useState("");
  const { data: found = [] } = useQuery<any[]>({ queryKey: ["fertility-search", gender, q], queryFn: () => api.get("/fertility/patient-search", { params: { q, gender } }).then((r) => r.data), enabled: q.trim().length >= 2 });
  if (value) return <div className="form-control" style={{ display: "flex", justifyContent: "space-between" }}><span>{value.firstName} {value.lastName} <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{value.hospitalNumber}</span></span><button type="button" onClick={() => onPick(null)} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>✕</button></div>;
  return (
    <div style={{ position: "relative" }}>
      <input className="form-control" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      {q.trim().length >= 2 && (
        <div className="glass" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, maxHeight: 240, overflowY: "auto", padding: 4 }}>
          {found.length === 0 && <div style={{ padding: 8, color: "var(--text-muted)" }}>No {gender === "FEMALE" ? "female" : "male"} patients found</div>}
          {found.map((p) => <button type="button" key={p.id} onClick={() => { onPick(p); setQ(""); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 8px", background: "none", border: "none", color: "inherit", cursor: "pointer" }}>{p.firstName} {p.lastName} <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span> · {formatAge(p.dob)}</button>)}
        </div>
      )}
    </div>
  );
}

export function FertilityList({ base, canPrescribe }: { base: string; canPrescribe: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState("ACTIVE");
  const { data: couples = [], isLoading } = useQuery<any[]>({ queryKey: ["fertility-couples", status], queryFn: () => api.get("/fertility/couples", { params: { status: status || undefined } }).then((r) => r.data) });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<{ female: any; male: any; partnerName: string; infertilityType: string; durationYears: string }>({ female: null, male: null, partnerName: "", infertilityType: "", durationYears: "" });
  const lbl = { fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };

  const create = async () => {
    try {
      const r = await api.post("/fertility/couples", { femalePatientId: f.female?.id, malePatientId: f.male?.id, partnerName: f.partnerName, infertilityType: f.infertilityType, durationYears: f.durationYears });
      toast.success("Fertility record opened");
      router.push(`${base}/${r.data.id}`);
    } catch (e: any) {
      if (e.response?.data?.coupleId) { toast(e.response.data.error, { icon: "ℹ️" }); router.push(`${base}/${e.response.data.coupleId}`); return; }
      toast.error(e.response?.data?.error || "Could not open the record");
    }
  };

  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {["ACTIVE", "PREGNANT", "CLOSED", ""].map((s) => <button key={s} className={`btn btn-sm ${status === s ? "btn-primary" : "btn-secondary"}`} onClick={() => setStatus(s)}>{s ? s[0] + s.slice(1).toLowerCase() : "All"}</button>)}
        {canPrescribe && <button className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }} onClick={() => setOpen(!open)}>+ New couple</button>}
      </div>

      {open && (
        <div className="glass" style={{ padding: 16, display: "grid", gap: 10 }}>
          <h3 style={{ margin: 0 }}>Open a fertility record</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><span style={lbl}>Woman (registered patient)</span><PatientPicker gender="FEMALE" value={f.female} onPick={(p) => setF({ ...f, female: p })} placeholder="Search name or number…" /></div>
            <div>
              <span style={lbl}>Partner (registered patient, or his name)</span>
              <PatientPicker gender="MALE" value={f.male} onPick={(p) => setF({ ...f, male: p })} placeholder="Search name or number…" />
              {!f.male && <input className="form-control" style={{ marginTop: 6 }} value={f.partnerName} onChange={(e) => setF({ ...f, partnerName: e.target.value })} placeholder="…or type his name if not registered" />}
            </div>
            <div><span style={lbl}>Infertility</span><select className="form-control" value={f.infertilityType} onChange={(e) => setF({ ...f, infertilityType: e.target.value })}><option value="">—</option><option>Primary</option><option>Secondary</option></select></div>
            <div><span style={lbl}>Trying for (years)</span><input type="number" step="any" className="form-control" value={f.durationYears} onChange={(e) => setF({ ...f, durationYears: e.target.value })} /></div>
          </div>
          <div><button className="btn btn-primary" disabled={!f.female} onClick={create}>Open record</button></div>
        </div>
      )}

      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <table className="emr-table">
          <thead><tr><th>Woman</th><th>Partner</th><th>Infertility</th><th>Semen</th><th>Latest cycle</th><th>Status</th><th /></tr></thead>
          <tbody>
            {isLoading && <tr><td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Loading…</td></tr>}
            {!isLoading && couples.length === 0 && <tr><td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>No couples{status ? ` (${status.toLowerCase()})` : ""}.{canPrescribe ? " Use + New couple to open a record." : ""}</td></tr>}
            {couples.map((c) => {
              const cy = c.cycles[0], sa = c.semenAnalyses[0];
              return (
                <tr key={c.id}>
                  <td><strong>{c.female.firstName} {c.female.lastName}</strong><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}><span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{c.female.hospitalNumber}</span> · {formatAge(c.female.dob)}</div></td>
                  <td style={{ fontSize: "0.8rem" }}>{c.male ? `${c.male.firstName} ${c.male.lastName}` : c.partnerName || "—"}</td>
                  <td style={{ fontSize: "0.8rem" }}>{c.infertilityType || "—"}{c.durationYears ? ` · ${c.durationYears} yr` : ""}{(c.diagnoses || []).length ? <div style={{ color: "var(--text-muted)" }}>{c.diagnoses.join(", ")}</div> : null}</td>
                  <td style={{ fontSize: "0.8rem" }}>{sa ? <span style={{ color: sa.diagnosis === "Normozoospermia" ? "var(--green-400)" : "var(--amber-400)" }}>{sa.diagnosis}</span> : "—"}</td>
                  <td style={{ fontSize: "0.8rem" }}>{cy ? <>{cy.type}<div style={{ color: "var(--text-muted)" }}>{new Date(cy.cycleStartDate).toLocaleDateString("en-GB")} · {cy.outcome || cy.status.replace("_", " ").toLowerCase()}</div></> : "—"}</td>
                  <td><span className={`badge ${c.status === "PREGNANT" ? "badge-green" : c.status === "CLOSED" ? "" : "badge-teal"}`}>{c.status.toLowerCase()}</span>{c.status === "CLOSED" && c.closeReason && <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{c.closeReason}</div>}</td>
                  <td><Link className="btn btn-primary btn-sm" href={`${base}/${c.id}`}>Open</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
