"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

const ROLES = ["DOCTOR", "NURSE", "LAB_SCIENTIST", "LAB_TECHNICIAN", "PHARMACIST", "CASHIER"];
const ROLE_LABELS: Record<string, string> = {
  DOCTOR: "Doctor",
  NURSE: "Nurse",
  LAB_SCIENTIST: "Lab Scientist",
  LAB_TECHNICIAN: "Lab Technician",
  PHARMACIST: "Pharmacist",
  CASHIER: "Cashier",
};

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

interface StaffRow {
  userId: string;
  firstName: string;
  lastName: string;
  role: string;
  actionCount: number;
  amountCollected?: number;
}

export default function StaffPerformancePage() {
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [dateRange, setDateRange] = useState({ from: monthStart, to: today });
  const [roleFilter, setRoleFilter] = useState("ALL");

  const { data, isLoading } = useQuery({
    queryKey: ["staff-performance", dateRange, roleFilter],
    queryFn: () =>
      api.get(`/reports/staff-performance?from=${dateRange.from}&to=${dateRange.to}${roleFilter !== "ALL" ? `&role=${roleFilter}` : ""}`).then((r) => r.data),
  });

  const staff: StaffRow[] = data?.staff || [];

  const stats = useMemo(() => {
    const totalActions = staff.reduce((s, r) => s + r.actionCount, 0);
    const topPerformer = staff[0];
    return {
      totalStaff: staff.length,
      totalActions,
      topPerformer,
    };
  }, [staff]);

  const chartData = staff.slice(0, 10).map((s) => ({
    name: `${s.firstName} ${s.lastName}`,
    actions: s.actionCount,
  }));

  return (
    <>
      <TopBar title="Staff Performance" subtitle="Activity analytics per staff member" />
      <div className="page-content">

        {/* Date range + role filter */}
        <div className="glass animate-fade-up" style={{ padding: "16px 24px", marginBottom: 24, display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label className="form-label">From</label>
            <input
              type="date"
              className="form-control"
              value={dateRange.from}
              onChange={(e) => setDateRange((p) => ({ ...p, from: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">To</label>
            <input
              type="date"
              className="form-control"
              value={dateRange.to}
              onChange={(e) => setDateRange((p) => ({ ...p, to: e.target.value }))}
            />
          </div>
          <div>
            <label className="form-label">Role</label>
            <SearchableSelect className="form-control" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={{ width: 180 }}>
              <option value="ALL">All Roles</option>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </SearchableSelect>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {[
              { label: "This Month", from: monthStart, to: today },
              {
                label: "Last Month",
                from: new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toISOString().split("T")[0],
                to: new Date(new Date().getFullYear(), new Date().getMonth(), 0).toISOString().split("T")[0],
              },
              {
                label: "This Year",
                from: `${new Date().getFullYear()}-01-01`,
                to: today,
              },
            ].map((p) => (
              <button
                key={p.label}
                className="btn btn-secondary btn-sm"
                onClick={() => setDateRange({ from: p.from, to: p.to })}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div style={{ textAlign: "center", padding: "80px 0", color: "var(--text-muted)" }}>
            Loading staff performance…
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 20, marginBottom: 24 }}>
              {[
                { label: "Total Staff Active", value: stats.totalStaff, icon: "👥", color: "var(--teal-400)" },
                { label: "Total Actions Logged", value: stats.totalActions, icon: "📋", color: "var(--teal-400)" },
                {
                  label: "Top Performer",
                  value: stats.topPerformer ? `${stats.topPerformer.firstName} ${stats.topPerformer.lastName} (${stats.topPerformer.actionCount})` : "—",
                  icon: "🏆",
                  color: "var(--amber-400)",
                },
              ].map((s) => (
                <div key={s.label} className="glass stat-card animate-fade-up">
                  <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
                    <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                    <span style={{ fontSize: typeof s.value === "string" ? "1.1rem" : "2rem", fontWeight: 800, color: s.color, wordBreak: "break-word", textAlign: "right" }}>
                      {s.value}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>
                    {s.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Top 10 Chart */}
            <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24 }}>
              <h3 style={{ margin: "0 0 20px", fontSize: "1rem", fontWeight: 700 }}>📊 Top 10 Staff by Activity</h3>
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={Math.max(240, chartData.length * 36)}>
                  <BarChart data={chartData} layout="vertical" margin={{ left: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                    <XAxis type="number" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis dataKey="name" type="category" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} width={140} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                      formatter={(v: number) => [v, "Actions"]}
                    />
                    <Bar dataKey="actions" fill="#1a5e8c" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div style={{ height: 240, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
                  No activity recorded for this period
                </div>
              )}
            </div>

            {/* Full Table */}
            <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-title">All Staff Activity</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                      <th style={{ textAlign: "right" }}>Amount Collected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.length === 0 && (
                      <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No staff activity found for this period.</td></tr>
                    )}
                    {staff.map((s) => (
                      <tr key={s.userId}>
                        <td style={{ fontWeight: 600 }}>{s.firstName} {s.lastName}</td>
                        <td><span className="badge badge-teal">{ROLE_LABELS[s.role] || s.role}</span></td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{s.actionCount}</td>
                        <td style={{ textAlign: "right", color: "var(--green-400)" }}>
                          {s.amountCollected !== undefined ? fmt(s.amountCollected) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
