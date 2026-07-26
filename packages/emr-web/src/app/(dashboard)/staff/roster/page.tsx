"use client";

import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { Calendar, Plus, Filter, UserCheck, Clock, RefreshCw, ChevronLeft, ChevronRight } from "lucide-react";
import toast from "react-hot-toast";

const SHIFT_OPTIONS = [
  { id: "MORNING", label: "Morning", icon: "🌅", colorClass: "badge-cyan" },
  { id: "AFTERNOON", label: "Afternoon", icon: "☀️", colorClass: "badge-amber" },
  { id: "NIGHT", label: "Night", icon: "🌙", colorClass: "badge-purple" },
  { id: "ON_CALL", label: "On Call", icon: "🔴", colorClass: "badge-red" },
  { id: "OFF", label: "Off", icon: "⚪", colorClass: "badge-secondary" },
];

const CADRES = [
  { id: "ALL", label: "All Cadres" },
  { id: "DOCTOR", label: "Doctors" },
  { id: "NURSE", label: "Nurses" },
  { id: "PHARMACIST", label: "Pharmacists & Techs" },
  { id: "LAB_SCIENTIST", label: "Lab Scientists & Techs" },
  { id: "RECEPTIONIST", label: "Health Record Officers" },
  { id: "CASHIER", label: "Cashiers" },
  { id: "ACCOUNTANT", label: "Accountants" },
];

export default function StaffDutyRosterPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  const [filterCadre, setFilterCadre] = useState("ALL");
  const [filterDept, setFilterDept] = useState("");
  const [searchStaff, setSearchStaff] = useState("");
  const [showAssignModal, setShowAssignModal] = useState(false);

  // Form State for Shift Assignment
  const [assignForm, setAssignForm] = useState({
    userId: "",
    shift: "MORNING",
    department: "OPD",
    startDate: new Date().toISOString().split("T")[0],
    endDate: new Date().toISOString().split("T")[0],
    remarks: "",
  });

  // Fetch all staff users
  const { data: staffList = [] } = useQuery({
    queryKey: ["users-all-staff"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });

  // Fetch Wards for Department list
  const { data: wards = [] } = useQuery({
    queryKey: ["wards"],
    queryFn: () => api.get("/wards").then((r) => r.data),
  });

  // Fetch Duty Roster Entries for selected month
  const { data: rosterEntries = [], isLoading } = useQuery({
    queryKey: ["duty-roster", selectedMonth, filterDept, filterCadre],
    queryFn: () => api.get(`/roster?month=${selectedMonth}`).then((r) => r.data),
  });

  // Fetch Personal Schedule
  const { data: mySchedule = [] } = useQuery({
    queryKey: ["my-duty-schedule"],
    queryFn: () => api.get("/roster/my-schedule").then((r) => r.data),
    enabled: !!user,
  });

  // Assign Shift Mutation
  const assignMutation = useMutation({
    mutationFn: async (formData: typeof assignForm) => {
      // Handle Date range bulk-assignment
      const start = new Date(formData.startDate);
      const end = new Date(formData.endDate);
      const batch = [];

      const curr = new Date(start);
      while (curr <= end) {
        batch.push({
          userId: formData.userId,
          shift: formData.shift,
          department: formData.department,
          date: curr.toISOString().split("T")[0],
          remarks: formData.remarks,
        });
        curr.setDate(curr.getDate() + 1);
      }

      return api.post("/roster", batch);
    },
    onSuccess: () => {
      toast.success("Duty roster schedule updated successfully");
      setShowAssignModal(false);
      queryClient.invalidateQueries({ queryKey: ["duty-roster"] });
      queryClient.invalidateQueries({ queryKey: ["my-duty-schedule"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to update duty roster");
    },
  });

  // Days in selected month
  const monthDays = useMemo(() => {
    const [year, m] = selectedMonth.split("-").map(Number);
    const date = new Date(year, m - 1, 1);
    const days = [];
    while (date.getMonth() === m - 1) {
      days.push(new Date(date));
      date.setDate(date.getDate() + 1);
    }
    return days;
  }, [selectedMonth]);

  // Combined Department Options
  const departmentOptions = useMemo(() => {
    const wardOpts = wards.map((w: any) => `Ward: ${w.name}`);
    return [
      "Health Record Officer",
      "Pharmacy",
      "Laboratory",
      "Cashier",
      "Accounts",
      "OPD",
      "Maternity",
      "Radiology",
      ...wardOpts,
    ];
  }, [wards]);

  // Permission Check
  const isAdmin = ["ADMIN", "PROPRIETOR"].includes(user?.role || "");

  // Filter Staff Members for Roster Table
  const filteredStaff = useMemo(() => {
    return staffList.filter((s: any) => {
      const name = `${s.firstName || ""} ${s.lastName || ""}`.toLowerCase();
      const matchSearch = !searchStaff || name.includes(searchStaff.toLowerCase()) || (s.staffId || "").toLowerCase().includes(searchStaff.toLowerCase());
      
      let matchCadre = true;
      if (filterCadre !== "ALL") {
        if (filterCadre === "PHARMACIST") matchCadre = ["PHARMACIST", "PHARMACY_TECH"].includes(s.role);
        else if (filterCadre === "LAB_SCIENTIST") matchCadre = ["LAB_SCIENTIST", "LAB_TECHNICIAN"].includes(s.role);
        else matchCadre = s.role === filterCadre;
      }

      return matchSearch && matchCadre;
    });
  }, [staffList, searchStaff, filterCadre]);

  // Quick Roster Map [userId_YYYY-MM-DD] -> Roster Entry
  const rosterMap = useMemo(() => {
    const map = new Map<string, any>();
    rosterEntries.forEach((r: any) => {
      const dStr = new Date(r.date).toISOString().split("T")[0];
      map.set(`${r.userId}_${dStr}`, r);
    });
    return map;
  }, [rosterEntries]);

  // Month navigation helpers
  const handlePrevMonth = () => {
    const [year, m] = selectedMonth.split("-").map(Number);
    const d = new Date(year, m - 2, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const handleNextMonth = () => {
    const [year, m] = selectedMonth.split("-").map(Number);
    const d = new Date(year, m, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <>
      <TopBar title="Duty Roster" subtitle="Hospital-wide staff shift schedules & duty rosters" />
      <div className="page-content">

        {/* Top Card: Logged-in Staff Member's Personal Schedule */}
        <div className="glass animate-fade-up" style={{ padding: "20px 24px", marginBottom: 24, borderLeft: "4px solid var(--primary-color)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <div>
              <div className="section-title" style={{ fontSize: "1.1rem" }}>
                📅 My Upcoming Shift Schedule
              </div>
              <div className="section-subtitle">
                Your assigned shifts for the next 7 days ({user?.role?.replace("_", " ")})
              </div>
            </div>
            <span className="badge badge-teal" style={{ padding: "6px 12px", fontSize: "0.8rem" }}>
              {user?.firstName} {user?.lastName}
            </span>
          </div>

          {mySchedule.length === 0 ? (
            <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", fontStyle: "italic" }}>
              No upcoming shift assignments found for your account in the next 7 days.
            </div>
          ) : (
            <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 4 }}>
              {mySchedule.map((s: any) => {
                const shiftOpt = SHIFT_OPTIONS.find(o => o.id === s.shift.toUpperCase()) || SHIFT_OPTIONS[0];
                return (
                  <div key={s.id} style={{ minWidth: 160, padding: "12px 16px", borderRadius: "var(--radius-md)", background: "rgba(255,255,255,0.03)", border: "1px solid var(--border-color)" }}>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 600 }}>
                      {new Date(s.date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "6px 0" }}>
                      <span>{shiftOpt.icon}</span>
                      <span className={`badge ${shiftOpt.colorClass}`} style={{ fontSize: "0.75rem" }}>
                        {s.shift}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-primary)", fontWeight: 500 }}>
                      {s.shiftHours || "Standard Shift"}
                    </div>
                    <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>
                      📍 {s.department}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Main Duty Roster Table Container */}
        <div className="glass animate-fade-up">
          
          {/* Header Bar */}
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div className="section-title">Hospital Duty Roster Matrix</div>
              <div className="section-subtitle">
                Viewing schedule for {new Date(selectedMonth + "-01").toLocaleDateString("en-US", { month: "long", year: "numeric" })} across all departments
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {/* Month Selector Controls */}
              <div style={{ display: "flex", alignItems: "center", background: "rgba(0,0,0,0.03)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", padding: "2px 6px" }}>
                <button className="btn btn-secondary btn-sm" style={{ padding: "4px 8px" }} onClick={handlePrevMonth}>
                  <ChevronLeft size={16} />
                </button>
                <input 
                  type="month" 
                  className="form-control" 
                  value={selectedMonth} 
                  onChange={(e) => setSelectedMonth(e.target.value)} 
                  style={{ border: "none", background: "transparent", fontSize: "0.85rem", fontWeight: 600, padding: "4px 8px" }} 
                />
                <button className="btn btn-secondary btn-sm" style={{ padding: "4px 8px" }} onClick={handleNextMonth}>
                  <ChevronRight size={16} />
                </button>
              </div>

              {/* Assign Shift Button */}
              <button 
                className="btn btn-primary" 
                style={{ display: "flex", alignItems: "center", gap: 8 }}
                onClick={() => {
                  if (staffList.length > 0) {
                    setAssignForm(prev => ({ ...prev, userId: staffList[0].id }));
                  }
                  setShowAssignModal(true);
                }}
              >
                <Plus size={16} /> Assign Shifts
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", padding: "14px 24px", background: "rgba(0,0,0,0.015)", borderBottom: "1px solid var(--border-color)", alignItems: "center" }}>
            <input 
              type="text" 
              className="form-control" 
              placeholder="Search staff name or ID..." 
              value={searchStaff} 
              onChange={(e) => setSearchStaff(e.target.value)} 
              style={{ flex: 1, minWidth: 200 }} 
            />

            <select 
              className="form-control" 
              value={filterCadre} 
              onChange={(e) => setFilterCadre(e.target.value)} 
              style={{ width: 190 }}
            >
              {CADRES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>

            <select 
              className="form-control" 
              value={filterDept} 
              onChange={(e) => setFilterDept(e.target.value)} 
              style={{ width: 190 }}
            >
              <option value="">All Departments</option>
              {departmentOptions.map(d => <option key={d} value={d}>{d}</option>)}
            </select>

            {(searchStaff || filterCadre !== "ALL" || filterDept) && (
              <button 
                className="btn btn-secondary btn-sm" 
                onClick={() => {
                  setSearchStaff("");
                  setFilterCadre("ALL");
                  setFilterDept("");
                }}
              >
                Reset Filters
              </button>
            )}
          </div>

          {/* Shift Hours Legend */}
          <div style={{ padding: "10px 24px", background: "rgba(0,0,0,0.01)", borderBottom: "1px solid var(--border-color)", display: "flex", gap: 16, flexWrap: "wrap", fontSize: "0.75rem", color: "var(--text-muted)" }}>
            <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>Shift Timings:</span>
            <span>👨‍⚕️ <b>Doctors:</b> Morning (8AM-4PM) • Afternoon (4PM-10PM) • Night (10PM-8AM)</span>
            <span>👩‍⚕️ <b>Other Staff:</b> Morning (8AM-2PM) • Afternoon (2PM-5PM) • Night (5PM-8AM)</span>
          </div>

          {/* Matrix Grid Table */}
          <div style={{ padding: 20 }}>
            {isLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading duty roster...</div>
            ) : filteredStaff.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
                📋 No staff members found matching your filter criteria.
              </div>
            ) : (
              <div className="table-scroll-container" style={{ overflowX: "auto" }}>
                <table className="emr-table" style={{ fontSize: "0.8rem", width: "max-content", minWidth: "100%" }}>
                  <thead>
                    <tr>
                      <th style={{ position: "sticky", left: 0, zIndex: 10, background: "var(--bg-card)", minWidth: 180 }}>
                        Staff Member
                      </th>
                      <th style={{ minWidth: 100 }}>Cadre</th>
                      {monthDays.map((d) => {
                        const dayNum = d.getDate();
                        const dayName = d.toLocaleDateString("en-US", { weekday: "narrow" });
                        const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                        return (
                          <th 
                            key={dayNum} 
                            style={{ 
                              textAlign: "center", 
                              minWidth: 42, 
                              padding: "6px 2px",
                              background: isWeekend ? "rgba(234,179,8,0.08)" : undefined 
                            }}
                          >
                            <div style={{ fontSize: "0.68rem", color: isWeekend ? "#ca8a04" : "var(--text-muted)" }}>{dayName}</div>
                            <div>{dayNum}</div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStaff.map((staff: any) => (
                      <tr key={staff.id}>
                        <td style={{ position: "sticky", left: 0, zIndex: 5, background: "var(--bg-card)", fontWeight: 600, borderRight: "1px solid var(--border-color)" }}>
                          {staff.firstName} {staff.lastName}
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 400 }}>{staff.staffId || staff.role}</div>
                        </td>
                        <td style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                          {staff.role.replace("_", " ")}
                        </td>

                        {monthDays.map((d) => {
                          const dStr = d.toISOString().split("T")[0];
                          const entry = rosterMap.get(`${staff.id}_${dStr}`);
                          const isWeekend = d.getDay() === 0 || d.getDay() === 6;

                          if (!entry) {
                            return (
                              <td key={dStr} style={{ textAlign: "center", background: isWeekend ? "rgba(234,179,8,0.02)" : undefined, color: "var(--text-muted)", fontSize: "0.7rem" }}>
                                —
                              </td>
                            );
                          }

                          const shiftOpt = SHIFT_OPTIONS.find(o => o.id === entry.shift.toUpperCase()) || SHIFT_OPTIONS[0];

                          // Tooltip info: Creator / Editor attribution visible ONLY to Admin, Proprietor, or Cadre Head
                          const canSeeAudit = isAdmin || user?.role === staff.role;
                          let tooltipText = `${entry.shift} (${entry.shiftHours || ""}) — Dept: ${entry.department}`;
                          if (canSeeAudit && entry.createdBy) {
                            tooltipText += `\nPrepared by: ${entry.createdBy.firstName} ${entry.createdBy.lastName} (${entry.createdBy.role})`;
                          }
                          if (canSeeAudit && entry.updatedBy) {
                            tooltipText += `\nEdited by: ${entry.updatedBy.firstName} ${entry.updatedBy.lastName}`;
                          }

                          return (
                            <td key={dStr} style={{ textAlign: "center", padding: "4px 2px", background: isWeekend ? "rgba(234,179,8,0.02)" : undefined }} title={tooltipText}>
                              <span className={`badge ${shiftOpt.colorClass}`} style={{ fontSize: "0.68rem", padding: "3px 5px", cursor: "help" }}>
                                {shiftOpt.icon} {entry.shift.substring(0, 1).toUpperCase()}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Assign Shift Modal */}
        {showAssignModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ maxWidth: 540, padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)" }}>
                <div className="section-title">Assign Staff Duty Shift</div>
                <div className="section-subtitle">Schedule shift assignments for individual staff or date ranges.</div>
              </div>

              <form onSubmit={(e) => { e.preventDefault(); assignMutation.mutate(assignForm); }} style={{ padding: 24 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  
                  {/* Select Staff Member */}
                  <div>
                    <label className="form-label">Staff Member *</label>
                    <select 
                      className="form-control" 
                      value={assignForm.userId} 
                      onChange={(e) => setAssignForm({ ...assignForm, userId: e.target.value })}
                      required
                    >
                      <option value="">— Select Staff Member —</option>
                      {staffList.map((s: any) => (
                        <option key={s.id} value={s.id}>
                          {s.firstName} {s.lastName} ({s.role}) — {s.staffId || "No ID"}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Shift & Department */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <div>
                      <label className="form-label">Shift Type *</label>
                      <select 
                        className="form-control" 
                        value={assignForm.shift} 
                        onChange={(e) => setAssignForm({ ...assignForm, shift: e.target.value })}
                        required
                      >
                        <option value="MORNING">🌅 Morning Shift</option>
                        <option value="AFTERNOON">☀️ Afternoon Shift</option>
                        <option value="NIGHT">🌙 Night Shift</option>
                        <option value="ON_CALL">🔴 On Call</option>
                        <option value="OFF">⚪ Off Duty</option>
                      </select>
                    </div>

                    <div>
                      <label className="form-label">Department / Ward *</label>
                      <select 
                        className="form-control" 
                        value={assignForm.department} 
                        onChange={(e) => setAssignForm({ ...assignForm, department: e.target.value })}
                        required
                      >
                        {departmentOptions.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Date Range Selection */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <div>
                      <label className="form-label">Start Date *</label>
                      <input 
                        type="date" 
                        className="form-control" 
                        value={assignForm.startDate} 
                        onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value, endDate: e.target.value > assignForm.endDate ? e.target.value : assignForm.endDate })}
                        required 
                      />
                    </div>

                    <div>
                      <label className="form-label">End Date *</label>
                      <input 
                        type="date" 
                        className="form-control" 
                        value={assignForm.endDate} 
                        onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })}
                        required 
                      />
                    </div>
                  </div>

                  {/* Remarks */}
                  <div>
                    <label className="form-label">Remarks / Notes (Optional)</label>
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder="E.g. In-charge nurse, On-call first responder..." 
                      value={assignForm.remarks} 
                      onChange={(e) => setAssignForm({ ...assignForm, remarks: e.target.value })} 
                    />
                  </div>

                </div>

                <div style={{ padding: "20px 0 0 0", marginTop: 20, borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowAssignModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={assignMutation.isPending || !assignForm.userId}>
                    {assignMutation.isPending ? "Saving Schedule..." : "💾 Save Roster Schedule"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
