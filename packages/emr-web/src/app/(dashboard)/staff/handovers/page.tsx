"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Plus, CheckCircle, Clock, Eye } from "lucide-react";
import { toast } from "react-hot-toast";
import { useAuthStore } from "@/store/authStore";
import { SearchableSelect } from "@/components/SearchableSelect";

const SHIFTS = ["Morning", "Afternoon", "Night"];


export default function StaffHandoversPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [showTakeover, setShowTakeover] = useState<string | null>(null);
  const [viewing, setViewing] = useState<any | null>(null);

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
      return ["OPD", ...wardOptions];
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
  const [searchQuery, setSearchQuery] = useState("");
  const [filterDept, setFilterDept] = useState("");
  const [filterShift, setFilterShift] = useState("");
  const [filterStatus, setFilterStatus] = useState("");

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

  const allDepartments: string[] = Array.from(new Set(handovers.map((h: any) => h.department).filter(Boolean))) as string[];

  const filteredHandovers = handovers.filter((h: any) => {
    const q = searchQuery.toLowerCase();
    const staffName = `${h.submittedBy?.firstName || ""} ${h.submittedBy?.lastName || ""} ${h.takenOverBy?.firstName || ""} ${h.takenOverBy?.lastName || ""}`.toLowerCase();
    const dept = (h.department || "").toLowerCase();
    const notes = (h.notes || "").toLowerCase();

    const matchSearch = !q || staffName.includes(q) || dept.includes(q) || notes.includes(q);
    const matchDept = !filterDept || h.department === filterDept;
    const matchShift = !filterShift || h.shift === filterShift;
    const matchStatus = !filterStatus || (filterStatus === "PENDING" ? !h.takenOverById : !!h.takenOverById);

    return matchSearch && matchDept && matchShift && matchStatus;
  });

  return (
    <>
      <TopBar title="Shift Handovers" subtitle="Submit or take over departmental handovers" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Shift Handovers</div>
              <div className="section-subtitle">
                Showing {filteredHandovers.length} of {handovers.length} handover record{handovers.length !== 1 ? "s" : ""}
              </div>
            </div>
            <button 
              className="btn btn-primary" 
              style={{ display: "flex", alignItems: "center", gap: 8 }} 
              onClick={() => {
                setFormData({ shift: "Morning", department: dynamicDepartments[0] || "Health Record Officer", notes: "" });
                setShowCreate(true);
              }}
            >
              <Plus size={16} /> Create Handover
            </button>
          </div>

          {/* Filter Bar */}
          <div className="sticky-toolbar" style={{ display: "flex", gap: 12, flexWrap: "wrap", padding: "16px 24px", borderBottom: "1px solid var(--border-color)", alignItems: "center" }}>
            <input 
              type="text" 
              className="form-control" 
              placeholder="Search staff, notes, or department..." 
              value={searchQuery} 
              onChange={e => setSearchQuery(e.target.value)} 
              style={{ flex: 1, minWidth: 200 }} 
            />
            
            <SearchableSelect
              className="form-control"
              value={filterDept}
              onChange={e => setFilterDept(e.target.value)}
              style={{ width: 180 }}
            >
              <option value="">All Departments</option>
              {allDepartments.map((d: string) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </SearchableSelect>

            <SearchableSelect
              className="form-control"
              value={filterShift}
              onChange={e => setFilterShift(e.target.value)}
              style={{ width: 140 }}
            >
              <option value="">All Shifts</option>
              {SHIFTS.map(s => (
                <option key={s} value={s}>{s} Shift</option>
              ))}
            </SearchableSelect>

            <SearchableSelect
              className="form-control"
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              style={{ width: 140 }}
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="TAKEN_OVER">Taken Over</option>
            </SearchableSelect>

            {(searchQuery || filterDept || filterShift || filterStatus) && (
              <button 
                className="btn btn-secondary btn-sm" 
                onClick={() => {
                  setSearchQuery("");
                  setFilterDept("");
                  setFilterShift("");
                  setFilterStatus("");
                }}
              >
                Reset
              </button>
            )}
          </div>

          <div style={{ padding: 20 }}>
            {isLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading handovers...</div>
            ) : filteredHandovers.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
                📋 No handover records match your filter criteria.
              </div>
            ) : (
              <div className="table-scroll-container">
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
                    {filteredHandovers.map((h: any) => {
                      const isPending = !h.takenOverById;
                      return (
                        <tr key={h.id} style={isPending ? { background: "rgba(234,179,8,0.03)" } : {}}>
                          <td style={{ color: "var(--text-muted)", fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                            {new Date(h.createdAt).toLocaleDateString()} {new Date(h.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                          </td>
                          <td style={{ fontWeight: 600 }}>{h.department}</td>
                          <td>
                            <span className="badge badge-teal" style={{ fontSize: "0.72rem" }}>
                              {h.shift}
                            </span>
                          </td>
                          <td style={{ fontSize: "0.85rem" }}>
                            <div style={{ fontWeight: 500 }}>{h.submittedBy?.firstName} {h.submittedBy?.lastName}</div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{h.submittedBy?.role}</div>
                          </td>
                          <td style={{ fontSize: "0.85rem", maxWidth: 240, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={h.notes}>
                            {h.notes}
                          </td>
                          <td style={{ textAlign: "center" }}>
                            {h.takenOverById ? (
                              <span className="badge badge-emerald" style={{ fontSize: "0.75rem", padding: "4px 10px" }}>
                                Taken Over
                              </span>
                            ) : (
                              <span className="badge badge-amber" style={{ fontSize: "0.75rem", padding: "4px 10px" }}>
                                Pending
                              </span>
                            )}
                          </td>
                          <td style={{ fontSize: "0.85rem" }}>
                            {h.takenOverById ? (
                              <>
                                <div style={{ fontWeight: 500 }}>{h.takenOverBy?.firstName} {h.takenOverBy?.lastName}</div>
                                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{new Date(h.updatedAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                              </>
                            ) : "—"}
                          </td>
                          <td style={{ textAlign: "center" }}>
                            <div style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
                              <button
                                className="btn btn-secondary btn-sm"
                                style={{ fontSize: "0.75rem", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4 }}
                                onClick={() => setViewing(h)}
                              >
                                <Eye size={14} /> View
                              </button>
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
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 600, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <div className="section-title">Submit Handover Note</div>
              <div className="section-subtitle">Provide a detailed summary of your shift for the incoming staff.</div>
            </div>
            
            <div style={{ padding: "24px" }}>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
                <div>
                  <label className="form-label">Department</label>
                  <SearchableSelect
                    className="form-control"
                    value={formData.department}
                    onChange={e => setFormData({ ...formData, department: e.target.value })}
                  >
                    {dynamicDepartments.map((d: string) => <option key={d} value={d}>{d}</option>)}
                  </SearchableSelect>
                </div>

                <div>
                  <label className="form-label">Shift</label>
                  <SearchableSelect
                    className="form-control"
                    value={formData.shift}
                    onChange={e => setFormData({ ...formData, shift: e.target.value })}
                  >
                    {SHIFTS.map(s => <option key={s} value={s}>{s}</option>)}
                  </SearchableSelect>
                </div>
              </div>
              
              <div>
                <label className="form-label">Handover Notes</label>
                <textarea 
                  className="form-control" 
                  rows={7}
                  value={formData.notes} 
                  onChange={e => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="E.g.,&#10;1. Patient in Bed 4 needs vitals checked at 8PM.&#10;2. Pending lab results for Mr. John Doe.&#10;3. Restocked Paracetamol in the ward."
                />
              </div>
            </div>
            
            <div style={{ padding: "16px 24px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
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

      {viewing && (
        <div className="modal-backdrop" onClick={() => setViewing(null)}>
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 600, width: "100%", padding: 0, overflow: "hidden" }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <div className="section-title">Handover Note</div>
                <div className="section-subtitle">
                  {viewing.department} • {viewing.shift} Shift • {new Date(viewing.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                </div>
              </div>
              {viewing.takenOverById ? (
                <span className="badge badge-emerald" style={{ fontSize: "0.75rem", padding: "4px 10px", whiteSpace: "nowrap" }}>Taken Over</span>
              ) : (
                <span className="badge badge-amber" style={{ fontSize: "0.75rem", padding: "4px 10px", whiteSpace: "nowrap" }}>Pending</span>
              )}
            </div>

            <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20, maxHeight: "65vh", overflowY: "auto" }}>
              <div>
                <label className="form-label">Submitted By</label>
                <div style={{ fontWeight: 600 }}>{viewing.submittedBy?.firstName} {viewing.submittedBy?.lastName}</div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{viewing.submittedBy?.role?.replace(/_/g, " ")}</div>
              </div>

              <div>
                <label className="form-label">Handover Notes</label>
                <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "0.9rem", lineHeight: 1.6, padding: "12px 14px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", background: "rgba(255,255,255,0.03)" }}>
                  {viewing.notes}
                </div>
              </div>

              {viewing.takenOverById ? (
                <div>
                  <label className="form-label">Taken Over By</label>
                  <div style={{ fontWeight: 600 }}>{viewing.takenOverBy?.firstName} {viewing.takenOverBy?.lastName}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                    {viewing.takenOverBy?.role?.replace(/_/g, " ")} • {new Date(viewing.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                  </div>
                  {viewing.takeOverNotes && (
                    <div style={{ marginTop: 10, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "0.88rem", lineHeight: 1.6, padding: "10px 14px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", background: "rgba(255,255,255,0.03)" }}>
                      {viewing.takeOverNotes}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>⚠️ This handover has not been taken over yet.</div>
              )}
            </div>

            <div style={{ padding: "16px 24px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
              {!viewing.takenOverById && viewing.submittedById !== user?.id && (
                <button className="btn btn-primary" onClick={() => { setShowTakeover(viewing.id); setViewing(null); }}>
                  Take Over Shift
                </button>
              )}
              <button className="btn btn-secondary" onClick={() => setViewing(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {showTakeover && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 500, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
              <div className="section-title">Take Over Shift</div>
              <div className="section-subtitle">
                You are accepting responsibility for this handover.
              </div>
            </div>
            
            <div style={{ padding: "24px" }}>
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
            
            <div style={{ padding: "16px 24px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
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
    </>
  );
}
