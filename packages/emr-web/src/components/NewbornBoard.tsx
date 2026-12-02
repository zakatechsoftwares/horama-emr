"use client";
/** SCBU board: every admitted newborn (under 3 months) with alerts, feeds, weight and jaundice. */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatAge } from "@emr/shared";

export function NewbornBoard({ chartBase }: { chartBase: string }) {
  const { data: rows = [], isLoading } = useQuery<any[]>({
    queryKey: ["neonatal-board"],
    queryFn: () => api.get("/neonatal/board").then((r) => r.data),
    refetchInterval: 60_000,
  });
  return (
    <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
      <table className="emr-table">
        <thead>
          <tr><th>Baby</th><th>Age / GA</th><th>Ward</th><th>Weight</th><th>Feeds (24 h)</th><th>Jaundice</th><th>Alerts</th><th /></tr>
        </thead>
        <tbody>
          {isLoading && <tr><td colSpan={8} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>Loading…</td></tr>}
          {!isLoading && rows.length === 0 && <tr><td colSpan={8} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>No newborns admitted. Babies are admitted from a consultation (choose the SCBU ward).</td></tr>}
          {rows.map((r) => {
            const s = r.summary, p = r.patient;
            const urgent = s.alerts.filter((a: any) => a.level === "URGENT");
            const bili = s.bilirubin;
            return (
              <tr key={r.admission.id} style={urgent.length || bili?.level === "EXCHANGE" ? { background: "rgba(239,68,68,0.06)" } : undefined}>
                <td>
                  <strong>{p.firstName} {p.lastName}</strong>
                  <div style={{ fontSize: "0.72rem", fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</div>
                  {r.admission.admissionDiagnosis && <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{r.admission.admissionDiagnosis}</div>}
                </td>
                <td style={{ fontSize: "0.8rem" }}>
                  {s.ageHours != null && s.ageHours < 96 ? `${s.ageHours} h` : formatAge(p.dob)}
                  <div style={{ color: "var(--text-muted)" }}>{r.gestationWeeks != null ? `${Math.floor(r.gestationWeeks)}+${Math.round((r.gestationWeeks % 1) * 10)} wk` : "GA —"}</div>
                </td>
                <td style={{ fontSize: "0.8rem" }}>{r.admission.ward?.name || "—"}{r.admission.bed ? ` · bed ${r.admission.bed.bedNo}` : ""}{r.admission.status !== "ACTIVE" ? <div style={{ color: "var(--amber-400)" }}>{r.admission.status.replace(/_/g, " ").toLowerCase()}</div> : null}</td>
                <td style={{ fontSize: "0.8rem" }}>
                  {s.latestWeightG ? `${s.latestWeightG} g` : r.birthWeightG ? `${r.birthWeightG} g (birth)` : "—"}
                  {s.weightChangePercent != null && <div style={{ color: s.weightChangePercent <= -10 ? "var(--red-400)" : "var(--text-muted)", fontWeight: s.weightChangePercent <= -10 ? 700 : 400 }}>{s.weightChangePercent > 0 ? "+" : ""}{s.weightChangePercent}% from birth</div>}
                </td>
                <td style={{ fontSize: "0.8rem" }}>
                  {s.intakeLast24hMl} ml{s.intakeMlPerKgPerDay != null ? ` · ${s.intakeMlPerKgPerDay} ml/kg` : ""}
                  {s.targetMlPerKgPerDay != null && <div style={{ color: "var(--text-muted)" }}>target ~{s.targetMlPerKgPerDay}</div>}
                </td>
                <td style={{ fontSize: "0.8rem" }}>
                  {bili ? (
                    <span style={{ color: bili.level === "EXCHANGE" ? "var(--red-400)" : bili.level === "PHOTOTHERAPY" ? "#fb923c" : bili.level === "NEAR_PHOTOTHERAPY" ? "var(--amber-400)" : "var(--green-400)", fontWeight: 600 }}>
                      {bili.value} µmol/L @ {bili.ageHours} h
                      <div style={{ fontWeight: 400 }}>photo {bili.thresholds.phototherapy} · exch {bili.thresholds.exchange}</div>
                    </span>
                  ) : "—"}
                  {s.phototherapy ? <div style={{ color: "var(--teal-400)" }}>phototherapy on</div> : null}
                </td>
                <td style={{ fontSize: "0.78rem" }}>
                  {s.alerts.length === 0 ? <span style={{ color: "var(--text-muted)" }}>{s.latestObservationAt ? "—" : "no obs yet"}</span> : s.alerts.map((a: any, i: number) => (
                    <div key={i} style={{ color: a.level === "URGENT" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{a.level === "URGENT" ? "⛔" : "⚠️"} {a.text}</div>
                  ))}
                  {s.latestObservationAt && <div style={{ color: "var(--text-muted)" }}>last obs {new Date(s.latestObservationAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>}
                </td>
                <td><Link className="btn btn-primary btn-sm" href={`${chartBase}/${r.admission.id}`}>Open chart</Link></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
