"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from "recharts";
import Link from "next/link";

const COLORS = ["#1a5e8c", "#f59e0b", "#22c55e", "#8b5cf6", "#ef4444", "#06b6d4"];

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

export default function ProprietorReportsPage() {
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [dateRange, setDateRange] = useState({ from: monthStart, to: today });

  const { data: revData, isLoading: revLoading } = useQuery({
    queryKey: ["prop-revenue", dateRange],
    queryFn: () =>
      api.get(`/reports/revenue?from=${dateRange.from}&to=${dateRange.to}`).then((r) => r.data),
  });

  const { data: actData, isLoading: actLoading } = useQuery({
    queryKey: ["prop-activity", dateRange],
    queryFn: () =>
      api.get(`/reports/activity?from=${dateRange.from}&to=${dateRange.to}`).then((r) => r.data),
  });

  const isLoading = revLoading || actLoading;

  const revenueTrend =
    revData?.byDay?.map((d: any) => ({
      date: new Date(d.paidAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      amount: Number(d._sum?.amount || 0),
    })) || [];

  const paymentMethods =
    revData?.byMethod?.map((d: any) => ({
      name: d.method.replace(/_/g, " "),
      value: Number(d._sum?.amount || 0),
    })) || [];

  return (
    <>
      <TopBar title="Financial Reports" subtitle="Revenue analytics and hospital activity overview" />
      <div className="page-content">

        {/* Date range picker */}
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
            Loading reports…
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 20, marginBottom: 24 }}>
              {[
                { label: "Total Collected", value: fmt(revData?.totalCollected || 0), icon: "💰", color: "var(--green-400)" },
                { label: "Outstanding Balance", value: fmt(revData?.totalOutstanding || 0), icon: "⚠️", color: "var(--red-400)" },
                { label: "Total Encounters", value: actData?.encounters ?? 0, icon: "🩺", color: "var(--teal-400)" },
                { label: "Patient Visits", value: actData?.visits ?? 0, icon: "👥", color: "var(--teal-400)" },
                { label: "New Admissions", value: actData?.admissions ?? 0, icon: "🛏️", color: "var(--amber-400)" },
                { label: "Discharges", value: actData?.discharges ?? 0, icon: "✅", color: "var(--green-400)" },
              ].map((s) => (
                <div key={s.label} className="glass stat-card animate-fade-up">
                  <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
                    <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                    <span style={{ fontSize: typeof s.value === "string" ? "1.1rem" : "2rem", fontWeight: 800, color: s.color, wordBreak: "break-all" }}>
                      {s.value}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>
                    {s.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Charts row */}
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 24, marginBottom: 24 }}>
              {/* Revenue Trend */}
              <div className="glass animate-fade-up" style={{ padding: 24 }}>
                <h3 style={{ margin: "0 0 20px", fontSize: "1rem", fontWeight: 700 }}>📈 Revenue Trend</h3>
                {revenueTrend.length > 0 ? (
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={revenueTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                      <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `₦${(v / 1000).toFixed(0)}k`} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                        formatter={(v: number) => [fmt(v), "Revenue"]}
                      />
                      <Line type="monotone" dataKey="amount" stroke="#1a5e8c" strokeWidth={3} dot={{ r: 4, fill: "#1a5e8c" }} activeDot={{ r: 6 }} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div style={{ height: 280, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
                    No revenue data for this period
                  </div>
                )}
              </div>

              {/* Payment Methods */}
              <div className="glass animate-fade-up" style={{ padding: 24 }}>
                <h3 style={{ margin: "0 0 20px", fontSize: "1rem", fontWeight: 700 }}>💳 Payment Methods</h3>
                {paymentMethods.length > 0 ? (
                  <>
                    <ResponsiveContainer width="100%" height={200}>
                      <PieChart>
                        <Pie
                          data={paymentMethods}
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={85}
                          paddingAngle={4}
                          dataKey="value"
                        >
                          {paymentMethods.map((_: any, i: number) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                          formatter={(v: number) => [fmt(v), "Amount"]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                      {paymentMethods.map((m: any, i: number) => (
                        <div key={m.name} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.8rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ width: 10, height: 10, borderRadius: 2, background: COLORS[i % COLORS.length] }} />
                            <span>{m.name}</span>
                          </div>
                          <span style={{ fontWeight: 700 }}>{fmt(m.value)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
                    No payment data
                  </div>
                )}
              </div>
            </div>

            {/* Top Debtors */}
            {(revData?.topDebtors?.length || 0) > 0 && (
              <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
                <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div>
                    <div className="section-title">⚠️ Top Outstanding Balances</div>
                    <div className="section-subtitle">Patients with unpaid invoices</div>
                  </div>
                  <Link href="/proprietor/payments" className="btn btn-secondary btn-sm">
                    View All Payments
                  </Link>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table className="emr-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Hospital No.</th>
                        <th>Patient Name</th>
                        <th style={{ textAlign: "right" }}>Outstanding Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {revData?.topDebtors?.map((d: any, i: number) => (
                        <tr key={d.id}>
                          <td style={{ color: "var(--text-muted)", fontWeight: 700 }}>{i + 1}</td>
                          <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 600 }}>
                            {d.hospitalNumber}
                          </td>
                          <td style={{ fontWeight: 600 }}>{d.firstName} {d.lastName}</td>
                          <td style={{ textAlign: "right", fontWeight: 800, color: "var(--red-400)", fontSize: "1rem" }}>
                            {fmt(d.outstandingBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
