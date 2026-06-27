"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

interface Investigation {
  id: string;
  result: string;
  resultData: any;
  resultedAt: string;
  notes: string | null;
  service: { name: string };
  encounter: {
    patient: { id: string; firstName: string; lastName: string; hospitalNumber: string;
    };
    doctor: { firstName: string; lastName: string } | null;
  };
}

export default function DoctorResultsPage() {
  const [searchQuery, setSearchQuery] = useState("");

  const { data: investigations = [], isLoading } = useQuery<Investigation[]>({
    queryKey: ["doctor-results"],
    queryFn: () => api.get(`/investigations?status=COMPLETED`).then((r) => r.data),
    refetchInterval: 30_000,
  });

  const filteredInvestigations = investigations.filter((inv) => {
    if (!searchQuery) return true;
    const name = `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`.toLowerCase();
    return name.includes(searchQuery.toLowerCase());
  });

  return (
    <>
      <TopBar title="Lab Results" subtitle="All completed investigation results" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Completed Results</div>
              <div className="section-subtitle">Latest laboratory findings</div>
            </div>
            <div style={{ flex: 1, maxWidth: 300 }}>
              <input
                type="text"
                className="form-control"
                placeholder="Search by patient name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Test Name</th>
                  <th>Result</th>
                  <th>Result Date</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: "48px 0" }}>Loading results...</td></tr>
                )}
                {!isLoading && filteredInvestigations.length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No completed results found.</td></tr>
                )}
                {filteredInvestigations.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", fontWeight: 600 }}>
                        {inv.encounter.patient.hospitalNumber}
                      </div>
                    </td>
                    <td style={{ fontWeight: 600 }}>{inv.service.name}</td>
                    <td>
                      <div style={{ padding: "8px", background: "rgba(255,255,255,0.03)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", marginBottom: inv.resultData ? 8 : 0, fontWeight: 600 }}>
                        {inv.result}
                      </div>
                      {inv.resultData && (
                        <div style={{ fontSize: "0.85rem", padding: "12px", background: "rgba(0,0,0,0.15)", borderRadius: "var(--radius-sm)", border: "1px solid rgba(255,255,255,0.05)" }}>
                          {typeof inv.resultData === "string" ? (
                            <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit" }}>{inv.resultData}</pre>
                          ) : inv.resultData.parameters ? (
                            <table style={{ width: "100%", borderCollapse: "collapse" }}>
                              <thead>
                                <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                  <th style={{ textAlign: "left", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Parameter</th>
                                  <th style={{ textAlign: "right", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Value</th>
                                  <th style={{ textAlign: "center", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", width: 80 }}>Unit</th>
                                  <th style={{ textAlign: "right", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", width: 100 }}>Ref. Range</th>
                                </tr>
                              </thead>
                              <tbody>
                                {inv.resultData.parameters.map((p: any, idx: number) => (
                                  <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                    <td style={{ padding: "6px 0", fontWeight: 600 }}>{p.name}</td>
                                    <td style={{ padding: "6px 0", fontWeight: 700, color: "var(--teal-400)", textAlign: "right" }}>{p.value}</td>
                                    <td style={{ padding: "6px 0", color: "var(--text-muted)", textAlign: "center" }}>{p.unit || "—"}</td>
                                    <td style={{ padding: "6px 0", color: "var(--text-muted)", textAlign: "right", fontSize: "0.8rem" }}>{p.refRange || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : inv.resultData.template ? (
                            <table style={{ width: "100%", borderCollapse: "collapse" }}>
                              <tbody>
                                {Object.entries(inv.resultData.data || {}).map(([key, val]) => (
                                  <tr key={key} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                    <td style={{ padding: "4px 0", color: "var(--text-muted)" }}>
                                      {key.toUpperCase().replace(/_/g, " ")}
                                    </td>
                                    <td style={{ padding: "4px 0", fontWeight: 600, textAlign: "right" }}>
                                      {val as string}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit" }}>{JSON.stringify(inv.resultData, null, 2)}</pre>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(inv.resultedAt).toLocaleString()}
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>{inv.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
