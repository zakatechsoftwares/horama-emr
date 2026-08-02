"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell } from "recharts";

const COLORS = ["var(--teal-500)", "var(--blue-500)", "var(--amber-500)", "var(--purple-500)"];

export default function AccountantReportsPage() {
  const [dateRange, setDateRange] = useState({ 
    from: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0], 
    to: new Date().toISOString().split('T')[0] 
  });

  const { data: revData, isLoading: revLoading } = useQuery({
    queryKey: ["reports-revenue", dateRange],
    queryFn: () => api.get(`/reports/revenue?from=${dateRange.from}&to=${dateRange.to}`).then((r) => r.data),
  });

  const { data: actData, isLoading: actLoading } = useQuery({
    queryKey: ["reports-activity", dateRange],
    queryFn: () => api.get(`/reports/activity?from=${dateRange.from}&to=${dateRange.to}`).then((r) => r.data),
  });

  const handleRangeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDateRange({ ...dateRange, [e.target.name]: e.target.value });
  };

  const isLoading = revLoading || actLoading;

  // Transform data for charts
  const revenueTrend = revData?.byDay?.map((d: any) => ({
    date: new Date(d.paidAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    amount: d._sum.amount,
  })) || [];

  const paymentMethods = revData?.byMethod?.map((d: any) => ({
    name: d.method,
    value: d._sum.amount,
  })) || [];

  const exportToCSV = () => {
    if (!revData) return;
    const headers = ["Date", "Revenue Amount"];
    const rows = revenueTrend.map((r: any) => `${r.date},${r.amount}`);
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Revenue_Report_${dateRange.from}_to_${dateRange.to}.csv`;
    a.click();
  };

  return (
    <>
      <TopBar title="Financial Reports" subtitle="Detailed revenue and activity analytics" />
      <div className="page-content">

        {/* Filters */}
        <div className="glass" style={{ padding: "16px 24px", marginBottom: 24, display: "flex", gap: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 16, alignItems: "flex-end" }}>
            <div>
              <label className="form-label">From</label>
              <input type="date" name="from" className="form-control" value={dateRange.from} onChange={handleRangeChange} />
            </div>
            <div>
              <label className="form-label">To</label>
              <input type="date" name="to" className="form-control" value={dateRange.to} onChange={handleRangeChange} />
            </div>
            <button className="btn btn-primary">Update</button>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-secondary" onClick={exportToCSV}>⬇ Export CSV</button>
            <button className="btn btn-secondary" onClick={() => window.print()}>🖨 Print PDF</button>
          </div>
        </div>

        {isLoading ? (
          <div style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>Loading reports...</div>
        ) : (
          <>
            {/* KPIs */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 20, marginBottom: 24 }}>
              <div className="glass animate-fade-up" style={{ padding: 20 }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Revenue</div>
                <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--teal-400)" }}>
                  ₦{(revData?.totalCollected || 0).toLocaleString()}
                </div>
              </div>
              <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "50ms" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Expenses & Payroll</div>
                <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--red-400)" }}>
                  ₦{((revData?.totalExpenses || 0) + (revData?.totalPayroll || 0)).toLocaleString()}
                </div>
              </div>
              <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "100ms" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Net Profit</div>
                <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--green-400)" }}>
                  ₦{(revData?.netProfit || 0).toLocaleString()}
                </div>
              </div>
              <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "150ms" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Outstanding</div>
                <div style={{ fontSize: "1.75rem", fontWeight: 700, color: "var(--amber-400)" }}>
                  ₦{(revData?.totalOutstanding || 0).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 24, marginBottom: 24 }}>
              {/* Revenue Trend Line Chart */}
              <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "200ms" }}>
                <h3 style={{ margin: "0 0 20px", fontSize: "1rem" }}>Revenue Trend</h3>
                <div style={{ height: 300 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={revenueTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                      <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                      <Tooltip 
                        contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}
                        itemStyle={{ color: 'var(--text-default)' }}
                      />
                      <Line type="monotone" dataKey="amount" stroke="var(--teal-400)" strokeWidth={3} dot={{ r: 4, fill: "var(--teal-400)" }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Payment Methods Pie Chart */}
              <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "250ms" }}>
                <h3 style={{ margin: "0 0 20px", fontSize: "1rem" }}>Payment Methods</h3>
                <div style={{ height: 300 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={paymentMethods}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={100}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {paymentMethods.map((entry: any, index: number) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip 
                        contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}
                        itemStyle={{ color: 'var(--text-default)' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                {/* Legend */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
                  {paymentMethods.map((entry: any, index: number) => (
                    <div key={entry.name} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.75rem" }}>
                      <div style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: COLORS[index % COLORS.length] }} />
                      <span>{entry.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Top Debtors Table */}
            <div className="glass animate-fade-up" style={{ padding: 24, animationDelay: "300ms" }}>
              <h3 style={{ margin: "0 0 20px", fontSize: "1rem" }}>Top Debtors (Overall)</h3>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Hospital No.</th>
                      <th>Patient Name</th>
                      <th>Outstanding Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revData?.topDebtors?.length === 0 && (
                      <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--text-muted)", padding: "20px 0" }}>No outstanding balances found.</td></tr>
                    )}
                    {revData?.topDebtors?.map((p: any) => (
                      <tr key={p.id}>
                        <td style={{ color: "var(--teal-400)", fontWeight: 600 }}>{p.hospitalNumber}</td>
                        <td style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</td>
                        <td style={{ fontWeight: 700, color: "var(--amber-400)" }}>₦{p.outstandingBalance.toLocaleString()}</td>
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
