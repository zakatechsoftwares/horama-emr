"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { HandoverViewModal } from "@/components/HandoverViewModal";
import { Eye } from "lucide-react";

const SHIFTS = ["Morning", "Afternoon", "Night"];

export default function AdminHandoversPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterDept, setFilterDept] = useState("");
  const [filterShift, setFilterShift] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [viewing, setViewing] = useState<any | null>(null);

  const { data: handovers = [], isLoading } = useQuery({
    queryKey: ["admin", "handovers"],
    queryFn: () => api.get(`/handovers`).then(r => r.data),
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
      <TopBar title="Facility Handovers" subtitle="Audit all shift handovers across all departments" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">All Facility Handover Records</div>
              <div className="section-subtitle">
                Showing {filteredHandovers.length} of {handovers.length} handover record{handovers.length !== 1 ? "s" : ""}
              </div>
            </div>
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
                          <td style={{ fontSize: "0.85rem", maxWidth: 260, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={h.notes}>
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
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ fontSize: "0.75rem", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4 }}
                              onClick={() => setViewing(h)}
                            >
                              <Eye size={14} /> View
                            </button>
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

      {viewing && <HandoverViewModal handover={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
