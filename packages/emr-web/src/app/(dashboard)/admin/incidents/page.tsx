"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { MessageSquare, ShieldAlert } from "lucide-react";
import { toast } from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

const STATUSES = ["OPEN", "INVESTIGATING", "RESOLVED", "CLOSED"];

export default function AdminIncidentsPage() {
  const queryClient = useQueryClient();
  const [selectedIncident, setSelectedIncident] = useState<any>(null);
  const [responseText, setResponseText] = useState("");

  const { data: incidents = [], isLoading } = useQuery({
    queryKey: ["admin", "incidents"],
    queryFn: () => api.get(`/incidents`).then(r => r.data),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string, status: string }) => api.patch(`/incidents/${id}/status`, { status }),
    onSuccess: (data: any) => {
      toast.success("Status updated");
      queryClient.invalidateQueries({ queryKey: ["admin", "incidents"] });
      if (selectedIncident?.id === data.id) {
        setSelectedIncident(data);
      }
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to update status");
    }
  });

  const addResponse = useMutation({
    mutationFn: ({ id, response }: { id: string, response: string }) => api.post(`/incidents/${id}/responses`, { response }),
    onSuccess: (data: any) => {
      toast.success("Response added");
      setResponseText("");
      queryClient.invalidateQueries({ queryKey: ["admin", "incidents"] });
      if (selectedIncident) {
        setSelectedIncident({
          ...selectedIncident,
          responses: [...selectedIncident.responses, data]
        });
      }
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to add response");
    }
  });

  return (
    <div className="page-container">
      <TopBar title="Incident Management" subtitle="Review and respond to facility incidents" />
      
      <div className="content-area">
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
          <h2 style={{ margin: 0 }}>All Incident Reports</h2>
        </div>

        <div className="table-scroll-container animate-fade-up">
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading incidents...</div>
          ) : incidents.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No incidents reported.
            </div>
          ) : (
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Department</th>
                  <th>Title</th>
                  <th>Reported By</th>
                  <th>Severity</th>
                  <th style={{ textAlign: "center" }}>Status</th>
                  <th>Description</th>
                  <th style={{ textAlign: "center" }}>Responses</th>
                  <th style={{ textAlign: "center" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc: any) => (
                  <tr key={inc.id} style={inc.severity === 'CRITICAL' && inc.status !== 'CLOSED' && inc.status !== 'RESOLVED' ? { background: "rgba(239,68,68,0.04)", borderLeft: "3px solid var(--red-400)" } : {}}>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                      {new Date(inc.createdAt).toLocaleDateString()}
                    </td>
                    <td style={{ fontWeight: 500 }}>{inc.department}</td>
                    <td style={{ fontWeight: 600 }}>{inc.title}</td>
                    <td style={{ fontSize: "0.85rem" }}>
                      {inc.reportedBy?.firstName} {inc.reportedBy?.lastName}
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inc.reportedBy?.role}</div>
                    </td>
                    <td>
                      <span className={`badge ${inc.severity === 'CRITICAL' ? 'badge-danger' : inc.severity === 'HIGH' ? 'badge-warning' : 'badge-secondary'}`}>
                        {inc.severity}
                      </span>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <span className={`badge ${inc.status === 'RESOLVED' ? 'badge-success' : inc.status === 'CLOSED' ? 'badge-secondary' : 'badge-warning'}`}>
                        {inc.status}
                      </span>
                    </td>
                    <td style={{ fontSize: "0.85rem", maxWidth: 250, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={inc.description}>
                      {inc.description}
                    </td>
                    <td style={{ textAlign: "center", fontSize: "0.85rem", color: "var(--primary-color)", fontWeight: 600 }}>
                      <MessageSquare size={14} style={{ verticalAlign: "middle", marginRight: 4 }} />
                      {inc.responses?.length || 0}
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <button 
                        className="btn btn-secondary btn-sm" 
                        onClick={() => setSelectedIncident(inc)}
                      >
                        View & Respond
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {selectedIncident && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 600, padding: 0, overflow: "hidden", display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                <div>
                  <h2 style={{ margin: "0 0 8px 0" }}>{selectedIncident.title}</h2>
                  <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                    Reported by {selectedIncident.reportedBy?.firstName} {selectedIncident.reportedBy?.lastName} ({selectedIncident.reportedBy?.role})
                  </div>
                </div>
                <button onClick={() => setSelectedIncident(null)} style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer" }}>×</button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <strong style={{ fontSize: "0.85rem" }}>Update Status:</strong>
                <SearchableSelect
                  className="emr-input"
                  style={{ padding: "6px 12px", width: "auto" }}
                  value={selectedIncident.status}
                  onChange={e => updateStatus.mutate({ id: selectedIncident.id, status: e.target.value })}
                  disabled={updateStatus.isPending}
                >
                  {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div style={{ padding: 24, overflowY: "auto", flex: 1 }}>
              <div style={{ whiteSpace: "pre-wrap", marginBottom: 32, lineHeight: 1.6 }}>
                {selectedIncident.description}
              </div>

              <h3 style={{ fontSize: "1rem", borderBottom: "1px solid var(--border-color)", paddingBottom: 8, marginBottom: 16 }}>Responses Thread</h3>
              
              <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 24 }}>
                {selectedIncident.responses?.length === 0 ? (
                  <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", fontStyle: "italic" }}>No responses yet.</p>
                ) : (
                  selectedIncident.responses?.map((resp: any) => (
                    <div key={resp.id} style={{ 
                      background: "rgba(0,0,0,0.03)", 
                      padding: "12px 16px", 
                      borderRadius: 8,
                      borderLeft: `3px solid ${resp.respondedById === selectedIncident.reportedById ? 'var(--border-color)' : 'var(--primary-color)'}`
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: "0.85rem" }}>
                        <strong style={{ color: "var(--text-color)" }}>
                          {resp.respondedBy?.firstName} {resp.respondedBy?.lastName} ({resp.respondedBy?.role})
                        </strong>
                        <span style={{ color: "var(--text-muted)" }}>{new Date(resp.createdAt).toLocaleString()}</span>
                      </div>
                      <div style={{ whiteSpace: "pre-wrap", fontSize: "0.95rem" }}>{resp.response}</div>
                    </div>
                  ))
                )}
              </div>

              <div style={{ marginTop: "auto" }}>
                <textarea 
                  className="emr-input" 
                  rows={3} 
                  placeholder="Type an official response..." 
                  value={responseText}
                  onChange={e => setResponseText(e.target.value)}
                />
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
                  <button 
                    className="btn btn-primary" 
                    onClick={() => addResponse.mutate({ id: selectedIncident.id, response: responseText })}
                    disabled={!responseText.trim() || addResponse.isPending}
                  >
                    {addResponse.isPending ? "Sending..." : "Post Official Response"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
