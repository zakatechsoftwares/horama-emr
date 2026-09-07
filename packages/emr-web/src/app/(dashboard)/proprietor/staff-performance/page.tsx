"use client";
import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { X, TrendingUp } from "lucide-react";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

type Cadre = "doctors" | "nurses" | "labStaff" | "pharmacists" | "cashiers" | "recordsClerks";

const CADRE_LABELS: Record<Cadre, string> = {
  doctors: "Doctors",
  nurses: "Nurses",
  labStaff: "Lab Staff",
  pharmacists: "Pharmacists",
  cashiers: "Cashiers",
  recordsClerks: "Records Clerks",
};

const LAB_ROLE_LABELS: Record<string, string> = {
  LAB_SCIENTIST: "Lab Scientist",
  LAB_TECHNICIAN: "Lab Technician",
};

// Every KPI that applies to a cadre, in display order — drives both the
// per-KPI staff-comparison bar charts and the per-staff trend line charts.
const CADRE_METRICS: Record<Cadre, { key: string; label: string }[]> = {
  doctors: [
    { key: "encountersSubmitted", label: "Encounters Submitted" },
    { key: "investigationsOrdered", label: "Investigations Ordered" },
    { key: "ultrasoundScansDone", label: "Ultrasounds Done" },
    { key: "surgeriesDone", label: "Surgeries Done" },
    { key: "prescriptionsTotal", label: "Prescriptions" },
  ],
  nurses: [
    { key: "vitalsRecorded", label: "Vitals Recorded" },
    { key: "drugsAdministered", label: "Drugs Administered" },
    { key: "surgeriesInvolvedIn", label: "Surgeries Involved In" },
  ],
  labStaff: [
    { key: "testsCompleted", label: "Tests Completed" },
    { key: "testsDisputed", label: "Tests Disputed" },
  ],
  pharmacists: [
    { key: "dispensesTotal", label: "Total Dispenses" },
  ],
  cashiers: [
    { key: "invoicesProcessed", label: "Invoices Processed" },
  ],
  recordsClerks: [
    { key: "patientsRegistered", label: "Patients Registered" },
    { key: "patientsCheckedIn", label: "Patients Checked In" },
    { key: "hmoClearances", label: "HMO Clearances" },
    { key: "corporateClearances", label: "Corporate Clearances" },
  ],
};

// Header cell count per cadre table (Name + KPI columns + the Trend column) — kept
// in sync with the <thead> blocks below, used for the empty-state row's colSpan.
const COLUMN_COUNT: Record<Cadre, number> = {
  doctors: 7,
  nurses: 5,
  labStaff: 5,
  pharmacists: 3,
  cashiers: 3,
  recordsClerks: 6,
};

function formatPeriod(period: string, granularity: string): string {
  const d = new Date(period);
  if (granularity === "month") return d.toLocaleDateString("en-NG", { month: "short", year: "2-digit" });
  return d.toLocaleDateString("en-NG", { month: "short", day: "numeric" });
}

interface DrugBreakdown { drug: string; count: number }
interface OrgBreakdown { org: string; count: number }

interface DoctorRow {
  userId: string; name: string;
  encountersSubmitted: number; investigationsOrdered: number; ultrasoundScansDone: number; surgeriesDone: number;
  prescriptionsTotal: number; drugBreakdown: DrugBreakdown[];
}
interface NurseRow {
  userId: string; name: string;
  vitalsRecorded: number; drugsAdministered: number; surgeriesInvolvedIn: number;
}
interface LabRow {
  userId: string; name: string; role: string;
  testsCompleted: number; testsDisputed: number;
}
interface PharmacistRow {
  userId: string; name: string;
  dispensesTotal: number; drugBreakdown: DrugBreakdown[];
}
interface CashierRow {
  userId: string; name: string;
  invoicesProcessed: number;
}
interface RecordsClerkRow {
  userId: string; name: string;
  patientsRegistered: number; patientsCheckedIn: number; hmoClearances: number; corporateClearances: number;
  clearanceBreakdown: OrgBreakdown[];
}

interface StaffPerformanceResponse {
  doctors: DoctorRow[];
  nurses: NurseRow[];
  labStaff: LabRow[];
  pharmacists: PharmacistRow[];
  cashiers: CashierRow[];
  recordsClerks: RecordsClerkRow[];
}

function TrendButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn btn-secondary btn-sm" onClick={onClick} title="View KPI trend over time" style={{ padding: "4px 8px" }}>
      <TrendingUp size={14} />
    </button>
  );
}

function ExpandChevron({ expanded }: { expanded: boolean }) {
  return (
    <span style={{ display: "inline-block", transition: "transform 0.15s", transform: expanded ? "rotate(90deg)" : "rotate(0deg)", marginRight: 6, color: "var(--text-muted)" }}>
      ▸
    </span>
  );
}

function BreakdownTable({ rows, labelHeader }: { rows: { label: string; count: number }[]; labelHeader: string }) {
  if (rows.length === 0) {
    return <div style={{ padding: "12px 0", color: "var(--text-muted)", fontSize: "0.8rem" }}>No breakdown data.</div>;
  }
  return (
    <table className="emr-table" style={{ margin: "8px 0 12px" }}>
      <thead>
        <tr>
          <th>{labelHeader}</th>
          <th style={{ textAlign: "right" }}>Count</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td>
            <td style={{ textAlign: "right", fontWeight: 600 }}>{r.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface TrendTarget { userId: string; role: string; name: string; cadre: Cadre }
interface TrendResponse { granularity: "day" | "week" | "month"; metricKeys: string[]; series: Record<string, number | string>[] }

function TrendModal({ target, dateRange, onClose }: { target: TrendTarget; dateRange: { from: string; to: string }; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["staff-performance-trend", target.userId, target.role, dateRange],
    queryFn: () =>
      api
        .get(`/reports/staff-performance/trend?userId=${target.userId}&role=${target.role}&from=${dateRange.from}&to=${dateRange.to}`)
        .then((r) => r.data as TrendResponse),
  });

  const metrics = CADRE_METRICS[target.cadre];
  const granularityLabel = data ? { day: "Daily", week: "Weekly", month: "Monthly" }[data.granularity] : "";
  const metricTotal = (key: string) => (data ? data.series.reduce((s, p) => s + (Number(p[key]) || 0), 0) : 0);

  return (
    <div className="modal-backdrop">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 820, padding: 0, overflow: "hidden" }}>
        <div className="modal-header">
          <div>
            <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <span
                style={{
                  width: 32, height: 32, borderRadius: 8, background: "rgba(26,94,140,0.15)",
                  display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#1a5e8c", flexShrink: 0,
                }}
              >
                <TrendingUp size={16} />
              </span>
              {target.name}
            </h3>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2, paddingLeft: 40 }}>
              {CADRE_LABELS[target.cadre]} · {granularityLabel ? `${granularityLabel} KPI trend for the selected period` : "Loading…"}
            </div>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: "20px 24px 24px", maxHeight: "72vh", overflowY: "auto" }}>
          {isLoading || !data ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-muted)" }}>Loading trend…</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
              {metrics.map((m) => (
                <div
                  key={m.key}
                  style={{
                    background: "rgba(255,255,255,0.025)",
                    border: "1px solid var(--border-color)",
                    borderRadius: 10,
                    padding: "14px 16px 8px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
                    <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-primary)" }}>{m.label}</div>
                    <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "#1a5e8c", fontVariantNumeric: "tabular-nums" }}>
                      {metricTotal(m.key).toLocaleString()}
                    </div>
                  </div>
                  <ResponsiveContainer width="100%" height={150}>
                    <LineChart data={data.series} margin={{ left: -20, right: 8, top: 6, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="period"
                        tickFormatter={(p) => formatPeriod(p, data.granularity)}
                        stroke="var(--text-muted)"
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis stroke="var(--text-muted)" fontSize={10} tickLine={false} axisLine={false} allowDecimals={false} width={28} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                        labelFormatter={(p) => formatPeriod(p as string, data.granularity)}
                        formatter={(v: number) => [v, m.label]}
                      />
                      <Line type="monotone" dataKey={m.key} stroke="#1a5e8c" strokeWidth={2} dot={{ r: 3, fill: "#1a5e8c", strokeWidth: 0 }} activeDot={{ r: 5 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function StaffPerformancePage() {
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [dateRange, setDateRange] = useState({ from: monthStart, to: today });
  const [activeTab, setActiveTab] = useState<Cadre>("doctors");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [trendTarget, setTrendTarget] = useState<TrendTarget | null>(null);

  const toggleExpanded = (id: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const { data, isLoading } = useQuery({
    queryKey: ["staff-performance", dateRange],
    queryFn: () =>
      api.get(`/reports/staff-performance?from=${dateRange.from}&to=${dateRange.to}`).then((r) => r.data as StaffPerformanceResponse),
  });

  const doctors = data?.doctors || [];
  const nurses = data?.nurses || [];
  const labStaff = data?.labStaff || [];
  const pharmacists = data?.pharmacists || [];
  const cashiers = data?.cashiers || [];
  const recordsClerks = data?.recordsClerks || [];

  const cadreCounts: Record<Cadre, number> = {
    doctors: doctors.length,
    nurses: nurses.length,
    labStaff: labStaff.length,
    pharmacists: pharmacists.length,
    cashiers: cashiers.length,
    recordsClerks: recordsClerks.length,
  };

  const activeRows: any[] = data ? (data as any)[activeTab] || [] : [];

  const activeMetrics = CADRE_METRICS[activeTab];
  const metricLabels: Record<string, string> = Object.fromEntries(
    Object.values(CADRE_METRICS).flat().map((m) => [m.key, m.label])
  );

  const stats = useMemo(() => {
    const metric = activeMetrics[0].key;
    const totalMetric = activeRows.reduce((s, r) => s + (r[metric] || 0), 0);
    const topPerformer = [...activeRows].sort((a, b) => (b[metric] || 0) - (a[metric] || 0))[0];
    return { totalStaff: activeRows.length, totalMetric, topPerformer, metric };
  }, [activeRows, activeMetrics]);

  return (
    <>
      <TopBar title="Staff Performance" subtitle="Cadre-specific KPIs per staff member" />
      <div className="page-content">

        {/* Date range filter */}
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

        {/* Cadre tabs */}
        <div style={{ display: "flex", gap: 12, marginBottom: 16, borderBottom: "1px solid var(--border-color)", paddingBottom: 12, flexWrap: "wrap" }}>
          {(Object.keys(CADRE_LABELS) as Cadre[]).map((c) => (
            <button
              key={c}
              className={`btn ${activeTab === c ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveTab(c)}
            >
              {CADRE_LABELS[c]} ({cadreCounts[c]})
            </button>
          ))}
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
                { label: `Staff in ${CADRE_LABELS[activeTab]}`, value: stats.totalStaff, icon: "👥", color: "var(--teal-400)" },
                { label: metricLabels[stats.metric] || "Total", value: stats.totalMetric, icon: "📋", color: "var(--teal-400)" },
                {
                  label: "Top Performer",
                  value: stats.topPerformer ? `${stats.topPerformer.name} (${stats.topPerformer[stats.metric] || 0})` : "—",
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

            {/* Per-KPI staff comparison — one bar chart per KPI, every staff member in the cadre */}
            <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24 }}>
              <h3 style={{ margin: "0 0 20px", fontSize: "1rem", fontWeight: 700 }}>📊 {CADRE_LABELS[activeTab]} Compared by KPI</h3>
              {activeRows.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 20 }}>
                  {activeMetrics.map((m) => {
                    const metricChartData = [...activeRows]
                      .sort((a, b) => (b[m.key] || 0) - (a[m.key] || 0))
                      .map((r) => ({ name: r.name, value: r[m.key] || 0 }));
                    return (
                      <div key={m.key}>
                        <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: 8 }}>{m.label}</div>
                        <ResponsiveContainer width="100%" height={Math.max(160, metricChartData.length * 32)}>
                          <BarChart data={metricChartData} layout="vertical" margin={{ left: 40 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                            <XAxis type="number" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                            <YAxis dataKey="name" type="category" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} width={130} />
                            <Tooltip
                              contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                              formatter={(v: number) => [v, m.label]}
                            />
                            <Bar dataKey="value" fill="#1a5e8c" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ height: 160, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
                  No activity recorded for this period
                </div>
              )}
            </div>

            {/* Cadre table */}
            <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-title">{CADRE_LABELS[activeTab]} Activity</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    {activeTab === "doctors" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Encounters</th>
                        <th style={{ textAlign: "right" }}>Investigations Ordered</th>
                        <th style={{ textAlign: "right" }}>Ultrasounds Done</th>
                        <th style={{ textAlign: "right" }}>Surgeries Done</th>
                        <th style={{ textAlign: "right" }}>Prescriptions</th>
                        <th style={{ textAlign: "right" }}>Trend</th>
                      </tr>
                    )}
                    {activeTab === "nurses" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Vitals Recorded</th>
                        <th style={{ textAlign: "right" }}>Drugs Administered</th>
                        <th style={{ textAlign: "right" }}>Surgeries Involved In</th>
                        <th style={{ textAlign: "right" }}>Trend</th>
                      </tr>
                    )}
                    {activeTab === "labStaff" && (
                      <tr>
                        <th>Name</th>
                        <th>Role</th>
                        <th style={{ textAlign: "right" }}>Tests Completed</th>
                        <th style={{ textAlign: "right" }}>Tests Disputed</th>
                        <th style={{ textAlign: "right" }}>Trend</th>
                      </tr>
                    )}
                    {activeTab === "pharmacists" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Total Dispenses</th>
                        <th style={{ textAlign: "right" }}>Trend</th>
                      </tr>
                    )}
                    {activeTab === "cashiers" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Invoices Processed</th>
                        <th style={{ textAlign: "right" }}>Trend</th>
                      </tr>
                    )}
                    {activeTab === "recordsClerks" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Patients Registered</th>
                        <th style={{ textAlign: "right" }}>Patients Checked In</th>
                        <th style={{ textAlign: "right" }}>HMO Clearances</th>
                        <th style={{ textAlign: "right" }}>Corporate Clearances</th>
                        <th style={{ textAlign: "right" }}>Trend</th>
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {activeRows.length === 0 && (
                      <tr><td colSpan={COLUMN_COUNT[activeTab]} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No activity found for this period.</td></tr>
                    )}

                    {activeTab === "doctors" && (doctors as DoctorRow[]).map((d) => (
                      <Fragment key={d.userId}>
                        <tr>
                          <td style={{ fontWeight: 600 }}>{d.name}</td>
                          <td style={{ textAlign: "right" }}>{d.encountersSubmitted}</td>
                          <td style={{ textAlign: "right" }}>{d.investigationsOrdered}</td>
                          <td style={{ textAlign: "right" }}>{d.ultrasoundScansDone}</td>
                          <td style={{ textAlign: "right" }}>{d.surgeriesDone}</td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => toggleExpanded(d.userId)}
                              style={{ fontWeight: 700 }}
                            >
                              <ExpandChevron expanded={expandedRows.has(d.userId)} />
                              {d.prescriptionsTotal}
                            </button>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <TrendButton onClick={() => setTrendTarget({ userId: d.userId, role: "DOCTOR", name: d.name, cadre: "doctors" })} />
                          </td>
                        </tr>
                        {expandedRows.has(d.userId) && (
                          <tr>
                            <td colSpan={7} style={{ background: "rgba(255,255,255,0.02)" }}>
                              <BreakdownTable labelHeader="Drug" rows={d.drugBreakdown.map((b) => ({ label: b.drug, count: b.count }))} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}

                    {activeTab === "nurses" && (nurses as NurseRow[]).map((n) => (
                      <tr key={n.userId}>
                        <td style={{ fontWeight: 600 }}>{n.name}</td>
                        <td style={{ textAlign: "right" }}>{n.vitalsRecorded}</td>
                        <td style={{ textAlign: "right" }}>{n.drugsAdministered}</td>
                        <td style={{ textAlign: "right" }}>{n.surgeriesInvolvedIn}</td>
                        <td style={{ textAlign: "right" }}>
                          <TrendButton onClick={() => setTrendTarget({ userId: n.userId, role: "NURSE", name: n.name, cadre: "nurses" })} />
                        </td>
                      </tr>
                    ))}

                    {activeTab === "labStaff" && (labStaff as LabRow[]).map((l) => (
                      <tr key={l.userId}>
                        <td style={{ fontWeight: 600 }}>{l.name}</td>
                        <td><span className="badge badge-teal">{LAB_ROLE_LABELS[l.role] || l.role}</span></td>
                        <td style={{ textAlign: "right" }}>{l.testsCompleted}</td>
                        <td style={{ textAlign: "right", color: l.testsDisputed > 0 ? "var(--red-400)" : undefined }}>{l.testsDisputed}</td>
                        <td style={{ textAlign: "right" }}>
                          <TrendButton onClick={() => setTrendTarget({ userId: l.userId, role: l.role, name: l.name, cadre: "labStaff" })} />
                        </td>
                      </tr>
                    ))}

                    {activeTab === "pharmacists" && (pharmacists as PharmacistRow[]).map((p) => (
                      <Fragment key={p.userId}>
                        <tr>
                          <td style={{ fontWeight: 600 }}>{p.name}</td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => toggleExpanded(p.userId)}
                              style={{ fontWeight: 700 }}
                            >
                              <ExpandChevron expanded={expandedRows.has(p.userId)} />
                              {p.dispensesTotal}
                            </button>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <TrendButton onClick={() => setTrendTarget({ userId: p.userId, role: "PHARMACIST", name: p.name, cadre: "pharmacists" })} />
                          </td>
                        </tr>
                        {expandedRows.has(p.userId) && (
                          <tr>
                            <td colSpan={3} style={{ background: "rgba(255,255,255,0.02)" }}>
                              <BreakdownTable labelHeader="Drug" rows={p.drugBreakdown.map((b) => ({ label: b.drug, count: b.count }))} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}

                    {activeTab === "cashiers" && (cashiers as CashierRow[]).map((c) => (
                      <tr key={c.userId}>
                        <td style={{ fontWeight: 600 }}>{c.name}</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{c.invoicesProcessed}</td>
                        <td style={{ textAlign: "right" }}>
                          <TrendButton onClick={() => setTrendTarget({ userId: c.userId, role: "CASHIER", name: c.name, cadre: "cashiers" })} />
                        </td>
                      </tr>
                    ))}

                    {activeTab === "recordsClerks" && (recordsClerks as RecordsClerkRow[]).map((r) => (
                      <Fragment key={r.userId}>
                        <tr>
                          <td style={{ fontWeight: 600 }}>{r.name}</td>
                          <td style={{ textAlign: "right" }}>{r.patientsRegistered}</td>
                          <td style={{ textAlign: "right" }}>{r.patientsCheckedIn}</td>
                          <td style={{ textAlign: "right" }}>{r.hmoClearances}</td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => toggleExpanded(r.userId)}
                              style={{ fontWeight: 700 }}
                            >
                              <ExpandChevron expanded={expandedRows.has(r.userId)} />
                              {r.corporateClearances}
                            </button>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <TrendButton onClick={() => setTrendTarget({ userId: r.userId, role: "RECEPTIONIST", name: r.name, cadre: "recordsClerks" })} />
                          </td>
                        </tr>
                        {expandedRows.has(r.userId) && (
                          <tr>
                            <td colSpan={6} style={{ background: "rgba(255,255,255,0.02)" }}>
                              <BreakdownTable labelHeader="HMO / Corporate Org" rows={r.clearanceBreakdown.map((b) => ({ label: b.org, count: b.count }))} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {trendTarget && (
        <TrendModal target={trendTarget} dateRange={dateRange} onClose={() => setTrendTarget(null)} />
      )}
    </>
  );
}
