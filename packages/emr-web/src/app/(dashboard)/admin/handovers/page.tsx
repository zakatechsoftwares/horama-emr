"use client";
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { CheckCircle, Clock } from "lucide-react";

export default function AdminHandoversPage() {
  const { data: handovers = [], isLoading } = useQuery({
    queryKey: ["admin", "handovers"],
    queryFn: () => api.get(`/handovers`).then(r => r.data),
  });

  return (
    <div className="page-container">
      <TopBar title="Facility Handovers" subtitle="Audit all shift handovers across all departments" />
      
      <div className="content-area">
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
          <h2 style={{ margin: 0 }}>All Handover Records</h2>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          {isLoading && <p>Loading handovers...</p>}
          {!isLoading && handovers.length === 0 && (
            <div className="glass" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No handovers available in the system.
            </div>
          )}
          
          {handovers.map((h: any) => (
            <div key={h.id} className="card" style={{ padding: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                <div>
                  <h3 style={{ margin: "0 0 8px 0" }}>{h.department} - {h.shift} Shift</h3>
                  <div style={{ fontSize: "0.9rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 8 }}>
                    <Clock size={14} /> 
                    Submitted by {h.submittedBy?.firstName} {h.submittedBy?.lastName} ({h.submittedBy?.role}) 
                    at {new Date(h.createdAt).toLocaleString()}
                  </div>
                </div>
                <div>
                  {h.takenOverById ? (
                    <span className="badge badge-success" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <CheckCircle size={14} /> Taken Over
                    </span>
                  ) : (
                    <span className="badge badge-warning">Pending Takeover</span>
                  )}
                </div>
              </div>

              <div style={{ background: "rgba(0,0,0,0.03)", padding: 16, borderRadius: 8, whiteSpace: "pre-wrap", marginBottom: 16, border: "1px solid var(--border-color)" }}>
                {h.notes}
              </div>

              {h.takenOverById && (
                <div style={{ background: "rgba(16, 185, 129, 0.05)", padding: 16, borderRadius: 8, border: "1px solid rgba(16, 185, 129, 0.2)" }}>
                  <div style={{ fontSize: "0.9rem", color: "var(--green-500)", fontWeight: 500, marginBottom: 8 }}>
                    Taken over by {h.takenOverBy?.firstName} {h.takenOverBy?.lastName} ({h.takenOverBy?.role}) at {new Date(h.updatedAt).toLocaleString()}
                  </div>
                  {h.takeOverNotes && (
                    <div style={{ fontSize: "0.95rem", whiteSpace: "pre-wrap" }}>
                      <strong>Takeover Notes:</strong><br/>
                      {h.takeOverNotes}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
