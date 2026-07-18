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

        <div className="table-scroll-container animate-fade-up">
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading handovers...</div>
          ) : handovers.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No handovers available in the system.
            </div>
          ) : (
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Department</th>
                  <th>Shift</th>
                  <th>Submitted By</th>
                  <th>Notes</th>
                  <th style={{ textAlign: "center" }}>Status</th>
                  <th>Taken Over By</th>
                </tr>
              </thead>
              <tbody>
                {handovers.map((h: any) => {
                  const isPending = !h.takenOverById;
                  return (
                    <tr key={h.id} style={isPending ? { background: "rgba(234,179,8,0.04)", borderLeft: "3px solid var(--yellow-400)" } : {}}>
                      <td style={{ color: "var(--text-muted)", fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                        {new Date(h.createdAt).toLocaleDateString()} {new Date(h.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                      </td>
                      <td style={{ fontWeight: 500 }}>{h.department}</td>
                      <td>{h.shift}</td>
                      <td style={{ fontSize: "0.85rem" }}>
                        {h.submittedBy?.firstName} {h.submittedBy?.lastName}
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{h.submittedBy?.role}</div>
                      </td>
                      <td style={{ fontSize: "0.85rem", maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={h.notes}>
                        {h.notes}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {h.takenOverById ? (
                          <span style={{ display: "inline-flex", padding: "4px 10px", borderRadius: 12, fontSize: "0.75rem", fontWeight: 600, background: "rgba(16,185,129,0.15)", color: "var(--green-500)" }}>
                            Taken Over
                          </span>
                        ) : (
                          <span style={{ display: "inline-flex", padding: "4px 10px", borderRadius: 12, fontSize: "0.75rem", fontWeight: 600, background: "rgba(234,179,8,0.15)", color: "#ca8a04" }}>
                            Pending
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: "0.85rem" }}>
                        {h.takenOverById ? (
                          <>
                            {h.takenOverBy?.firstName} {h.takenOverBy?.lastName}
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{new Date(h.updatedAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                          </>
                        ) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
