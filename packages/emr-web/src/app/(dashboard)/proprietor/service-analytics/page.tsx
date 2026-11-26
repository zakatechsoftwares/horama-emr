"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

const CATEGORIES = ["CONSULTATION", "PROCEDURE", "SURGICAL_PROCEDURE", "LABOUR", "ULTRASOUND", "AMENITY_WARD", "ANC", "INVESTIGATION", "LABORATORY", "RADIOLOGY", "NURSING", "WARD", "BLOOD_BANK", "REGISTRATION", "PHARMACY", "OTHER"];

function fmt(n: number) {
  return `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
}

interface ServiceRow {
  serviceId: string;
  name: string;
  category: string;
  price: number;
  isActive: boolean;
  ordersCount: number;
  totalQuantity: number;
  totalRevenue: number;
}

export default function ServiceAnalyticsPage() {
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [dateRange, setDateRange] = useState({ from: monthStart, to: today });
  const [categoryFilter, setCategoryFilter] = useState("ALL");

  const { data, isLoading } = useQuery({
    queryKey: ["service-analytics", dateRange, categoryFilter],
    queryFn: () =>
      api.get(`/reports/service-analytics?from=${dateRange.from}&to=${dateRange.to}${categoryFilter !== "ALL" ? `&category=${categoryFilter}` : ""}`).then((r) => r.data),
  });

  const services: ServiceRow[] = data?.services || [];

  const stats = useMemo(() => {
    const totalRevenue = services.reduce((s, r) => s + r.totalRevenue, 0);
    const totalOrders = services.reduce((s, r) => s + r.ordersCount, 0);
    const byCategory: Record<string, number> = {};
    services.forEach((s) => { byCategory[s.category] = (byCategory[s.category] || 0) + s.totalRevenue; });
    const topCategory = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];
    return { totalRevenue, totalOrders, topCategory };
  }, [services]);

  const chartData = services.slice(0, 10).map((s) => ({
    name: s.name,
    revenue: s.totalRevenue,
  }));

  return (
    <>
      <TopBar title="Service Analytics" subtitle="Order volume and revenue per service and drug" />
      <div className="page-content">

        {/* Date range + category filter */}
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
            <label className="form-label">Category</label>
            <SearchableSelect className="form-control" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={{ width: 180 }}>
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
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
            Loading service analytics…
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 20, marginBottom: 24 }}>
              {[
                { label: "Total Revenue (Services + Pharmacy)", value: fmt(stats.totalRevenue), icon: "💰", color: "var(--green-400)" },
                { label: "Total Orders", value: stats.totalOrders, icon: "🧾", color: "var(--teal-400)" },
                {
                  label: "Top Category by Revenue",
                  value: stats.topCategory ? `${stats.topCategory[0].replace(/_/g, " ")} (${fmt(stats.topCategory[1])})` : "—",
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
              <h3 style={{ margin: "0 0 20px", fontSize: "1rem", fontWeight: 700 }}>📊 Top 10 Services & Drugs by Revenue</h3>
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={Math.max(240, chartData.length * 36)}>
                  <BarChart data={chartData} layout="vertical" margin={{ left: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                    <XAxis type="number" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `₦${(v / 1000).toFixed(0)}k`} />
                    <YAxis dataKey="name" type="category" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} width={140} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                      formatter={(v: number) => [fmt(v), "Revenue"]}
                    />
                    <Bar dataKey="revenue" fill="#1a5e8c" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div style={{ height: 240, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
                  No service or drug orders for this period
                </div>
              )}
            </div>

            {/* Full Table */}
            <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-title">All Services & Drugs</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Category</th>
                      <th style={{ textAlign: "right" }}>Price</th>
                      <th style={{ textAlign: "right" }}>Orders</th>
                      <th style={{ textAlign: "right" }}>Qty</th>
                      <th style={{ textAlign: "right" }}>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.length === 0 && (
                      <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No service or drug orders found for this period.</td></tr>
                    )}
                    {services.map((s) => (
                      <tr key={s.serviceId}>
                        <td style={{ fontWeight: 600 }}>{s.name} {!s.isActive && <span className="badge badge-slate" style={{ marginLeft: 6, fontSize: "0.65rem" }}>INACTIVE</span>}</td>
                        <td><span className="badge badge-teal">{s.category.replace(/_/g, " ")}</span></td>
                        <td style={{ textAlign: "right" }}>{fmt(s.price)}</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{s.ordersCount}</td>
                        <td style={{ textAlign: "right" }}>{s.totalQuantity}</td>
                        <td style={{ textAlign: "right", color: "var(--green-400)", fontWeight: 700 }}>{fmt(s.totalRevenue)}</td>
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
