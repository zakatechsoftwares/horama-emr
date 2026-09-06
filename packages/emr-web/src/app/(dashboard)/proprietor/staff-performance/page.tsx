"use client";
import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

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

export default function StaffPerformancePage() {
  const today = new Date().toISOString().split("T")[0];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString().split("T")[0];

  const [dateRange, setDateRange] = useState({ from: monthStart, to: today });
  const [activeTab, setActiveTab] = useState<Cadre>("doctors");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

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

  const primaryMetric: Record<Cadre, string> = {
    doctors: "encountersSubmitted",
    nurses: "vitalsRecorded",
    labStaff: "testsCompleted",
    pharmacists: "dispensesTotal",
    cashiers: "invoicesProcessed",
    recordsClerks: "patientsRegistered",
  };

  const stats = useMemo(() => {
    const metric = primaryMetric[activeTab];
    const totalMetric = activeRows.reduce((s, r) => s + (r[metric] || 0), 0);
    const topPerformer = [...activeRows].sort((a, b) => (b[metric] || 0) - (a[metric] || 0))[0];
    return { totalStaff: activeRows.length, totalMetric, topPerformer, metric };
  }, [activeRows, activeTab]);

  const metricLabels: Record<string, string> = {
    encountersSubmitted: "Encounters Submitted",
    vitalsRecorded: "Vitals Recorded",
    testsCompleted: "Tests Completed",
    dispensesTotal: "Dispenses",
    invoicesProcessed: "Invoices Processed",
    patientsRegistered: "Patients Registered",
  };

  const chartData = [...activeRows]
    .sort((a, b) => (b[stats.metric] || 0) - (a[stats.metric] || 0))
    .slice(0, 10)
    .map((r) => ({ name: r.name, value: r[stats.metric] || 0 }));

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

            {/* Top 10 Chart */}
            <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 24 }}>
              <h3 style={{ margin: "0 0 20px", fontSize: "1rem", fontWeight: 700 }}>📊 Top 10 {CADRE_LABELS[activeTab]} by {metricLabels[stats.metric]}</h3>
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={Math.max(240, chartData.length * 36)}>
                  <BarChart data={chartData} layout="vertical" margin={{ left: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                    <XAxis type="number" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis dataKey="name" type="category" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} width={140} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--navy-800)", border: "1px solid var(--border-color)", borderRadius: 8, color: "white" }}
                      formatter={(v: number) => [v, metricLabels[stats.metric]]}
                    />
                    <Bar dataKey="value" fill="#1a5e8c" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div style={{ height: 240, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>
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
                      </tr>
                    )}
                    {activeTab === "nurses" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Vitals Recorded</th>
                        <th style={{ textAlign: "right" }}>Drugs Administered</th>
                        <th style={{ textAlign: "right" }}>Surgeries Involved In</th>
                      </tr>
                    )}
                    {activeTab === "labStaff" && (
                      <tr>
                        <th>Name</th>
                        <th>Role</th>
                        <th style={{ textAlign: "right" }}>Tests Completed</th>
                        <th style={{ textAlign: "right" }}>Tests Disputed</th>
                      </tr>
                    )}
                    {activeTab === "pharmacists" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Total Dispenses</th>
                      </tr>
                    )}
                    {activeTab === "cashiers" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Invoices Processed</th>
                      </tr>
                    )}
                    {activeTab === "recordsClerks" && (
                      <tr>
                        <th>Name</th>
                        <th style={{ textAlign: "right" }}>Patients Registered</th>
                        <th style={{ textAlign: "right" }}>Patients Checked In</th>
                        <th style={{ textAlign: "right" }}>HMO Clearances</th>
                        <th style={{ textAlign: "right" }}>Corporate Clearances</th>
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {activeRows.length === 0 && (
                      <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No activity found for this period.</td></tr>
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
                        </tr>
                        {expandedRows.has(d.userId) && (
                          <tr>
                            <td colSpan={6} style={{ background: "rgba(255,255,255,0.02)" }}>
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
                      </tr>
                    ))}

                    {activeTab === "labStaff" && (labStaff as LabRow[]).map((l) => (
                      <tr key={l.userId}>
                        <td style={{ fontWeight: 600 }}>{l.name}</td>
                        <td><span className="badge badge-teal">{LAB_ROLE_LABELS[l.role] || l.role}</span></td>
                        <td style={{ textAlign: "right" }}>{l.testsCompleted}</td>
                        <td style={{ textAlign: "right", color: l.testsDisputed > 0 ? "var(--red-400)" : undefined }}>{l.testsDisputed}</td>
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
                        </tr>
                        {expandedRows.has(p.userId) && (
                          <tr>
                            <td colSpan={2} style={{ background: "rgba(255,255,255,0.02)" }}>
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
                        </tr>
                        {expandedRows.has(r.userId) && (
                          <tr>
                            <td colSpan={5} style={{ background: "rgba(255,255,255,0.02)" }}>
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
    </>
  );
}
