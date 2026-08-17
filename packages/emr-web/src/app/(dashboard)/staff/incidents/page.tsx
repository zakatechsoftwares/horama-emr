"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Plus, MessageSquare, AlertTriangle } from "lucide-react";
import { toast } from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export default function StaffIncidentsPage() {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<any>(null);
  const [formData, setFormData] = useState({ title: "", description: "", department: "Reception", severity: "MEDIUM" });
  const [responseText, setResponseText] = useState("");

  const { data: wards = [] } = useQuery({
    queryKey: ["wards"],
    queryFn: () => api.get(`/wards`).then(r => r.data),
  });

  const dynamicDepartments = [
    "Reception", "Pharmacy", "Laboratory", "OPD", "Maternity", "Radiology", "Cashier", "Accounts", "Other",
    ...wards.map((w: any) => `Ward: ${w.name}`)
  ];

  const { data: incidents = [], isLoading } = useQuery({
    queryKey: ["incidents"],
    queryFn: () => api.get(`/incidents`).then(r => r.data),
  });

  const createIncident = useMutation({
    mutationFn: (data: any) => api.post(`/incidents`, data),
    onSuccess: () => {
      toast.success("Incident reported successfully");
      setShowCreate(false);
      setFormData({ title: "", description: "", department: "Reception", severity: "MEDIUM" });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to report incident");
    }
  });

  const addResponse = useMutation({
    mutationFn: ({ id, response }: { id: string, response: string }) => api.post(`/incidents/${id}/responses`, { response }),
    onSuccess: (data: any) => {
      toast.success("Response added");
      setResponseText("");
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      // Update the local selected incident state so the modal updates immediately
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
      <TopBar title="Incident Reports" subtitle="Report incidents or follow up on existing reports" />
      
      <div className="content-area">
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
          <h2 style={{ margin: 0 }}>My Incident Reports</h2>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
            <AlertTriangle size={16} style={{ marginRight: 8 }} /> Report Incident
          </button>
        </div>

        <div className="table-scroll-container animate-fade-up">
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading incidents...</div>
          ) : incidents.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              You have not reported any incidents.
            </div>
          ) : (
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Department</th>
                  <th>Title</th>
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
                        View Thread
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 600, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "24px 32px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <h2 style={{ margin: "0 0 8px 0", fontSize: "1.5rem" }}>Report an Incident</h2>
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.95rem" }}>
                Provide details about the incident.
              </p>
            </div>
            
            <div style={{ padding: "32px" }}>
              <div style={{ marginBottom: 24 }}>
                <label className="form-label">Title</label>
                <input 
                  className="form-control" 
                  value={formData.title} 
                  onChange={e => setFormData({ ...formData, title: e.target.value })}
                  placeholder="Brief summary of the incident"
                />
              </div>

              <div style={{ display: "flex", gap: 16, marginBottom: 24 }}>
                <div style={{ flex: 1 }}>
                  <label className="form-label">Department</label>
                  <SearchableSelect className="form-control" value={formData.department} onChange={e => setFormData({ ...formData, department: e.target.value })}>
                    {dynamicDepartments.map(d => <option key={d} value={d}>{d}</option>)}
                  </SearchableSelect>
                </div>

                <div style={{ flex: 1 }}>
                  <label className="form-label">Severity</label>
                  <SearchableSelect className="form-control" value={formData.severity} onChange={e => setFormData({ ...formData, severity: e.target.value })}>
                    {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                  </SearchableSelect>
                </div>
              </div>
              
              <div>
                <label className="form-label">Description</label>
                <textarea 
                  className="form-control" 
                  rows={5}
                  value={formData.description} 
                  onChange={e => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Provide a detailed description of what happened..."
                />
              </div>
            </div>
            
            <div style={{ padding: "20px 32px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => createIncident.mutate(formData)} disabled={createIncident.isPending || !formData.title || !formData.description}>
                {createIncident.isPending ? "Submitting..." : "Submit Incident"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedIncident && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 600, padding: 0, overflow: "hidden", display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <h2 style={{ margin: "0 0 8px 0" }}>{selectedIncident.title}</h2>
                <button onClick={() => setSelectedIncident(null)} style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer" }}>×</button>
              </div>
              <div style={{ display: "flex", gap: 8, fontSize: "0.85rem", color: "var(--text-muted)" }}>
                <span>{selectedIncident.department}</span>
                <span>•</span>
                <span>{new Date(selectedIncident.createdAt).toLocaleString()}</span>
                <span>•</span>
                <span style={{ color: "var(--primary-color)" }}>{selectedIncident.status}</span>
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

              {selectedIncident.status !== "CLOSED" && (
                <div style={{ marginTop: "auto" }}>
                  <textarea 
                    className="emr-input" 
                    rows={3} 
                    placeholder="Type your response..." 
                    value={responseText}
                    onChange={e => setResponseText(e.target.value)}
                  />
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
                    <button 
                      className="btn btn-primary" 
                      onClick={() => addResponse.mutate({ id: selectedIncident.id, response: responseText })}
                      disabled={!responseText.trim() || addResponse.isPending}
                    >
                      {addResponse.isPending ? "Sending..." : "Post Response"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
