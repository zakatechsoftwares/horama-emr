"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";

interface DashboardStats {
  pendingCount: number;
  completedTodayCount: number;
  statCount: number;
  urgentCount: number;
  recentCompleted: any[];
}

export default function LaboratoryDashboard() {
  const { data: stats, refetch } = useQuery<DashboardStats>({
    queryKey: ["lab-dashboard"],
    queryFn: () => api.get("/investigations/dashboard?category=LABORATORY").then((r) => r.data),
    refetchInterval: 30_000,
  });

  useWebSocket({ [NotificationType.INVESTIGATION_ORDERED]: () => refetch(), [NotificationType.RESULT_AVAILABLE]: () => refetch() });

  const urgencyColor = { STAT: "badge-red", URGENT: "badge-amber", ROUTINE: "badge-slate" };

  return (
    <>
      <TopBar title="Laboratory Dashboard" subtitle="Overview of daily operations and lab queue" />
      <div className="page-content">

        {/* Action Bar */}
        <div style={{ marginBottom: 24, display: "flex", gap: 12 }}>
          <Link href="/laboratory/queue" className="btn btn-primary" style={{ padding: "12px 24px", fontSize: "1rem" }}>
            🔬 View Test Queue
          </Link>
          <Link href="/laboratory/parameters" className="btn btn-secondary" style={{ padding: "12px 24px", fontSize: "1rem" }}>
            ⚙️ Manage Standard Parameters
          </Link>
          <Link href="/laboratory/antibiotics" className="btn btn-secondary" style={{ padding: "12px 24px", fontSize: "1rem" }}>
            💊 Antibiotic Sensitivity Panel
          </Link>
        </div>

        {/* Stats Grid */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16, marginBottom: 24 }}>
          {[
            { label: "Pending Tests", value: stats?.pendingCount ?? "-", icon: "🔬", color: "var(--teal-400)" },
            { label: "Completed Today", value: stats?.completedTodayCount ?? "-", icon: "✅", color: "var(--green-400)" },
            { label: "STAT Orders", value: stats?.statCount ?? "-", icon: "🚨", color: "var(--red-400)" },
            { label: "Urgent Orders", value: stats?.urgentCount ?? "-", icon: "⚡", color: "var(--amber-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <span style={{ fontSize: "2.25rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Recent Results */}
        <div className="glass animate-fade-up" style={{ padding: 24 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <div>
              <div className="section-title">Recently Completed</div>
              <div className="section-subtitle">Tests that have just been resulted today</div>
            </div>
          </div>
          
          <div className="overflow-x-auto"><table className="emr-table">
            <thead>
              <tr>
                <th>Test</th>
                <th>Patient</th>
                <th>Time Completed</th>
              </tr>
            </thead>
            <tbody>
              {!stats?.recentCompleted?.length ? (
                <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--text-muted)", padding: "32px 0" }}>No results entered today</td></tr>
              ) : (
                stats.recentCompleted.map((inv) => (
                  <tr key={inv.id}>
                    <td style={{ fontWeight: 600 }}>{inv.service?.name}</td>
                    <td>
                      <div>{inv.encounter?.patient ? inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName : ''}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.encounter?.patient?.hospitalNumber}</div>
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>
                      {new Date(inv.resultedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table></div>
        </div>

      </div>
    </>
  );
}
