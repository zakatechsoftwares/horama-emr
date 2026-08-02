"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import Link from "next/link";

const CHART_COLORS = ["#22c55e", "#f59e0b", "#3b82f6", "#ef4444", "#8b5cf6"];

export default function AccountantPage() {
  const { data: revenue } = useQuery({
    queryKey: ["revenue-report-acc"],
    queryFn: () => api.get("/reports/revenue").then((r) => r.data),
    refetchInterval: 120_000,
  });

  const { data: invoices } = useQuery({
    queryKey: ["all-invoices"],
    queryFn: () => api.get("/billing/invoices?limit=10").then((r) => r.data),
  });
  const { data: analytics } = useQuery({
    queryKey: ["analytics-report-acc"],
    queryFn: () => api.get("/reports/analytics").then((r) => r.data),
    refetchInterval: 120_000,
  });

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
  const statusColor: Record<string, string> = { PAID: "badge-green", PARTIAL: "badge-teal", ISSUED: "badge-amber", WAIVED: "badge-slate" };

  const chartData = (revenue?.byMethod || []).map((m: any) => ({
    name: m.method.replace(/_/g, " "),
    value: Number(m._sum?.amount || 0),
  }));

  const revenueTrendsData = analytics?.revenueTrends || [];
  const topDrugsData = analytics?.topDrugs || [];

  return (
    <>
      <TopBar title="Accountant" subtitle="Financial overview & records" />
      <div className="page-content">

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, marginBottom: 24 }}>
          {[
            { label: "Total Collected (MTD)", value: fmt(analytics?.totalCollected || revenue?.totalCollected), icon: "💰", color: "var(--green-400)" },
            { label: "Total Outstanding", value: fmt(revenue?.totalOutstanding), icon: "⚠️", color: "var(--red-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <span style={{ fontSize: "1.1rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
          <div className="glass animate-fade-up" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
            <Link href="/accountant/reports" className="btn btn-secondary" style={{ justifyContent: "center" }}>📊 Full Reports</Link>
            <Link href="/accountant/outstanding" className="btn btn-secondary" style={{ justifyContent: "center" }}>⚠️ Outstanding</Link>
          </div>
        </div>

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 24 }}>
          {/* Cash Flow Trend */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 20 }}>Cash Flow Trend</div>
            {revenueTrendsData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={revenueTrendsData}>
                  <XAxis dataKey="date" tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickFormatter={v => v.slice(5)} />
                  <YAxis tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickFormatter={(v) => `₦${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={(v: number) => fmt(v)} labelStyle={{ color: '#000' }} contentStyle={{ background: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }} />
                  <Line type="monotone" dataKey="amount" stroke="var(--green-400)" strokeWidth={3} dot={{ r: 4, fill: "var(--green-400)" }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>No trend data yet</div>
            )}
          </div>

          {/* Top Revenue Drivers (Drugs) */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 20 }}>Top Revenue Drivers (Pharmacy)</div>
            {topDrugsData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={topDrugsData} layout="vertical" margin={{ left: 40 }}>
                  <XAxis type="number" tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickFormatter={(v) => `₦${(v / 1000).toFixed(0)}k`} />
                  <YAxis type="category" dataKey="name" tick={{ fill: "var(--text-muted)", fontSize: 11 }} width={120} />
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={{ background: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }} />
                  <Bar dataKey="revenue" fill="var(--blue-500)" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>No pharmacy data yet</div>
            )}
          </div>
        </div>

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
          {/* Revenue by Method */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 20 }}>Payment Method Split</div>
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={chartData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={70} outerRadius={100} label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`} labelLine={false} fontSize={11}>
                    {chartData.map((_: any, i: number) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={{ background: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 260, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>No data yet</div>
            )}
          </div>

          {/* Recent Invoices */}
          <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
              <div className="section-title">Recent Invoices</div>
            </div>
            <div style={{ overflowY: "auto", maxHeight: 280 }}>
              <div className="overflow-x-auto"><table className="emr-table">
                <thead><tr><th>Invoice</th><th>Patient</th><th>Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {(invoices?.data || []).map((inv: any) => (
                    <tr key={inv.id}>
                      <td style={{ fontFamily: "monospace", fontSize: "0.8rem", color: "var(--teal-400)" }}>{inv.invoiceNo}</td>
                      <td style={{ fontSize: "0.85rem" }}>{(inv.patient ? inv.patient.firstName + ' ' + inv.patient.lastName : '')}</td>
                      <td>{fmt(inv.totalAmount)}</td>
                      <td><span className={`badge ${statusColor[inv.status] || "badge-slate"}`}>{inv.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
