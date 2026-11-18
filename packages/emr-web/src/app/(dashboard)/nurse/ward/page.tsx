"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { LatestDiagnosis, LatestPlan, type LatestDiagnosisData, type LatestPlanData } from "@/components/LatestDiagnosis";

interface Admission {
  patient: { firstName: string; lastName: string; hospitalNumber: string };
  admissionDiagnosis: string;
  latestDiagnosis?: LatestDiagnosisData | null;
  latestPlan?: LatestPlanData | null;
  admissionDate: string;
}

interface Bed {
  id: string;
  bedNo: string;
  status: "AVAILABLE" | "OCCUPIED" | "MAINTENANCE";
  admissions: Admission[];
}

interface Ward {
  id: string;
  name: string;
  description: string;
  beds: Bed[];
}

export default function WardBoardPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const { data: wards = [], refetch } = useQuery<Ward[]>({
    queryKey: ["wards-board"],
    queryFn: () => api.get("/wards").then(r => r.data),
    refetchInterval: 30000,
  });

  useWebSocket({
    [NotificationType.GENERAL]: () => refetch(),
  });

  return (
    <>
      <TopBar title="Ward & Bed Board" subtitle="Live view of hospital inpatient occupancy" />
      <div className="page-content">

        <div className="sticky-toolbar" style={{ display: "flex", gap: 16, marginBottom: 20, padding: "12px 4px" }}>
          <input
            type="text"
            className="form-control"
            placeholder="Search bed or patient name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, maxWidth: 400 }}
          />
        </div>

        {wards.length === 0 && (
          <div className="glass" style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
            No wards configured. Contact admin to set up hospital wards.
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          {wards.map(ward => {
            const availableCount = ward.beds.filter(b => b.status === "AVAILABLE").length;
            const occupiedCount = ward.beds.filter(b => b.status === "OCCUPIED").length;

            return (
              <div key={ward.id} className="glass animate-fade-up">
                <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.25rem", color: "var(--teal-400)", display: "flex", alignItems: "center", gap: 10 }}>
                      🛏️ {ward.name}
                    </h2>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 4 }}>
                      {ward.description || "Inpatient Ward"}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 16 }}>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--green-400)" }}>{availableCount}</div>
                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>Available</div>
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--amber-400)" }}>{occupiedCount}</div>
                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700 }}>Occupied</div>
                    </div>
                  </div>
                </div>

                <div style={{ padding: 24, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 16 }}>
                  {ward.beds.length === 0 ? (
                    <div style={{ color: "var(--text-muted)", fontStyle: "italic" }}>No beds defined for this ward.</div>
                  ) : (
                    ward.beds
                      .filter(bed => {
                        if (!searchQuery) return true;
                        const q = searchQuery.toLowerCase();
                        if (bed.bedNo.toLowerCase().includes(q)) return true;
                        const adm = bed.admissions?.[0];
                        if (adm) {
                          const name = `${adm.patient.firstName} ${adm.patient.lastName}`.toLowerCase();
                          if (name.includes(q)) return true;
                        }
                        return false;
                      })
                      .map(bed => {
                      const isActive = bed.status === "OCCUPIED" && bed.admissions.length > 0;
                      const activeAdmission = isActive ? bed.admissions[0] : null;

                      let bg = "rgba(255,255,255,0.02)";
                      let border = "1px dashed var(--border-color)";
                      let indicator = "var(--slate-500)";

                      if (bed.status === "AVAILABLE") {
                        border = "1px solid rgba(52,211,153,0.3)";
                        bg = "rgba(52,211,153,0.05)";
                        indicator = "var(--green-400)";
                      } else if (bed.status === "OCCUPIED") {
                        border = "1px solid rgba(251,191,36,0.3)";
                        bg = "rgba(251,191,36,0.05)";
                        indicator = "var(--amber-400)";
                      } else if (bed.status === "MAINTENANCE") {
                        bg = "rgba(239,68,68,0.05)";
                        border = "1px dashed rgba(239,68,68,0.3)";
                        indicator = "var(--red-400)";
                      }

                      return (
                        <div key={bed.id} style={{
                          background: bg,
                          border: border,
                          borderRadius: "var(--radius-md)",
                          padding: 16,
                          position: "relative",
                          overflow: "hidden",
                          transition: "all 0.2s",
                        }}>
                          {/* Status Indicator Bar */}
                          <div style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: 4, background: indicator }} />

                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                            <div style={{ fontWeight: 800, fontSize: "1.1rem" }}>Bed {bed.bedNo}</div>
                            <span className="badge" style={{ 
                              background: bed.status === "AVAILABLE" ? "rgba(52,211,153,0.1)" : bed.status === "OCCUPIED" ? "rgba(251,191,36,0.1)" : "rgba(239,68,68,0.1)",
                              color: indicator,
                              border: `1px solid ${indicator}40`
                            }}>
                              {bed.status}
                            </span>
                          </div>

                          {activeAdmission ? (
                            <div>
                              <div style={{ fontWeight: 700, fontSize: "0.95rem", marginBottom: 4 }}>
                                {activeAdmission.patient.firstName} {activeAdmission.patient.lastName}
                              </div>
                              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 8, fontFamily: "monospace" }}>
                                {activeAdmission.patient.hospitalNumber}
                              </div>
                              <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                                <LatestDiagnosis latest={activeAdmission.latestDiagnosis} fallback={activeAdmission.admissionDiagnosis} />
                              </div>
                              <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border-color)", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                                <div style={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 4 }}>Plan</div>
                                <LatestPlan latest={activeAdmission.latestPlan} />
                              </div>
                              <div style={{ fontSize: "0.75rem", color: "var(--teal-500)", marginTop: 12, fontWeight: 600 }}>
                                Admitted: {new Date(activeAdmission.admissionDate).toLocaleDateString()}
                              </div>
                            </div>
                          ) : (
                            <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", display: "flex", alignItems: "center", justifyContent: "center", height: 80, fontStyle: "italic" }}>
                              {bed.status === "MAINTENANCE" ? "Under maintenance" : "Ready for admission"}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>

      </div>
    </>
  );
}
