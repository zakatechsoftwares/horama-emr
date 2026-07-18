"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Plus, CheckCircle, Clock } from "lucide-react";
import { toast } from "react-hot-toast";

const SHIFTS = ["Morning", "Afternoon", "Night"];
const DEPARTMENTS = ["Ward", "Reception", "Pharmacy", "Laboratory", "OPD", "Maternity", "Radiology", "Cashier", "Accounts"];

export default function StaffHandoversPage() {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [showTakeover, setShowTakeover] = useState<string | null>(null);
  const [formData, setFormData] = useState({ shift: "Morning", department: "Ward", notes: "" });
  const [takeOverNotes, setTakeOverNotes] = useState("");

  const { data: handovers = [], isLoading } = useQuery({
    queryKey: ["handovers"],
    queryFn: () => api.get(`/handovers`).then(r => r.data),
  });

  const createHandover = useMutation({
    mutationFn: (data: any) => api.post(`/handovers`, data),
    onSuccess: () => {
      toast.success("Handover note created successfully");
      setShowCreate(false);
      setFormData({ shift: "Morning", department: "Ward", notes: "" });
      queryClient.invalidateQueries({ queryKey: ["handovers"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to create handover note");
    }
  });

  const takeoverHandover = useMutation({
    mutationFn: ({ id, takeOverNotes }: { id: string, takeOverNotes: string }) => api.post(`/handovers/${id}/takeover`, { takeOverNotes }),
    onSuccess: () => {
      toast.success("Successfully taken over shift");
      setShowTakeover(null);
      setTakeOverNotes("");
      queryClient.invalidateQueries({ queryKey: ["handovers"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to take over shift");
    }
  });

  return (
    <div className="page-container">
      <TopBar title="Shift Handovers" subtitle="Submit or take over departmental handovers" />
      
      <div className="content-area">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <div>
            <h2 style={{ margin: "0 0 4px 0", fontSize: "1.5rem" }}>Recent Handovers</h2>
            <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.95rem" }}>Review open handovers or submit your own shift notes.</p>
          </div>
          <button 
            className="btn btn-primary" 
            style={{ padding: "10px 20px", display: "flex", alignItems: "center", gap: 8, boxShadow: "0 4px 12px rgba(var(--primary-rgb), 0.3)" }} 
            onClick={() => setShowCreate(true)}
          >
            <Plus size={18} /> Create Handover
          </button>
        </div>

        <div style={{ display: "grid", gap: 24, gridTemplateColumns: "repeat(auto-fill, minmax(400px, 1fr))" }}>
          {isLoading && (
            <div style={{ gridColumn: "1 / -1", padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              <div className="loading-spinner" style={{ margin: "0 auto 16px auto" }}></div>
              Loading handovers...
            </div>
          )}
          {!isLoading && handovers.length === 0 && (
            <div className="glass" style={{ gridColumn: "1 / -1", padding: 60, textAlign: "center", color: "var(--text-muted)", borderRadius: 16 }}>
              <CheckCircle size={48} style={{ margin: "0 auto 16px auto", opacity: 0.2 }} />
              <h3 style={{ margin: "0 0 8px 0" }}>No Open Handovers</h3>
              <p style={{ margin: 0 }}>All shifts are currently covered or no handovers have been submitted recently.</p>
            </div>
          )}
          
          {handovers.map((h: any) => (
            <div key={h.id} className="card hover-lift" style={{ 
              padding: 0, 
              display: "flex", 
              flexDirection: "column",
              borderLeft: h.takenOverById ? "4px solid var(--green-500)" : "4px solid var(--yellow-500)",
              overflow: "hidden"
            }}>
              <div style={{ padding: 24, flex: 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <h3 style={{ margin: 0, fontSize: "1.2rem" }}>{h.department}</h3>
                      <span style={{ fontSize: "0.85rem", padding: "2px 8px", background: "rgba(0,0,0,0.05)", borderRadius: 12, color: "var(--text-muted)" }}>
                        {h.shift} Shift
                      </span>
                    </div>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 6 }}>
                      <Clock size={14} opacity={0.7} /> 
                      {new Date(h.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} on {new Date(h.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div>
                    {h.takenOverById ? (
                      <span className="badge badge-success" style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 10px" }}>
                        <CheckCircle size={14} /> Taken Over
                      </span>
                    ) : (
                      <span className="badge badge-warning" style={{ padding: "6px 10px" }}>Pending Takeover</span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
                  <div style={{ width: 32, height: 32, borderRadius: "50%", background: "var(--primary-color)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "bold", fontSize: "0.9rem" }}>
                    {h.submittedBy?.firstName?.[0]}{h.submittedBy?.lastName?.[0]}
                  </div>
                  <div>
                    <div style={{ fontSize: "0.9rem", fontWeight: 500 }}>{h.submittedBy?.firstName} {h.submittedBy?.lastName}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{h.submittedBy?.role}</div>
                  </div>
                </div>

                <div style={{ 
                  background: "rgba(0,0,0,0.02)", 
                  padding: 16, 
                  borderRadius: 12, 
                  whiteSpace: "pre-wrap", 
                  fontSize: "0.95rem",
                  lineHeight: 1.5,
                  border: "1px solid rgba(0,0,0,0.05)" 
                }}>
                  {h.notes}
                </div>
              </div>

              <div style={{ background: h.takenOverById ? "rgba(16, 185, 129, 0.05)" : "rgba(0,0,0,0.02)", padding: "16px 24px", borderTop: "1px solid var(--border-color)" }}>
                {h.takenOverById ? (
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: h.takeOverNotes ? 12 : 0 }}>
                      <div style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--green-500)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "bold", fontSize: "0.8rem" }}>
                        {h.takenOverBy?.firstName?.[0]}{h.takenOverBy?.lastName?.[0]}
                      </div>
                      <div>
                        <div style={{ fontSize: "0.85rem", color: "var(--green-600)", fontWeight: 600 }}>Taken over by {h.takenOverBy?.firstName} {h.takenOverBy?.lastName}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{new Date(h.updatedAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} on {new Date(h.updatedAt).toLocaleDateString()}</div>
                      </div>
                    </div>
                    {h.takeOverNotes && (
                      <div style={{ fontSize: "0.9rem", whiteSpace: "pre-wrap", color: "var(--text-color)", background: "white", padding: 12, borderRadius: 8, border: "1px solid rgba(16, 185, 129, 0.2)" }}>
                        <strong>Remarks:</strong> {h.takeOverNotes}
                      </div>
                    )}
                  </div>
                ) : (
                  <button 
                    className="btn btn-secondary" 
                    style={{ width: "100%", padding: "10px", fontWeight: 500 }}
                    onClick={() => setShowTakeover(h.id)}
                  >
                    Take Over Shift
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 600, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "24px 32px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <h2 style={{ margin: "0 0 8px 0", fontSize: "1.5rem" }}>Submit Handover Note</h2>
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.95rem" }}>Provide a detailed summary of your shift for the incoming staff.</p>
            </div>
            
            <div style={{ padding: "32px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 24 }}>
                <div className="form-group">
                  <label style={{ fontWeight: 500, marginBottom: 8, display: "block" }}>Department</label>
                  <select 
                    className="emr-input" 
                    style={{ background: "var(--bg-color)", height: 48 }}
                    value={formData.department} 
                    onChange={e => setFormData({ ...formData, department: e.target.value })}
                  >
                    {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                
                <div className="form-group">
                  <label style={{ fontWeight: 500, marginBottom: 8, display: "block" }}>Shift</label>
                  <select 
                    className="emr-input" 
                    style={{ background: "var(--bg-color)", height: 48 }}
                    value={formData.shift} 
                    onChange={e => setFormData({ ...formData, shift: e.target.value })}
                  >
                    {SHIFTS.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>
              
              <div className="form-group">
                <label style={{ fontWeight: 500, marginBottom: 8, display: "block" }}>Handover Notes</label>
                <textarea 
                  className="emr-input" 
                  rows={8}
                  style={{ background: "var(--bg-color)", resize: "vertical", padding: 16, lineHeight: 1.6 }}
                  value={formData.notes} 
                  onChange={e => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="E.g.,&#10;1. Patient in Bed 4 needs vitals checked at 8PM.&#10;2. Pending lab results for Mr. John Doe.&#10;3. Restocked Paracetamol in the ward."
                />
              </div>
            </div>
            
            <div style={{ padding: "20px 32px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" style={{ padding: "10px 24px" }} onClick={() => setShowCreate(false)}>Cancel</button>
              <button 
                className="btn btn-primary" 
                style={{ padding: "10px 24px" }} 
                onClick={() => createHandover.mutate(formData)} 
                disabled={createHandover.isPending || !formData.notes}
              >
                {createHandover.isPending ? "Submitting..." : "Submit Handover"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTakeover && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 500, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "24px 32px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <h2 style={{ margin: "0 0 8px 0", fontSize: "1.5rem" }}>Take Over Shift</h2>
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.95rem" }}>
                You are accepting responsibility for this handover.
              </p>
            </div>
            
            <div style={{ padding: "32px" }}>
              <div className="form-group">
                <label style={{ fontWeight: 500, marginBottom: 8, display: "block" }}>Takeover Remarks (Optional)</label>
                <textarea 
                  className="emr-input" 
                  rows={4}
                  style={{ background: "var(--bg-color)", padding: 16 }}
                  value={takeOverNotes} 
                  onChange={e => setTakeOverNotes(e.target.value)}
                  placeholder="Any observations upon taking over, missing items, or acknowledgments..."
                />
              </div>
            </div>
            
            <div style={{ padding: "20px 32px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" style={{ padding: "10px 24px" }} onClick={() => setShowTakeover(null)}>Cancel</button>
              <button 
                className="btn btn-primary" 
                style={{ padding: "10px 24px", background: "var(--green-600)" }} 
                onClick={() => takeoverHandover.mutate({ id: showTakeover, takeOverNotes })} 
                disabled={takeoverHandover.isPending}
              >
                {takeoverHandover.isPending ? "Processing..." : "Confirm Takeover"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
