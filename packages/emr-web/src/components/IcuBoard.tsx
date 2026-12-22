"use client";
/** ICU / HDU board: every patient currently in critical care, with latest vitals, fluid balance, SOFA and alerts. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CurrentPatientSelect } from "@/components/CurrentPatientSelect";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatAge } from "@emr/shared";

const hhmm = (d: string) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function IcuBoard({ chartBase }: { chartBase: string }) {
  const { data: rows = [], isLoading } = useQuery<any[]>({
    queryKey: ["icu-board"],
    queryFn: () => api.get("/icu/board").then((r) => r.data),
    refetchInterval: 60_000,
  });
  const router = useRouter();
  return (
    <div style={{ display: "grid", gap: 12 }}>
    <div className="glass" style={{ padding: 12, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Bring a patient into ICU / HDU</span>
      <div style={{ flex: 1, minWidth: 280, maxWidth: 480 }}>
        <CurrentPatientSelect endpoint="/icu/current-patients" value={null} onChange={(p) => p?.admissionId && router.push(`${chartBase}/${p.admissionId}`)} placeholder="Select an admitted patient…" emptyText="No patients on admission. ICU / HDU needs an admission first." />
      </div>
    </div>
    <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
      <table className="emr-table">
        <thead>
          <tr><th>Patient</th><th>Unit</th><th>Ward</th><th>Latest vitals</th><th>Support</th><th>Balance (24 h)</th><th>SOFA</th><th>Alerts</th><th /></tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={9} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>Loading…</td></tr>}
          {!isLoading && rows.length === 0 && (
            <tr><td colSpan={9} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>
              No patients in ICU or HDU. Select an admitted patient above, or use 🫁 ICU / HDU on the admission record.
            </td></tr>
          )}
          {rows.map((r) => {
            const s = r.summary, p = r.admission.patient, l = s.latest;
            const urgent = s.alerts.filter((a: any) => a.level === "URGENT");
            const days = Math.floor((Date.now() - new Date(r.stay.startedAt).getTime()) / 86400000);
            return (
              <tr key={r.stay.id} style={urgent.length ? { background: "rgba(239,68,68,0.06)" } : undefined}>
                <td>
                  <strong>{p.firstName} {p.lastName}</strong>
                  <div style={{ fontSize: "0.72rem", fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{p.gender} · {formatAge(p.dob)}{r.admission.admissionDiagnosis ? ` · ${r.admission.admissionDiagnosis}` : ""}</div>
                </td>
                <td>
                  <span className={`badge ${r.stay.level === "ICU" ? "badge-red" : "badge-amber"}`}>{r.stay.level}</span>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>day {days + 1}</div>
                </td>
                <td style={{ fontSize: "0.8rem" }}>{r.admission.ward?.name || "—"}{r.admission.bed ? ` · bed ${r.admission.bed.bedNo}` : ""}</td>
                <td style={{ fontSize: "0.78rem" }}>
                  {l.heartRate != null || l.bloodPressureSystolic != null ? (
                    <>
                      <div>HR {l.heartRate ?? "—"} · BP {l.bloodPressureSystolic ?? "—"}/{l.bloodPressureDiastolic ?? "—"}{l.map != null ? ` (MAP ${l.map})` : ""}</div>
                      <div>RR {l.respiratoryRate ?? "—"} · SpO₂ {l.spo2 ?? "—"}% · T {l.temperature ?? "—"}</div>
                      {l.gcs != null && <div>GCS {l.gcs}</div>}
                    </>
                  ) : <span style={{ color: "var(--text-muted)" }}>no obs yet</span>}
                </td>
                <td style={{ fontSize: "0.78rem" }}>
                  {l.oxygenDevice || "—"}{l.fio2 ? ` · FiO₂ ${l.fio2}%` : ""}{l.ventMode ? <div>{l.ventMode}</div> : null}
                  {s.runningInfusions > 0 && <div style={{ color: "var(--teal-400)" }}>{s.runningInfusions} infusion{s.runningInfusions > 1 ? "s" : ""}</div>}
                </td>
                <td style={{ fontSize: "0.78rem" }}>
                  <strong style={{ color: s.balance24h.balanceMl > 0 ? "var(--teal-400)" : "var(--amber-400)" }}>{s.balance24h.balanceMl > 0 ? "+" : ""}{s.balance24h.balanceMl} ml</strong>
                  <div style={{ color: "var(--text-muted)" }}>in {s.balance24h.intakeMl} · out {s.balance24h.outputMl}</div>
                  <div style={{ color: "var(--text-muted)" }}>urine {s.balance24h.urineMl}</div>
                </td>
                <td style={{ fontSize: "0.8rem" }}>
                  {s.sofa ? (
                    <>
                      <strong>{s.sofa.total}</strong>
                      {s.sofa.previous != null && s.sofa.previous !== s.sofa.total && (
                        <span style={{ color: s.sofa.total > s.sofa.previous ? "var(--red-400)" : "var(--green-400)" }}> {s.sofa.total > s.sofa.previous ? "▲" : "▼"} from {s.sofa.previous}</span>
                      )}
                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{new Date(s.sofa.assessedAt).toLocaleDateString("en-GB")}</div>
                    </>
                  ) : <span style={{ color: "var(--text-muted)" }}>—</span>}
                </td>
                <td style={{ fontSize: "0.78rem" }}>
                  {s.alerts.length === 0 ? <span style={{ color: "var(--text-muted)" }}>—</span> : s.alerts.map((a: any, i: number) => (
                    <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text}</div>
                  ))}
                  {s.latestObservationAt && <div style={{ color: "var(--text-muted)" }}>last obs {hhmm(s.latestObservationAt)}</div>}
                </td>
                <td><Link className="btn btn-primary btn-sm" href={`${chartBase}/${r.admission.id}`}>Open chart</Link></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}
