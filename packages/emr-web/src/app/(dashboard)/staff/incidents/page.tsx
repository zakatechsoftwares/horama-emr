"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Plus, MessageSquare, AlertTriangle } from "lucide-react";
import { toast } from "react-hot-toast";

const DEPARTMENTS = ["Ward", "Reception", "Pharmacy", "Laboratory", "OPD", "Maternity", "Radiology", "Cashier", "Accounts", "Other"];
const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export default function StaffIncidentsPage() {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<any>(null);
  const [formData, setFormData] = useState({ title: "", description: "", department: "Ward", severity: "MEDIUM" });
  const [responseText, setResponseText] = useState("");

  const { data: incidents = [], isLoading } = useQuery({
    queryKey: ["incidents"],
    queryFn: () => api.get(`/incidents`).then(r => r.data),
  });

  const createIncident = useMutation({
    mutationFn: (data: any) => api.post(`/incidents`, data),
    onSuccess: () => {
      toast.success("Incident reported successfully");
      setShowCreate(false);
      setFormData({ title: "", description: "", department: "Ward", severity: "MEDIUM" });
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

        <div style={{ display: "grid", gap: 20 }}>
          {isLoading && <p>Loading incidents...</p>}
          {!isLoading && incidents.length === 0 && (
            <div className="glass" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              You have not reported any incidents.
            </div>
          )}
          
          {incidents.map((inc: any) => (
            <div key={inc.id} className="card" style={{ padding: 24, cursor: "pointer", transition: "transform 0.2s" }} onClick={() => setSelectedIncident(inc)}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: "0 0 4px 0", display: "flex", alignItems: "center", gap: 8 }}>
                    {inc.title}
                  </h3>
                  <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                    {inc.department} • Reported on {new Date(inc.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <span className={`badge ${inc.severity === 'CRITICAL' ? 'badge-danger' : inc.severity === 'HIGH' ? 'badge-warning' : 'badge-secondary'}`}>
                    {inc.severity}
                  </span>
                  <span className={`badge ${inc.status === 'RESOLVED' ? 'badge-success' : inc.status === 'CLOSED' ? 'badge-secondary' : 'badge-warning'}`}>
                    {inc.status}
                  </span>
                </div>
              </div>
              <p style={{ margin: 0, color: "var(--text-muted)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {inc.description}
              </p>
              <div style={{ marginTop: 12, fontSize: "0.85rem", display: "flex", alignItems: "center", gap: 6, color: "var(--primary-color)" }}>
                <MessageSquare size={14} /> {inc.responses?.length || 0} Responses
              </div>
            </div>
          ))}
        </div>
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up">
            <h2 className="section-title">Report an Incident</h2>
            
            <div className="form-group">
              <label>Title</label>
              <input 
                className="emr-input" 
                value={formData.title} 
                onChange={e => setFormData({ ...formData, title: e.target.value })}
                placeholder="Brief summary of the incident"
              />
            </div>

            <div style={{ display: "flex", gap: 16 }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label>Department</label>
                <select className="emr-input" value={formData.department} onChange={e => setFormData({ ...formData, department: e.target.value })}>
                  {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              
              <div className="form-group" style={{ flex: 1 }}>
                <label>Severity</label>
                <select className="emr-input" value={formData.severity} onChange={e => setFormData({ ...formData, severity: e.target.value })}>
                  {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            
            <div className="form-group">
              <label>Description</label>
              <textarea 
                className="emr-input" 
                rows={5}
                value={formData.description} 
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                placeholder="Provide a detailed description of what happened..."
              />
            </div>
            
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 24 }}>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => createIncident.mutate(formData)} disabled={createIncident.isPending || !formData.title || !formData.description}>
                {createIncident.isPending ? "Submitting..." : "Submit Report"}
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
