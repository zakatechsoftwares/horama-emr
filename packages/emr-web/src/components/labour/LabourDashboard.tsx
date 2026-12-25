"use client";

import { PostnatalList } from "./PostnatalCare";
import React, { useEffect, useState } from "react";
import { getActiveLabourRecords } from "@/lib/api/labour";
import { Plus, ArrowRight, AlertCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import AdmitLabourPatientModal from "./AdmitLabourPatientModal";
import { matchesSearch } from "@/lib/search";

export default function LabourDashboard() {
  const { user } = useAuthStore();
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmitModalOpen, setIsAdmitModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [postnatal,setPostnatal]=useState(false);
  const pathname = usePathname();

  const fetchRecords = async () => {
    try {
      const data = await getActiveLabourRecords();
      setRecords(data);
    } catch (err) {
      console.error("Failed to fetch labour records:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!postnatal) fetchRecords();
  }, [postnatal]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <nav aria-label="Maternity care" style={{display:"flex",gap:8}}>
        <button className={postnatal?"btn btn-secondary":"btn btn-primary"} aria-pressed={!postnatal} onClick={()=>setPostnatal(false)}>Active labour</button>
        <button className={postnatal?"btn btn-primary":"btn btn-secondary"} aria-pressed={postnatal} onClick={()=>setPostnatal(true)}>Postnatal care</button>
      </nav>
      {postnatal ? <PostnatalList/> : <>
      {(user?.role === "DOCTOR" || user?.role === "NURSE") && (
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center" }}>
          <button
            onClick={() => setIsAdmitModalOpen(true)}
            className="btn btn-primary"
            style={{ display: "flex", alignItems: "center", gap: "8px" }}
          >
            <Plus size={18} />
            Admit Patient
          </button>
        </div>
      )}

      {loading ? (
        <div className="glass" style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ height: "48px", background: "rgba(255,255,255,0.05)", borderRadius: "8px", animation: "pulse 2s infinite" }}></div>
          <div style={{ height: "48px", background: "rgba(255,255,255,0.05)", borderRadius: "8px", animation: "pulse 2s infinite" }}></div>
          <div style={{ height: "48px", background: "rgba(255,255,255,0.05)", borderRadius: "8px", animation: "pulse 2s infinite" }}></div>
        </div>
      ) : (
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ marginBottom: 16 }}>
            <input
              type="text"
              className="form-control"
              placeholder="Search patient by name or hospital number..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ maxWidth: 400 }}
            />
          </div>
          {(() => {
            const filtered = records.filter(r => matchesSearch(searchQuery, r.name, r.patient?.hospitalNumber));
            if (filtered.length === 0) {
              return (
                <div style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>
                  {records.length === 0 ? "No active patients in the Labour Ward." : "No patients match your search."}
                </div>
              );
            }
            return (
              <div style={{ overflowX: "auto" }}>
                <div className="overflow-x-auto"><table className="emr-table">
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Parity</th>
                      <th>Active Labour Time</th>
                      <th>Latest Dilatation</th>
                      <th>Alerts</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => {
                      const activeAlerts = r.alertLogs?.filter((a: any) => !a.acknowledgedAt) || [];
                      const latestObs = r.observations?.[0];
                      return (
                        <tr key={r.id}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{r.name}</div>
                            <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>{r.patient?.hospitalNumber}</div>
                          </td>
                          <td>{r.parity}</td>
                          <td>{new Date(r.activeLabourDiagnosisTime).toLocaleString()}</td>
                          <td>
                            {latestObs ? `${latestObs.cervicalDilatationCm ?? '--'} cm` : "No obs yet"}
                          </td>
                          <td>
                            {activeAlerts.length > 0 ? (
                              <div style={{ display: "flex", alignItems: "center", gap: "4px", color: "var(--red-400)", fontWeight: 600, background: "rgba(255, 71, 87, 0.1)", padding: "4px 8px", borderRadius: "12px", width: "fit-content", fontSize: "0.85rem" }}>
                                <AlertCircle size={14} />
                                <span>{activeAlerts.length} Action Needed</span>
                              </div>
                            ) : (
                              <span style={{ color: "var(--text-muted)" }}>None</span>
                            )}
                          </td>
                          <td>
                            <Link
                              href={`${pathname}/${r.id}`}
                              className="btn btn-secondary btn-sm"
                              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                            >
                              Open Guide <ArrowRight size={14} />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
              </div>
            );
          })()}
        </div>
      )}

      {isAdmitModalOpen && (
        <AdmitLabourPatientModal 
          onClose={() => setIsAdmitModalOpen(false)} 
          onSuccess={() => {
            setIsAdmitModalOpen(false);
            fetchRecords();
          }}
        />
      )}
      </>}
    </div>
  );
}
