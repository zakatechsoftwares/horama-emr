"use client";
import { useQuery } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import { getUpcomingPhysioSessions } from "@/lib/api/physio";
import Link from "next/link";

export default function PhysiotherapistDashboard() {
  const { data: upcoming = [], isLoading } = useQuery({
    queryKey: ["physio-upcoming"],
    queryFn: getUpcomingPhysioSessions,
    refetchInterval: 60_000,
  });

  return (
    <>
      <TopBar title="Physiotherapy Dashboard" subtitle="Today's rehab follow-ups" />
      <div className="page-content">
        <div style={{ marginBottom: 24 }}>
          <Link href="/physiotherapist/sessions" className="btn btn-primary" style={{ padding: "12px 24px" }}>
            🏃 Log / View Sessions
          </Link>
        </div>

        <div className="glass animate-fade-up" style={{ padding: 24 }}>
          <div className="section-title" style={{ marginBottom: 16 }}>Follow-ups Due Today ({upcoming.length})</div>
          {isLoading ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "32px 0" }}>Loading...</div>
          ) : upcoming.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "32px 0" }}>No follow-ups scheduled for today</div>
          ) : (
            <div className="overflow-x-auto"><table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Last Session</th>
                  <th>Last Notes</th>
                </tr>
              </thead>
              <tbody>
                {upcoming.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div>{s.patient.firstName} {s.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{s.patient.hospitalNumber}</div>
                    </td>
                    <td>{new Date(s.sessionDate).toLocaleDateString("en-GB")}</td>
                    <td style={{ color: "var(--text-muted)" }}>{s.progressNotes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
      </div>
    </>
  );
}
