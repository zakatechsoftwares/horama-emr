"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Plus, CheckCircle, Clock } from "lucide-react";
import { toast } from "react-hot-toast";
import { useAuthStore } from "@/store/authStore";

const SHIFTS = ["Morning", "Afternoon", "Night"];


export default function StaffHandoversPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [showTakeover, setShowTakeover] = useState<string | null>(null);

  const { data: wards = [] } = useQuery({
    queryKey: ["wards"],
    queryFn: () => api.get(`/wards`).then(r => r.data),
  });

  const getDepartmentOptions = (): string[] => {
    const role = user?.role;
    const wardOptions: string[] = wards.map((w: any) => `Ward: ${w.name}`);

    if (role === "RECEPTIONIST") {
      return ["Health Record Officer"];
    }
    if (role === "PHARMACIST" || role === "PHARMACY_TECH") {
      return ["Pharmacy"];
    }
    if (role === "LAB_SCIENTIST" || role === "LAB_TECHNICIAN") {
      return ["Laboratory"];
    }
    if (role === "CASHIER") {
      return ["Cashier"];
    }
    if (role === "ACCOUNTANT") {
      return ["Accounts"];
    }
    if (role === "DOCTOR" || role === "NURSE") {
      return wardOptions.length > 0 ? wardOptions : ["OPD", "Maternity", "General Ward"];
    }
    // Admin, Proprietor, or others: full list
    return [
      "Health Record Officer",
      "Pharmacy",
      "Laboratory",
      "Cashier",
      "Accounts",
      "OPD",
      "Maternity",
      "Radiology",
      ...wardOptions,
      "Other"
    ];
  };

  const dynamicDepartments = getDepartmentOptions();
  const [formData, setFormData] = useState({ shift: "Morning", department: dynamicDepartments[0] || "Health Record Officer", notes: "" });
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
      setFormData({ shift: "Morning", department: dynamicDepartments[0] || "Health Record Officer", notes: "" });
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
            onClick={() => {
              setFormData({ shift: "Morning", department: dynamicDepartments[0] || "Health Record Officer", notes: "" });
              setShowCreate(true);
            }}
          >
            <Plus size={18} /> Create Handover
          </button>
        </div>

        <div className="table-scroll-container animate-fade-up">
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading handovers...</div>
          ) : handovers.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No handovers available.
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
                  <th style={{ textAlign: "center" }}>Action</th>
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
                      <td style={{ textAlign: "center" }}>
                        {!h.takenOverById && (
                          h.submittedById === user?.id ? (
                            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontStyle: "italic" }}>
                              Your Shift Note
                            </span>
                          ) : (
                            <button 
                              className="btn btn-secondary btn-sm" 
                              style={{ fontSize: "0.75rem", fontWeight: 500 }}
                              onClick={() => setShowTakeover(h.id)}
                            >
                              Take Over Shift
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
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
                <div>
                  <label className="form-label">Department</label>
                  <select 
                    className="form-control" 
                    value={formData.department} 
                    onChange={e => setFormData({ ...formData, department: e.target.value })}
                  >
                    {dynamicDepartments.map((d: string) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                
                <div>
                  <label className="form-label">Shift</label>
                  <select 
                    className="form-control" 
                    value={formData.shift} 
                    onChange={e => setFormData({ ...formData, shift: e.target.value })}
                  >
                    {SHIFTS.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>
              
              <div>
                <label className="form-label">Handover Notes</label>
                <textarea 
                  className="form-control" 
                  rows={8}
                  value={formData.notes} 
                  onChange={e => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="E.g.,&#10;1. Patient in Bed 4 needs vitals checked at 8PM.&#10;2. Pending lab results for Mr. John Doe.&#10;3. Restocked Paracetamol in the ward."
                />
              </div>
            </div>
            
            <div style={{ padding: "20px 32px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button 
                className="btn btn-primary" 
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
              <div>
                <label className="form-label">Takeover Remarks (Optional)</label>
                <textarea 
                  className="form-control" 
                  rows={4}
                  value={takeOverNotes} 
                  onChange={e => setTakeOverNotes(e.target.value)}
                  placeholder="Any observations upon taking over, missing items, or acknowledgments..."
                />
              </div>
            </div>
            
            <div style={{ padding: "20px 32px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowTakeover(null)}>Cancel</button>
              <button 
                className="btn btn-primary" 
                style={{ background: "var(--green-600)" }} 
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
