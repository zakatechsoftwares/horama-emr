"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend } from "recharts";
import Link from "next/link";

const TEAL_SHADES = ["#2e4a9e", "#4169c4", "#2dd4bf", "#5eead4", "#99f6e4", "#ccfbf1"];

export default function PharmacyDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["pharmacy-dashboard"],
    queryFn: () => api.get("/pharmacy/dashboard").then((r) => r.data),
    refetchInterval: 60_000,
  });

  if (isLoading || !data) {
    return (
      <>
        <TopBar title="Pharmacy Analytics" subtitle="Dashboard & Reports" />
        <div className="page-content" style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
          <span style={{ color: "var(--text-muted)" }}>Loading analytics...</span>
        </div>
      </>
    );
  }

  const criticallyLowCount = data.shopStock.filter(
    (s: any) => s.quantity <= (s.drugItem?.minimumStock || 10)
  ).length;

  // Category breakdown for pie chart
  const categoryMap: Record<string, number> = {};
  data.shopStock.forEach((s: any) => {
    const cat = s.drugItem?.category || "Uncategorised";
    categoryMap[cat] = (categoryMap[cat] || 0) + s.quantity;
  });
  const categoryData = Object.entries(categoryMap)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  // Stock status breakdown
  const totalDrugs = data.shopStock.length;
  const wellStocked = data.shopStock.filter((s: any) => s.quantity > (s.drugItem?.minimumStock || 10) * 2).length;
  const lowStock = data.shopStock.filter((s: any) => s.quantity <= (s.drugItem?.minimumStock || 10) * 2 && s.quantity > (s.drugItem?.minimumStock || 10)).length;
  const critical = criticallyLowCount;

  const stockStatusData = [
    { name: "Well Stocked", value: wellStocked, color: "var(--teal-500)" },
    { name: "Low Stock", value: lowStock, color: "#f59e0b" },
    { name: "Critical", value: critical, color: "#ef4444" },
  ].filter((d) => d.value > 0);

  return (
    <>
      <TopBar title="Pharmacy Analytics" subtitle="Dashboard & Reports" />
      <div className="page-content">

        {/* KPI Row */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 16, marginBottom: 24 }}>
          {[
            { label: "Pending RX", value: data.pendingRx, color: "var(--amber-400)", icon: "⏳" },
            { label: "Dispensed Today", value: data.dispensedToday, color: "var(--teal-400)", icon: "✅" },
            { label: "Stock Alerts", value: data.alertCount, color: data.alertCount > 0 ? "var(--red-400)" : "var(--green-400)", icon: "⚠️" },
            { label: "Near Expiry", value: data.nearExpiryCount, color: data.nearExpiryCount > 0 ? "var(--amber-400)" : "var(--green-400)", icon: "📅" },
            { label: "Critical Stock", value: criticallyLowCount, color: criticallyLowCount > 0 ? "var(--red-400)" : "var(--green-400)", icon: "🔴" },
            { label: "Total Drugs (Shop)", value: totalDrugs, color: "var(--text-primary)", icon: "💊" },
          ].map((kpi, i) => (
            <div key={kpi.label} className="glass animate-fade-up" style={{ padding: 20, animationDelay: `${i * 40}ms` }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.2rem" }}>{kpi.icon}</span>
                <span style={{ fontSize: "1.75rem", fontWeight: 800, color: kpi.color }}>{kpi.value}</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>{kpi.label}</div>
            </div>
          ))}
        </div>

        {/* Charts Row */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 20, marginBottom: 20 }}>
          {/* Top Dispensed Bar Chart */}
          <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "200ms" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
              <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700 }}>Top Dispensed — Last 30 Days</h3>
            </div>
            {data.topDispensed.length === 0 ? (
              <div style={{ color: "var(--text-muted)", textAlign: "center", padding: "40px 0" }}>No dispense data yet</div>
            ) : (
              <div style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.topDispensed} layout="vertical" margin={{ left: 0, right: 16 }}>
                    <XAxis type="number" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis
                      dataKey="drugName"
                      type="category"
                      stroke="var(--text-muted)"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={140}
                      tick={{ fill: "var(--text-muted)" }}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(255,255,255,0.05)" }}
                      contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8 }}
                      labelStyle={{ color: "var(--text-primary)" }}
                    />
                    <Bar dataKey="qty" name="Units Dispensed" radius={[0, 4, 4, 0]}>
                      {data.topDispensed.map((_: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={TEAL_SHADES[index % TEAL_SHADES.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Stock Status Pie */}
          <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "250ms" }}>
            <h3 style={{ margin: "0 0 20px", fontSize: "0.95rem", fontWeight: 700 }}>Shop Stock Status</h3>
            {totalDrugs === 0 ? (
              <div style={{ color: "var(--text-muted)", textAlign: "center", padding: "40px 0" }}>No stock data yet</div>
            ) : (
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={stockStatusData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} innerRadius={40} paddingAngle={3}>
                      {stockStatusData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8 }}
                    />
                    <Legend formatter={(value) => <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{value}</span>} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Row */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
          {/* Critically Low List */}
          <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "300ms" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700 }}>🔴 Critical / Low Stock</h3>
              <Link href="/pharmacy/stock" className="btn btn-secondary btn-sm">Manage →</Link>
            </div>
            {data.shopStock.filter((s: any) => s.quantity <= (s.drugItem?.minimumStock || 10) * 2).length === 0 ? (
              <div style={{ color: "var(--green-400)", textAlign: "center", padding: "20px 0", fontSize: "0.875rem" }}>✅ All drugs well stocked!</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {data.shopStock
                  .filter((s: any) => s.quantity <= (s.drugItem?.minimumStock || 10) * 2)
                  .slice(0, 8)
                  .map((stock: any) => {
                    const isCritical = stock.quantity <= (stock.drugItem?.minimumStock || 10);
                    return (
                      <div key={stock.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", borderRadius: "var(--radius-sm)", background: isCritical ? "rgba(239,68,68,0.06)" : "rgba(245,158,11,0.06)" }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{stock.drugItem?.genericName}</div>
                          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{stock.drugItem?.strength || ""} · Min: {stock.drugItem?.minimumStock}</div>
                        </div>
                        <div style={{ fontWeight: 700, color: isCritical ? "var(--red-400)" : "var(--amber-400)" }}>
                          {stock.quantity} left
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Store Stock Summary */}
          <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "350ms" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700 }}>📦 Store Stock (Top)</h3>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.storeStock.slice(0, 8).map((stock: any) => (
                <div key={stock.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 8, borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{stock.drugItem?.genericName}</div>
                    <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{stock.drugItem?.strength || ""}</div>
                  </div>
                  <div style={{ fontWeight: 700, color: "var(--teal-400)" }}>{stock.quantity}</div>
                </div>
              ))}
              {data.storeStock.length === 0 && (
                <div style={{ color: "var(--text-muted)", textAlign: "center", padding: "20px 0" }}>No store stock yet</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
