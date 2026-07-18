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
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
          <h2 style={{ margin: 0 }}>Recent Handovers</h2>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} style={{ marginRight: 8 }} /> Create Handover
          </button>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          {isLoading && <p>Loading handovers...</p>}
          {!isLoading && handovers.length === 0 && (
            <div className="glass" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No handovers available.
            </div>
          )}
          
          {handovers.map((h: any) => (
            <div key={h.id} className="card" style={{ padding: 24, position: "relative" }}>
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

              {h.takenOverById ? (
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
              ) : (
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button className="btn btn-secondary" onClick={() => setShowTakeover(h.id)}>
                    Take Over Shift
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up">
            <h2 className="section-title">Submit Handover Note</h2>
            
            <div className="form-group">
              <label>Department</label>
              <select className="emr-input" value={formData.department} onChange={e => setFormData({ ...formData, department: e.target.value })}>
                {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            
            <div className="form-group">
              <label>Shift</label>
              <select className="emr-input" value={formData.shift} onChange={e => setFormData({ ...formData, shift: e.target.value })}>
                {SHIFTS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            
            <div className="form-group">
              <label>Handover Notes</label>
              <textarea 
                className="emr-input" 
                rows={6}
                value={formData.notes} 
                onChange={e => setFormData({ ...formData, notes: e.target.value })}
                placeholder="List patients, pending tasks, issues, etc."
              />
            </div>
            
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 24 }}>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => createHandover.mutate(formData)} disabled={createHandover.isPending || !formData.notes}>
                {createHandover.isPending ? "Submitting..." : "Submit Handover"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTakeover && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up">
            <h2 className="section-title">Take Over Shift</h2>
            <p style={{ color: "var(--text-muted)", marginBottom: 20 }}>
              You are about to accept responsibility for this handover. Only proceed if you belong to the same department/role.
            </p>
            
            <div className="form-group">
              <label>Takeover Notes / Remarks (Optional)</label>
              <textarea 
                className="emr-input" 
                rows={4}
                value={takeOverNotes} 
                onChange={e => setTakeOverNotes(e.target.value)}
                placeholder="Any observations upon taking over..."
              />
            </div>
            
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 24 }}>
              <button className="btn btn-secondary" onClick={() => setShowTakeover(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => takeoverHandover.mutate({ id: showTakeover, takeOverNotes })} disabled={takeoverHandover.isPending}>
                {takeoverHandover.isPending ? "Processing..." : "Confirm Takeover"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
