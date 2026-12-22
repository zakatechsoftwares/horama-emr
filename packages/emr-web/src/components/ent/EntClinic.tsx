"use client";
/** ENT clinic: find a patient, and the last 30 days of ENT assessments, audiograms and procedures. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CurrentPatientSelect } from "@/components/CurrentPatientSelect";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function EntClinic({ base }: { base: string }) {
  const router = useRouter();
  const { data: recent = [], isLoading } = useQuery<any[]>({ queryKey: ["ent-recent"], queryFn: () => api.get("/ent/recent").then((r) => r.data) });
  return (
    <div style={{ display: "grid", gap: 16, fontSize: "0.85rem" }}>
      <div className="glass" style={{ padding: 16 }}>
        <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Open a patient&apos;s ENT record</span>
        <div style={{ marginTop: 4 }}>
          <CurrentPatientSelect endpoint="/ent/current-patients" value={null} onChange={(p) => p && router.push(`${base}/${p.id}`)} placeholder="Select from admitted / triaged patients…" />
        </div>
      </div>
      <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
        <h3 style={{ margin: 0, padding: "12px 16px" }}>Last 30 days</h3>
        <table className="emr-table">
          <thead><tr><th>Date</th><th>Patient</th><th>Record</th><th>Details</th><th /></tr></thead>
          <tbody>
            {isLoading && <tr><td colSpan={5} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Loading…</td></tr>}
            {!isLoading && recent.length === 0 && <tr><td colSpan={5} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Nothing recorded in the ENT clinic in the last 30 days.</td></tr>}
            {recent.map((r, i) => (
              <tr key={i}>
                <td>{new Date(r.at).toLocaleDateString("en-GB")}</td>
                <td><strong>{r.patient.firstName} {r.patient.lastName}</strong> <span style={{ fontSize: "0.72rem", fontFamily: "monospace", color: "var(--teal-400)" }}>{r.patient.hospitalNumber}</span></td>
                <td>{r.kind}</td>
                <td style={{ fontSize: "0.8rem" }}>{r.text}</td>
                <td><Link className="btn btn-secondary btn-sm" href={`${base}/${r.patient.id}`}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
