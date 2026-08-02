"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { BarChart, Bar, AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import Link from "next/link";

const CHART_COLORS = ["#1a5e8c", "#f59e0b", "#ef4444", "#22c55e", "#8b5cf6"];

export default function ProprietorPage() {
  const { data: revenue } = useQuery({
    queryKey: ["revenue-report"],
    queryFn: () => api.get("/reports/revenue").then((r) => r.data),
    refetchInterval: 60_000,
  });

  const { data: analytics } = useQuery({
    queryKey: ["analytics-report"],
    queryFn: () => api.get("/reports/analytics").then((r) => r.data),
    refetchInterval: 60_000,
  });

  const { data: approvals, refetch: refetchApprovals } = useQuery({
    queryKey: ["pending-approvals"],
    queryFn: () => api.get("/billing/pending-approvals").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const { data: activity } = useQuery({
    queryKey: ["activity-report"],
    queryFn: () => api.get("/reports/activity").then((r) => r.data),
  });

  useWebSocket({ [NotificationType.APPROVAL_REQUEST]: () => refetchApprovals() });

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const totalPending = (approvals?.discounts?.length || 0) + (approvals?.partPayments?.length || 0) + (approvals?.exemptions?.length || 0) + (approvals?.wardClearances?.length || 0);

  const revenueTrendsData = analytics?.revenueTrends || [];
  const incomeSourceData = analytics?.incomeSource || [];
  const topDiagnosesData = analytics?.topDiagnoses || [];

  return (
    <>
      <TopBar title="Proprietor Dashboard" subtitle="Revenue overview & advanced analytics" />
      <div className="page-content">

        {/* Revenue Stats */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16, marginBottom: 24 }}>
          {[
            { label: "Total Collected (MTD)", value: fmt(analytics?.totalCollected || revenue?.totalCollected), icon: "💰", color: "var(--green-400)" },
            { label: "Outstanding Balance", value: fmt(revenue?.totalOutstanding), icon: "⚠️", color: "var(--red-400)" },
            { label: "Pending Approvals", value: totalPending, icon: "🔔", color: "var(--amber-400)" },
            { label: "Patients Today", value: activity?.visits || 0, icon: "👥", color: "var(--teal-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <span style={{ fontSize: typeof s.value === "string" ? "1.1rem" : "2rem", fontWeight: 800, color: s.color, wordBreak: "break-all" }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
        </div>

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 24 }}>
          {/* Revenue Trend Area Chart */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 20 }}>Revenue Growth (Current Month)</div>
            {revenueTrendsData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={revenueTrendsData}>
                  <defs>
                    <linearGradient id="colorAmt" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--teal-500)" stopOpacity={0.8}/>
                      <stop offset="95%" stopColor="var(--teal-500)" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="date" tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickFormatter={v => v.slice(5)} />
                  <YAxis tick={{ fill: "var(--text-muted)", fontSize: 11 }} tickFormatter={(v) => `₦${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={(v: number) => fmt(v)} labelStyle={{ color: '#000' }} contentStyle={{ background: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }} />
                  <Area type="monotone" dataKey="amount" stroke="var(--teal-400)" fillOpacity={1} fill="url(#colorAmt)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 260, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>No revenue data yet</div>
            )}
          </div>

          {/* Income Source Donut Chart */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 20 }}>Income Source Split</div>
            {incomeSourceData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={incomeSourceData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={70} outerRadius={100} label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`} labelLine={false} fontSize={11}>
                    {incomeSourceData.map((_: any, i: number) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => fmt(v)} contentStyle={{ background: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 260, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>No invoice data yet</div>
            )}
          </div>
        </div>

        <div className="max-lg:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 20 }}>
          {/* Top Diagnoses Bar Chart */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 20 }}>Top Diagnoses</div>
            {topDiagnosesData.length > 0 ? (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={topDiagnosesData} layout="vertical" margin={{ left: 40 }}>
                  <XAxis type="number" tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" tick={{ fill: "var(--text-muted)", fontSize: 11 }} width={120} />
                  <Tooltip contentStyle={{ background: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }} />
                  <Bar dataKey="count" fill="var(--amber-500)" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 280, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>No diagnoses data yet</div>
            )}
          </div>

          {/* Pending Approvals */}
          <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div className="section-title">Pending Approvals</div>
              <Link href="/approvals" className="btn btn-secondary btn-sm">View All</Link>
            </div>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
              {totalPending === 0 && (
                <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "24px 0", fontSize: "0.875rem" }}>
                  ✅ No pending approvals
                </div>
              )}
              {(approvals?.discounts || []).slice(0, 3).map((d: any) => (
                <div key={d.id} style={{ padding: "12px", borderRadius: "var(--radius-md)", border: "1px solid rgba(245,158,11,0.2)", background: "rgba(245,158,11,0.06)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>Discount Request</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{d.invoice?.patient ? d.invoice.patient.firstName + ' ' + d.invoice.patient.lastName : ''} • ₦{Number(d.amount).toLocaleString()}</div>
                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>{d.reason}</div>
                    </div>
                    <Link href="/approvals" className="btn btn-primary btn-sm">Review</Link>
                  </div>
                </div>
              ))}
              {(approvals?.partPayments || []).slice(0, 2).map((p: any) => (
                <div key={p.id} style={{ padding: "12px", borderRadius: "var(--radius-md)", border: "1px solid rgba(26,94,140,0.2)", background: "rgba(26,94,140,0.06)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>Part-Payment Request</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{p.invoice?.patient ? p.invoice.patient.firstName + ' ' + p.invoice.patient.lastName : ''} • Pay ₦{Number(p.amountNow).toLocaleString()} now</div>
                    </div>
                    <Link href="/approvals" className="btn btn-primary btn-sm">Review</Link>
                  </div>
                </div>
              ))}
              {(approvals?.wardClearances || []).slice(0, 2).map((w: any) => (
                <div key={w.id} style={{ padding: "12px", borderRadius: "var(--radius-md)", border: "1px solid rgba(239,68,68,0.2)", background: "rgba(239,68,68,0.06)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>Ward Clearance Request</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{w.invoice?.patient ? w.invoice.patient.firstName + ' ' + w.invoice.patient.lastName : ''} • Unpaid: ₦{Number(w.invoice?.balanceDue).toLocaleString()}</div>
                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>{w.reason}</div>
                    </div>
                    <Link href="/approvals" className="btn btn-primary btn-sm">Review</Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Quick Action Tiles */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginTop: 20, marginBottom: 20 }}>
          {[
            { href: "/proprietor/payments", icon: "💳", label: "Payments Log", desc: "View all payment transactions with advanced filters" },
            { href: "/proprietor/reports", icon: "📊", label: "Financial Reports", desc: "Revenue trends, charts & outstanding balances" },
            { href: "/proprietor/discounts", icon: "🏷️", label: "Discount Log", desc: "Audit trail of all discount requests" },
            { href: "/proprietor/exemptions", icon: "🎟️", label: "Exemption Log", desc: "All exemption requests and approvals" },
          ].map((t) => (
            <Link key={t.href} href={t.href} style={{ textDecoration: "none" }}>
              <div className="glass animate-fade-up" style={{ padding: "20px 22px", cursor: "pointer", transition: "all 0.2s ease", border: "1px solid var(--border-color)" }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = "var(--teal-400)")}
                onMouseLeave={e => (e.currentTarget.style.borderColor = "var(--border-color)")}
              >
                <div style={{ fontSize: "2rem", marginBottom: 10 }}>{t.icon}</div>
                <div style={{ fontWeight: 700, fontSize: "0.95rem", marginBottom: 4 }}>{t.label}</div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{t.desc}</div>
              </div>
            </Link>
          ))}
        </div>

        {/* Top Debtors */}
        {(revenue?.topDebtors || []).length > 0 && (
          <div className="glass animate-fade-up" style={{ marginTop: 20 }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
              <div className="section-title">Top Outstanding Balances</div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr><th>Patient</th><th>Hospital No.</th><th>Outstanding Balance</th></tr>
                </thead>
                <tbody>
                  {(revenue?.topDebtors || []).map((d: any) => (
                    <tr key={d.id}>
                      <td>{d.firstName} {d.lastName}</td>
                      <td style={{ fontFamily: "monospace" }}>{d.hospitalNumber}</td>
                      <td style={{ color: "var(--red-400)", fontWeight: 700 }}>{fmt(d.outstandingBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
