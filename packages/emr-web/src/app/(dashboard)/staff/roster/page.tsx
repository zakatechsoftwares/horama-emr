"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { Calendar, Plus, Clock, ChevronLeft, ChevronRight, Lock, Eye, Edit3, Trash2, X } from "lucide-react";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

const SHIFT_COLUMNS = [
  { id: "MORNING", label: "Morning Shift", icon: "🌅", colorClass: "badge-cyan" },
  { id: "AFTERNOON", label: "Afternoon Shift", icon: "☀️", colorClass: "badge-amber" },
  { id: "NIGHT", label: "Night Shift", icon: "🌙", colorClass: "badge-purple" },
  { id: "ON_CALL", label: "On Call", icon: "🔴", colorClass: "badge-red" },
  { id: "OFF", label: "Off Duty", icon: "⚪", colorClass: "badge-secondary" },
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
  
  // Modals
  const [showPrepareModal, setShowPrepareModal] = useState(false);
  const [selectedHandoverModal, setSelectedHandoverModal] = useState<any>(null);

  // Single Duty Edit Modal State for Future Editable Slots (> 24h)
  const [singleEditModal, setSingleEditModal] = useState<{
    dateStr: string;
    formattedDate: string;
    shiftId: string;
    shiftLabel: string;
    cadre: string;
    department: string;
    assignedUserId: string;
    rosterId?: string;
  } | null>(null);

  // Preparation Modal Target Cadre State
  const [prepCadre, setPrepCadre] = useState(() => {
    if (user?.role === "ADMIN" || user?.role === "PROPRIETOR") return "DOCTOR";
    return user?.role || "DOCTOR";
  });
  const [prepDept, setPrepDept] = useState("OPD");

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

  // Fetch Handover notes list for takeover details matching
  const { data: handoverNotes = [] } = useQuery({
    queryKey: ["handover-notes-all"],
    queryFn: () => api.get("/handovers").then((r) => r.data),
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

  // User Permissions
  const isAdmin = ["ADMIN", "PROPRIETOR"].includes(user?.role || "");
  const isHeadOfCadre = user?.isHeadOfCadre === true;
  const canPrepareRoster = isHeadOfCadre || isAdmin;

  // Cadre-Specific Department Options
  const getCadreDepartmentOptions = (targetRole: string): string[] => {
    const wardOptions: string[] = wards.map((w: any) => `Ward: ${w.name}`);

    if (targetRole === "RECEPTIONIST") return ["Health Record Officer"];
    if (targetRole === "PHARMACIST" || targetRole === "PHARMACY_TECH") return ["Pharmacy"];
    if (targetRole === "LAB_SCIENTIST" || targetRole === "LAB_TECHNICIAN") return ["Laboratory"];
    if (targetRole === "CASHIER") return ["Cashier"];
    if (targetRole === "ACCOUNTANT") return ["Accounts"];
    if (targetRole === "DOCTOR" || targetRole === "NURSE") return ["OPD", ...wardOptions];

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
    ];
  };

  const activeDeptOptions = useMemo(() => {
    if (!isAdmin && isHeadOfCadre) {
      return getCadreDepartmentOptions(user?.role || "");
    }
    return getCadreDepartmentOptions(prepCadre);
  }, [wards, user?.role, isAdmin, isHeadOfCadre, prepCadre]);

  // Set default prep dept when prep cadre changes
  useEffect(() => {
    const opts = activeDeptOptions;
    if (opts.length > 0 && !opts.includes(prepDept)) {
      setPrepDept(opts[0]);
    }
  }, [prepCadre, activeDeptOptions]);

  // Filter Staff Members by Cadre strictly
  const getStaffByCadre = (targetCadre: string) => {
    if (!targetCadre || targetCadre === "ALL") return staffList;
    return staffList.filter((s: any) => {
      if (targetCadre === "PHARMACIST") return ["PHARMACIST", "PHARMACY_TECH"].includes(s.role);
      if (targetCadre === "LAB_SCIENTIST") return ["LAB_SCIENTIST", "LAB_TECHNICIAN"].includes(s.role);
      return s.role === targetCadre;
    });
  };

  const prepCadreStaff = useMemo(() => {
    const roleToUse = (!isAdmin && isHeadOfCadre) ? user?.role || "DOCTOR" : prepCadre;
    return getStaffByCadre(roleToUse);
  }, [staffList, prepCadre, user?.role, isAdmin, isHeadOfCadre]);

  // Single Edit Staff List matching selected singleEditModal.cadre
  const singleEditStaffList = useMemo(() => {
    if (!singleEditModal?.cadre) return staffList;
    return getStaffByCadre(singleEditModal.cadre);
  }, [staffList, singleEditModal?.cadre]);

  // Preparation Form State: [YYYY-MM-DD_SHIFT] -> userId
  const [prepGrid, setPrepGrid] = useState<Record<string, string>>({});

  // Initialize preparation grid from existing roster entries
  const handleOpenPrepareModal = () => {
    const targetCadreToUse = (!isAdmin && isHeadOfCadre) ? user?.role || "DOCTOR" : prepCadre;
    setPrepCadre(targetCadreToUse);

    const defaultDepts = getCadreDepartmentOptions(targetCadreToUse);
    setPrepDept(defaultDepts[0] || "OPD");

    const grid: Record<string, string> = {};
    rosterEntries.forEach((r: any) => {
      const dStr = new Date(r.date).toISOString().split("T")[0];
      const key = `${dStr}_${r.shift.toUpperCase()}`;
      grid[key] = r.userId;
    });
    setPrepGrid(grid);
    setShowPrepareModal(true);
  };

  // Bulk Save Roster Mutation
  const saveRosterMutation = useMutation({
    mutationFn: async () => {
      const batch: any[] = [];
      Object.entries(prepGrid).forEach(([key, userId]) => {
        if (!userId) return;
        const [dateStr, shift] = key.split("_");
        
        // 24-hour editability check: only > 24 hours in the future
        const shiftDate = new Date(dateStr);
        shiftDate.setHours(8, 0, 0, 0);
        if (shiftDate.getTime() <= Date.now() + 24 * 60 * 60 * 1000) return;

        batch.push({
          userId,
          shift,
          department: prepDept,
          date: dateStr,
        });
      });

      return api.post("/roster", batch);
    },
    onSuccess: () => {
      toast.success("Hospital duty roster saved successfully!");
      setShowPrepareModal(false);
      queryClient.invalidateQueries({ queryKey: ["duty-roster"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to save duty roster");
    },
  });

  // Single Duty Edit Mutation for Future Slots (> 24h)
  const singleEditMutation = useMutation({
    mutationFn: async (data: { dateStr: string; shiftId: string; department: string; assignedUserId: string; rosterId?: string }) => {
      if (!data.assignedUserId) {
        if (data.rosterId) {
          return api.delete(`/roster/${data.rosterId}`);
        }
        return;
      }

      return api.post("/roster", [{
        userId: data.assignedUserId,
        shift: data.shiftId,
        department: data.department,
        date: data.dateStr,
      }]);
    },
    onSuccess: () => {
      toast.success("Duty shift updated successfully!");
      setSingleEditModal(null);
      queryClient.invalidateQueries({ queryKey: ["duty-roster"] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to update duty shift");
    },
  });

  // Map Roster Entries into Roster Table Matrix [YYYY-MM-DD_SHIFT] -> Array of Roster entries
  const dayShiftMap = useMemo(() => {
    const map = new Map<string, any[]>();
    rosterEntries.forEach((r: any) => {
      // Filter by Search Query
      if (searchStaff) {
        const name = `${r.user?.firstName || ""} ${r.user?.lastName || ""}`.toLowerCase();
        if (!name.includes(searchStaff.toLowerCase()) && !(r.user?.staffId || "").toLowerCase().includes(searchStaff.toLowerCase())) {
          return;
        }
      }
      // Filter by Cadre
      if (filterCadre !== "ALL") {
        if (filterCadre === "PHARMACIST" && !["PHARMACIST", "PHARMACY_TECH"].includes(r.user?.role)) return;
        if (filterCadre === "LAB_SCIENTIST" && !["LAB_SCIENTIST", "LAB_TECHNICIAN"].includes(r.user?.role)) return;
        if (filterCadre !== r.user?.role) return;
      }
      // Filter by Department
      if (filterDept && r.department !== filterDept) return;

      const dStr = new Date(r.date).toISOString().split("T")[0];
      const key = `${dStr}_${r.shift.toUpperCase()}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    });
    return map;
  }, [rosterEntries, searchStaff, filterCadre, filterDept]);

  // Find Handover Note for a given date, shift & department
  const getHandoverForShift = (dStr: string, shift: string, dept: string) => {
    const startOfDay = new Date(dStr);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(dStr);
    endOfDay.setHours(23, 59, 59, 999);

    return handoverNotes.find((h: any) => {
      const hDate = new Date(h.createdAt);
      return hDate >= startOfDay && hDate <= endOfDay && h.shift?.toUpperCase() === shift.toUpperCase();
    });
  };

  // Click handler for matrix cell
  const handleCellClick = (d: Date, shiftObj: typeof SHIFT_COLUMNS[0], assignedList: any[]) => {
    const dStr = d.toISOString().split("T")[0];
    const shiftDate = new Date(dStr);
    shiftDate.setHours(8, 0, 0, 0);

    const isPast = shiftDate.getTime() <= Date.now();
    const isFutureEditable = shiftDate.getTime() > Date.now() + 24 * 60 * 60 * 1000;

    if (isPast) {
      const hNote = getHandoverForShift(dStr, shiftObj.id, filterDept || "OPD");
      const isCreatorOrTaker = hNote && (hNote.submittedById === user?.id || hNote.takenOverById === user?.id);
      const isAssignedUser = assignedList.some((r) => r.userId === user?.id);

      // Permission Check: Admin, Proprietor, Head of Cadre, OR staff who created/took over/was scheduled on the shift
      if (!isAdmin && !isHeadOfCadre && !isCreatorOrTaker && !isAssignedUser) {
        toast.error("Handover details are restricted to Admin, Proprietor, Head of Cadre, or staff who created/took over the shift.");
        return;
      }

      // Check Cadre scope for Head of Cadre if not creator or taker
      if (isHeadOfCadre && !isAdmin && !isCreatorOrTaker && !isAssignedUser) {
        const hasCadreMatch = assignedList.some((r) => r.user?.role === user?.role);
        if (!hasCadreMatch && assignedList.length > 0) {
          toast.error(`You are only permitted to view handover details for the ${user?.role?.replace("_", " ")} cadre.`);
          return;
        }
      }

      setSelectedHandoverModal({
        date: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
        shift: shiftObj.label,
        assignedList,
        handover: hNote,
      });
    } else if (isFutureEditable) {
      if (!canPrepareRoster) {
        toast.error("Only Head of Cadre, Admin, or Proprietor can edit future duty shifts.");
        return;
      }

      // If user is Head of Cadre, verify that assigned entries match their cadre
      if (isHeadOfCadre && !isAdmin && assignedList.length > 0) {
        const hasOtherCadre = assignedList.some((r) => r.user?.role !== user?.role);
        if (hasOtherCadre) {
          toast.error(`As Head of ${user?.role?.replace("_", " ")}, you can only edit duty shifts for your own cadre and department.`);
          return;
        }
      }

      const firstEntry = assignedList[0];
      // Determine Cadre for single edit modal:
      let targetCadre = firstEntry?.user?.role;
      if (!targetCadre) {
        targetCadre = (!isAdmin && isHeadOfCadre) ? user?.role || "DOCTOR" : (filterCadre !== "ALL" ? filterCadre : "DOCTOR");
      }

      const availableDepts = getCadreDepartmentOptions(targetCadre);

      setSingleEditModal({
        dateStr: dStr,
        formattedDate: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
        shiftId: shiftObj.id,
        shiftLabel: shiftObj.label,
        cadre: targetCadre,
        department: firstEntry?.department || availableDepts[0] || "OPD",
        assignedUserId: firstEntry?.userId || "",
        rosterId: firstEntry?.id,
      });
    } else {
      toast("This duty slot is within 24 hours and cannot be edited.", { icon: "🔒" });
    }
  };

  // Month Navigation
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
      <TopBar title="Duty Roster" subtitle="Hospital-wide departmental shift roster matrix & handover audit" />
      <div className="page-content" style={{ overflowY: "auto", minHeight: "100vh", paddingBottom: 60 }}>

        {/* Main Duty Roster Container */}
        <div className="glass animate-fade-up">
          
          {/* Top Bar Header */}
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div className="section-title">Hospital Duty Roster Matrix</div>
              <div className="section-subtitle">
                Schedule for {new Date(selectedMonth + "-01").toLocaleDateString("en-US", { month: "long", year: "numeric" })} • Shifts in columns & days in rows
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {/* Month Picker Controls */}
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

              {/* Prepare Roster Button (Head of Cadre / Admin / Proprietor ONLY) */}
              {canPrepareRoster && (
                <button 
                  className="btn btn-primary" 
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                  onClick={handleOpenPrepareModal}
                >
                  <Plus size={16} /> Prepare / Edit Duty Roster
                </button>
              )}
            </div>
          </div>

          {/* Filter Bar */}
          <div className="sticky-toolbar" style={{ display: "flex", gap: 12, flexWrap: "wrap", padding: "14px 24px", borderBottom: "1px solid var(--border-color)", alignItems: "center" }}>
            <input 
              type="text" 
              className="form-control" 
              placeholder="Search staff on duty..." 
              value={searchStaff} 
              onChange={(e) => setSearchStaff(e.target.value)} 
              style={{ flex: 1, minWidth: 200 }} 
            />

            <SearchableSelect
              className="form-control"
              value={filterCadre}
              onChange={(e) => setFilterCadre(e.target.value)}
              style={{ width: 190 }}
            >
              {CADRES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </SearchableSelect>

            <SearchableSelect
              className="form-control"
              value={filterDept}
              onChange={(e) => setFilterDept(e.target.value)}
              style={{ width: 190 }}
            >
              <option value="">All Departments</option>
              {getCadreDepartmentOptions("ALL").map(d => <option key={d} value={d}>{d}</option>)}
            </SearchableSelect>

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

          {/* Legend Banner */}
          <div style={{ padding: "10px 24px", background: "rgba(0,0,0,0.01)", borderBottom: "1px solid var(--border-color)", display: "flex", gap: 16, flexWrap: "wrap", fontSize: "0.75rem", color: "var(--text-muted)" }}>
            <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>Status & Instructions:</span>
            <span>🔒 <b>Within 24h / Past:</b> Uneditable • Click past cell for handover audit details</span>
            <span>✏️ <b>&gt; 24h Future Duties:</b> Click any cell to edit / assign staff for your cadre</span>
          </div>

          {/* Main Duty Roster Table (Columns = Shifts, Rows = Days of Month) */}
          <div style={{ padding: 20 }}>
            {isLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading duty roster matrix...</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table" style={{ fontSize: "0.82rem", width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                  <thead>
                    <tr>
                      <th style={{ minWidth: 150, borderRight: "2px solid var(--border-color)" }}>Day / Date</th>
                      {SHIFT_COLUMNS.map((shift) => (
                        <th key={shift.id} style={{ minWidth: 180, textAlign: "center", borderRight: "2px solid var(--border-color)" }}>
                          <span style={{ marginRight: 6 }}>{shift.icon}</span>
                          {shift.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {monthDays.map((d) => {
                      const dStr = d.toISOString().split("T")[0];
                      const dayNum = d.getDate();
                      const dayName = d.toLocaleDateString("en-US", { weekday: "short" });
                      const monthName = d.toLocaleDateString("en-US", { month: "short" });
                      const isWeekend = d.getDay() === 0 || d.getDay() === 6;

                      const shiftDate = new Date(dStr);
                      shiftDate.setHours(8, 0, 0, 0);
                      
                      const isPastOrWithin24h = shiftDate.getTime() <= Date.now() + 24 * 60 * 60 * 1000;
                      const isPast = shiftDate.getTime() <= Date.now();
                      const isFutureEditable = shiftDate.getTime() > Date.now() + 24 * 60 * 60 * 1000;

                      return (
                        <tr key={dStr} style={{ background: isWeekend ? "rgba(234,179,8,0.02)" : undefined }}>
                          {/* Row Header: Date */}
                          <td style={{ fontWeight: 600, borderRight: "2px solid var(--border-color)", background: "var(--bg-card)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span style={{ fontSize: "0.95rem", fontWeight: 700, color: isWeekend ? "#ca8a04" : "var(--text-primary)" }}>
                                {dayName} {dayNum} {monthName}
                              </span>
                              {isPastOrWithin24h && (
                                <span title="Uneditable (within 24 hours or past)">
                                  <Lock size={12} style={{ opacity: 0.5 }} />
                                </span>
                              )}
                              {isFutureEditable && canPrepareRoster && (
                                <span title="Editable (> 24 hours into the future)" style={{ color: "#10b981", fontSize: "0.7rem", fontWeight: 600 }}>
                                  ✏️
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Shift Cells */}
                          {SHIFT_COLUMNS.map((shiftObj) => {
                            const key = `${dStr}_${shiftObj.id}`;
                            const assignedList = dayShiftMap.get(key) || [];
                            const hNote = isPast ? getHandoverForShift(dStr, shiftObj.id, filterDept || "OPD") : null;

                            return (
                              <td 
                                key={shiftObj.id}
                                onClick={() => handleCellClick(d, shiftObj, assignedList)}
                                style={{ 
                                  padding: "8px 10px", 
                                  verticalAlign: "top",
                                  borderRight: "2px solid var(--border-color)",
                                  cursor: (isPast || (isFutureEditable && canPrepareRoster)) ? "pointer" : "default",
                                  background: isPast ? "rgba(0,0,0,0.01)" : (isFutureEditable ? "rgba(16,185,129,0.02)" : undefined),
                                  transition: "background 0.2s ease",
                                }}
                                className={(isPast || isFutureEditable) ? "table-hover-cell" : ""}
                              >
                                {assignedList.length === 0 ? (
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                    <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontStyle: "italic" }}>
                                      — Unassigned —
                                    </span>
                                    {isFutureEditable && canPrepareRoster && (
                                      <span style={{ fontSize: "0.7rem", color: "#10b981", fontWeight: 600 }}>+ Edit</span>
                                    )}
                                  </div>
                                ) : (
                                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                    {assignedList.map((entry: any) => (
                                      <div 
                                        key={entry.id}
                                        style={{ 
                                          padding: "4px 8px", 
                                          borderRadius: "var(--radius-sm)", 
                                          background: "rgba(255,255,255,0.04)", 
                                          border: "1px solid var(--border-color)",
                                          fontSize: "0.78rem"
                                        }}
                                      >
                                        <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                                          👤 {entry.user?.firstName} {entry.user?.lastName}
                                        </div>
                                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                                          {entry.user?.role?.replace("_", " ")} • {entry.department}
                                        </div>
                                      </div>
                                    ))}

                                    {/* Past Duty Handover Status Badge */}
                                    {isPast && (
                                      <div style={{ marginTop: 2, fontSize: "0.68rem", color: hNote?.takenOverBy ? "#10b981" : "#f59e0b", display: "flex", alignItems: "center", gap: 4 }}>
                                        <Eye size={12} />
                                        {hNote?.takenOverBy ? (
                                          <span>Took over at {new Date(hNote.updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}</span>
                                        ) : (
                                          <span>Past Duty (Click details)</span>
                                        )}
                                      </div>
                                    )}

                                    {/* Future Duty Edit Hint */}
                                    {isFutureEditable && canPrepareRoster && (
                                      <div style={{ marginTop: 2, fontSize: "0.68rem", color: "#10b981", display: "flex", alignItems: "center", gap: 4 }}>
                                        <Edit3 size={11} /> Click to edit slot
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Single Duty Shift Edit Modal for Future Slots (> 24h) */}
        {singleEditModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ maxWidth: 500, padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "rgba(0,0,0,0.02)" }}>
                <div>
                  <div className="section-title">Edit Duty Shift Slot</div>
                  <div className="section-subtitle">{singleEditModal.formattedDate} • {singleEditModal.shiftLabel}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setSingleEditModal(null)}>
                  <X size={16} />
                </button>
              </div>

              <form 
                onSubmit={(e) => {
                  e.preventDefault();
                  singleEditMutation.mutate(singleEditModal);
                }}
                style={{ padding: 24 }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  
                  {/* Cadre Selector */}
                  <div>
                    <label className="form-label">Target Cadre *</label>
                    <SearchableSelect
                      className="form-control"
                      value={singleEditModal.cadre}
                      onChange={(e) => {
                        const newCadre = e.target.value;
                        const newDepts = getCadreDepartmentOptions(newCadre);
                        setSingleEditModal({
                          ...singleEditModal,
                          cadre: newCadre,
                          department: newDepts[0] || "OPD",
                          assignedUserId: "",
                        });
                      }}
                      disabled={!isAdmin && isHeadOfCadre}
                      style={{ background: "var(--bg-card)", color: "var(--text-primary)" }}
                    >
                      {CADRES.filter(c => c.id !== "ALL").map(c => (
                        <option key={c.id} value={c.id} style={{ background: "#1e293b", color: "#fff" }}>
                          {c.label}
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>

                  {/* Staff Member Selector */}
                  <div>
                    <label className="form-label">Assigned Staff Member *</label>
                    <SearchableSelect
                      className="form-control"
                      value={singleEditModal.assignedUserId}
                      onChange={(e) => setSingleEditModal({ ...singleEditModal, assignedUserId: e.target.value })}
                      style={{ background: "var(--bg-card)", color: "var(--text-primary)" }}
                    >
                      <option value="" style={{ background: "#1e293b", color: "#fff" }}>— Unassigned (Clear Slot) —</option>
                      {singleEditStaffList.map((staff: any) => (
                        <option key={staff.id} value={staff.id} style={{ background: "#1e293b", color: "#fff" }}>
                          {staff.firstName} {staff.lastName} ({staff.role?.replace("_", " ")})
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>

                  {/* Department Selector */}
                  <div>
                    <label className="form-label">Department / Ward *</label>
                    <SearchableSelect
                      className="form-control"
                      value={singleEditModal.department}
                      onChange={(e) => setSingleEditModal({ ...singleEditModal, department: e.target.value })}
                      style={{ background: "var(--bg-card)", color: "var(--text-primary)" }}
                    >
                      {getCadreDepartmentOptions(singleEditModal.cadre).map((d) => (
                        <option key={d} value={d} style={{ background: "#1e293b", color: "#fff" }}>{d}</option>
                      ))}
                    </SearchableSelect>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setSingleEditModal(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={singleEditMutation.isPending}>
                    {singleEditMutation.isPending ? "Saving..." : "💾 Save Shift Slot"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Handover & Takeover Details Modal (Admin, Proprietor, Head of Cadre ONLY) */}
        {selectedHandoverModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ maxWidth: 560, padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "rgba(0,0,0,0.02)" }}>
                <div>
                  <div className="section-title">Past Shift Handover & Takeover Details</div>
                  <div className="section-subtitle">{selectedHandoverModal.date} • {selectedHandoverModal.shift}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setSelectedHandoverModal(null)}>
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: 24 }}>
                {/* Staff Scheduled on Duty */}
                <div style={{ marginBottom: 20 }}>
                  <label className="form-label" style={{ fontWeight: 600, marginBottom: 8 }}>Staff Scheduled on Duty:</label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {selectedHandoverModal.assignedList.map((r: any) => (
                      <span key={r.id} className="badge badge-teal" style={{ padding: "6px 12px", fontSize: "0.8rem" }}>
                        👤 {r.user?.firstName} {r.user?.lastName} ({r.user?.role})
                      </span>
                    ))}
                  </div>
                </div>

                {/* Handover & Takeover Record */}
                {selectedHandoverModal.handover ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    
                    {/* Handover Submission */}
                    <div style={{ padding: 16, borderRadius: "var(--radius-md)", background: "rgba(59,130,246,0.06)", border: "1px solid rgba(59,130,246,0.2)" }}>
                      <div style={{ fontWeight: 600, fontSize: "0.85rem", color: "#3b82f6", marginBottom: 4 }}>
                        📝 Handover Submitted by: {selectedHandoverModal.handover.submittedBy?.firstName} {selectedHandoverModal.handover.submittedBy?.lastName} ({selectedHandoverModal.handover.submittedBy?.role})
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 8 }}>
                        Submitted at: {new Date(selectedHandoverModal.handover.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                      </div>
                      <div style={{ fontSize: "0.85rem", color: "var(--text-primary)", background: "var(--bg-card)", padding: 10, borderRadius: "var(--radius-sm)", whiteSpace: "pre-wrap" }}>
                        {selectedHandoverModal.handover.notes}
                      </div>
                    </div>

                    {/* Takeover Audit */}
                    {selectedHandoverModal.handover.takenOverBy ? (
                      <div style={{ padding: 16, borderRadius: "var(--radius-md)", background: "rgba(16,185,129,0.06)", border: "1px solid rgba(16,185,129,0.2)" }}>
                        <div style={{ fontWeight: 600, fontSize: "0.85rem", color: "#10b981", marginBottom: 4 }}>
                          ✅ Shift Taken Over by: {selectedHandoverModal.handover.takenOverBy.firstName} {selectedHandoverModal.handover.takenOverBy.lastName} ({selectedHandoverModal.handover.takenOverBy.role})
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 8 }}>
                          📅 Exact Date & Time of Takeover: <b>{new Date(selectedHandoverModal.handover.updatedAt).toLocaleString("en-US", { dateStyle: "full", timeStyle: "medium" })}</b>
                        </div>
                        {selectedHandoverModal.handover.takeOverNotes && (
                          <div style={{ fontSize: "0.85rem", color: "var(--text-primary)", background: "var(--bg-card)", padding: 10, borderRadius: "var(--radius-sm)", whiteSpace: "pre-wrap" }}>
                            {selectedHandoverModal.handover.takeOverNotes}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ padding: 14, borderRadius: "var(--radius-md)", background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.2)", color: "#f59e0b", fontSize: "0.82rem" }}>
                        ⚠️ Shift handover is pending takeover by the incoming shift officer.
                      </div>
                    )}

                  </div>
                ) : (
                  <div style={{ padding: 20, textAlign: "center", background: "rgba(0,0,0,0.02)", borderRadius: "var(--radius-md)", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                    ℹ️ No formal digital shift handover note was submitted for this past duty slot.
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
                  <button className="btn btn-secondary" onClick={() => setSelectedHandoverModal(null)}>
                    Close Details
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Redesigned "Prepare / Edit Duty Roster" Modal (Matrix Grid for Target Cadre) */}
        {showPrepareModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ maxWidth: 940, width: "95%", padding: 0, overflow: "visible" }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div className="section-title">Prepare / Edit Cadre Duty Roster</div>
                  <div className="section-subtitle">Assign staff duty shifts for {new Date(selectedMonth + "-01").toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowPrepareModal(false)}>
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: 24 }}>
                {/* Cadre & Department Selection Header */}
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                  <div>
                    <label className="form-label">Target Staff Cadre *</label>
                    <SearchableSelect
                      className="form-control"
                      value={prepCadre}
                      onChange={(e) => setPrepCadre(e.target.value)}
                      disabled={!isAdmin && isHeadOfCadre}
                      style={{ background: "var(--bg-card)", color: "var(--text-primary)" }}
                    >
                      {CADRES.filter(c => c.id !== "ALL").map(c => (
                        <option key={c.id} value={c.id} style={{ background: "#1e293b", color: "#fff" }}>{c.label}</option>
                      ))}
                    </SearchableSelect>
                  </div>

                  <div>
                    <label className="form-label">Department / Ward *</label>
                    <SearchableSelect
                      className="form-control"
                      value={prepDept}
                      onChange={(e) => setPrepDept(e.target.value)}
                      style={{ background: "var(--bg-card)", color: "var(--text-primary)" }}
                    >
                      {activeDeptOptions.map(d => (
                        <option key={d} value={d} style={{ background: "#1e293b", color: "#fff" }}>{d}</option>
                      ))}
                    </SearchableSelect>
                  </div>
                </div>

                <div style={{ padding: "8px 12px", background: "rgba(234,179,8,0.08)", borderRadius: "var(--radius-sm)", marginBottom: 16, fontSize: "0.78rem", color: "#ca8a04" }}>
                  ⚠️ <b>24-Hour Rule Notice:</b> Shift slots occurring within 24 hours or in the past are disabled and cannot be edited. Only slots &gt; 24 hours in the future are editable.
                </div>

                {/* Matrix Table for Preparation (Columns = Shifts, Rows = Days of Month, Cells = Staff Select) */}
                <div style={{ maxHeight: 420, overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", background: "var(--bg-card)" }}>
                  <div className="overflow-x-auto"><table className="emr-table" style={{ fontSize: "0.8rem", width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                    <thead>
                      <tr>
                        <th style={{ minWidth: 140, borderRight: "2px solid var(--border-color)" }}>Date</th>
                        {SHIFT_COLUMNS.filter(s => s.id !== "OFF").map(shift => (
                          <th key={shift.id} style={{ textAlign: "center", minWidth: 170, borderRight: "2px solid var(--border-color)" }}>
                            {shift.icon} {shift.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {monthDays.map((d) => {
                        const dStr = d.toISOString().split("T")[0];
                        const dayNum = d.getDate();
                        const dayName = d.toLocaleDateString("en-US", { weekday: "short" });
                        
                        const shiftDate = new Date(dStr);
                        shiftDate.setHours(8, 0, 0, 0);
                        
                        // 24-hour editability rule check
                        const isEditable = shiftDate.getTime() > Date.now() + 24 * 60 * 60 * 1000;

                        return (
                          <tr key={dStr} style={{ opacity: isEditable ? 1 : 0.65 }}>
                            <td style={{ fontWeight: 600, borderRight: "2px solid var(--border-color)", background: "var(--bg-card)" }}>
                              {dayName} {dayNum}
                              {!isEditable && <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", display: "block" }}>🔒 Uneditable</span>}
                            </td>

                            {SHIFT_COLUMNS.filter(s => s.id !== "OFF").map(shiftObj => {
                              const key = `${dStr}_${shiftObj.id}`;
                              const val = prepGrid[key] || "";

                              return (
                                <td key={shiftObj.id} style={{ padding: "6px 8px", borderRight: "2px solid var(--border-color)", position: "relative" }}>
                                  <SearchableSelect
                                    className="form-control"
                                    style={{
                                      fontSize: "0.8rem",
                                      padding: "6px 8px",
                                      width: "100%",
                                      background: "var(--bg-card)",
                                      color: "var(--text-primary)",
                                      borderColor: "var(--border-color)",
                                      cursor: isEditable ? "pointer" : "not-allowed",
                                    }}
                                    value={val}
                                    onChange={(e) => setPrepGrid({ ...prepGrid, [key]: e.target.value })}
                                    disabled={!isEditable}
                                  >
                                    <option value="" style={{ background: "#1e293b", color: "#ffffff" }}>— Unassigned —</option>
                                    {prepCadreStaff.map((staff: any) => (
                                      <option key={staff.id} value={staff.id} style={{ background: "#1e293b", color: "#ffffff" }}>
                                        {staff.firstName} {staff.lastName}
                                      </option>
                                    ))}
                                  </SearchableSelect>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></div>
                </div>

                {/* Submit Actions */}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20 }}>
                  <button className="btn btn-secondary" onClick={() => setShowPrepareModal(false)}>
                    Cancel
                  </button>
                  <button 
                    className="btn btn-primary" 
                    onClick={() => saveRosterMutation.mutate()} 
                    disabled={saveRosterMutation.isPending}
                  >
                    {saveRosterMutation.isPending ? "Saving Roster..." : "💾 Save & Publish Duty Roster"}
                  </button>
                </div>

              </div>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
