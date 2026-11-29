"use client";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { AncBookingDto } from "@emr/shared";
import { useAuthStore } from "@/store/authStore";
import { SearchableSelect } from "@/components/SearchableSelect";
import { bloodGroupLabel } from "@/lib/bloodLabels";
import { useSessionState } from "@/hooks/useSessionState";

interface BookingWithPatient extends AncBookingDto {
  patient: {
    firstName: string;
    lastName: string;
    hospitalNumber: string;
    phone: string | null;
    gender: string | null;
    bloodGroup?: string | null;
  };
  followupVisits: any[];
}

export default function MaternityDashboardPage() {
  const { user } = useAuthStore();
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [trimesterFilter, setTrimesterFilter] = useSessionState("trimesterFilter", "ALL");
  const [parityFilter, setParityFilter] = useSessionState("parityFilter", "ALL");
  const [statusFilter, setStatusFilter] = useSessionState("statusFilter", "ACTIVE");

  const { data: bookings = [], isLoading } = useQuery<BookingWithPatient[]>({
    queryKey: ["anc-active-bookings"],
    queryFn: () => api.get("/maternity/bookings/active").then((r) => r.data),
  });

  const getEgaWeeks = (b: BookingWithPatient) => {
    if (b.edd) {
      const eddDate = new Date(b.edd);
      const today = new Date();
      const diffDays = Math.round((eddDate.getTime() - today.getTime()) / (1000 * 3600 * 24));
      const totalDays = 280 - diffDays;
      return Math.max(0, Math.floor(totalDays / 7));
    }
    if (b.lmp) {
      const lmpDate = new Date(b.lmp);
      const today = new Date();
      const diffDays = Math.round((today.getTime() - lmpDate.getTime()) / (1000 * 3600 * 24));
      return Math.max(0, Math.floor(diffDays / 7));
    }
    return null;
  };

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      // 0. Safety net — ANC booking creation is now gender-guarded server-side, but
      // this keeps any pre-existing stray non-female booking from ever displaying.
      if (b.patient.gender !== "FEMALE") return false;

      // 1. Status Filter
      if (statusFilter !== "ALL" && b.status !== statusFilter) return false;

      // 2. Parity / Gravida Filter
      if (parityFilter === "PRIMI" && Number(b.gravida) !== 1) return false;
      if (parityFilter === "MULTI" && Number(b.gravida) <= 1) return false;
      if (parityFilter === "HIGH_PARITY" && Number(b.para) < 4) return false;

      // 3. Trimester / EGA Filter
      const weeks = getEgaWeeks(b);
      if (trimesterFilter === "1ST" && (weeks === null || weeks > 13)) return false;
      if (trimesterFilter === "2ND" && (weeks === null || weeks < 14 || weeks > 27)) return false;
      if (trimesterFilter === "3RD" && (weeks === null || weeks < 28)) return false;

      // 4. Search Query (Name, ANC No, Hospital No, Phone)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const fullName = `${b.patient.firstName} ${b.patient.lastName}`.toLowerCase();
        const ancNo = (b.ancNumber || "").toLowerCase();
        const hospNo = (b.patient.hospitalNumber || "").toLowerCase();
        const phone = (b.patient.phone || "").toLowerCase();

        return fullName.includes(q) || ancNo.includes(q) || hospNo.includes(q) || phone.includes(q);
      }

      return true;
    });
  }, [bookings, searchQuery, trimesterFilter, parityFilter, statusFilter]);

  const stats = useMemo(() => {
    const totalActive = bookings.filter((b) => b.status === "ACTIVE").length;
    const primiCount = bookings.filter((b) => Number(b.gravida) === 1).length;
    const thirdTrimesterCount = bookings.filter((b) => {
      const w = getEgaWeeks(b);
      return w !== null && w >= 28;
    }).length;
    return { totalActive, primiCount, thirdTrimesterCount };
  }, [bookings]);

  const hasActiveFilters = searchQuery || trimesterFilter !== "ALL" || parityFilter !== "ALL" || statusFilter !== "ACTIVE";

  return (
    <>
      <TopBar title="Maternity Clinic" subtitle="Manage Antenatal Care (ANC) Bookings" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          {/* Header & Actions */}
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
            <div>
              <div className="section-title">Active ANC Patients</div>
              <div className="section-subtitle">
                Showing {filteredBookings.length} of {bookings.length} registered ANC patients
              </div>
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <div className="badge badge-teal" style={{ padding: "6px 12px", fontSize: "0.85rem" }}>
                🤰 {stats.totalActive} Active
              </div>
              <div className="badge badge-amber" style={{ padding: "6px 12px", fontSize: "0.85rem" }}>
                👶 {stats.thirdTrimesterCount} 3rd Trimester
              </div>
              {user?.role === "DOCTOR" && (
                <Link href="/doctor/maternity/patients" className="btn btn-primary btn-sm">
                  ➕ Book New Patient
                </Link>
              )}
            </div>
          </div>

          {/* Search & Filter Controls Toolbar */}
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(255,255,255,0.01)", display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
            {/* Search Input */}
            <div style={{ flex: 1, minWidth: 260 }}>
              <input
                type="text"
                className="form-control"
                placeholder="🔍 Search by patient name, ANC number, hospital ID, or phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {/* Trimester Filter */}
            <div style={{ width: 170 }}>
              <SearchableSelect
                className="form-control"
                value={trimesterFilter}
                onChange={(e) => setTrimesterFilter(e.target.value)}
              >
                <option value="ALL">All Trimesters</option>
                <option value="1ST">1st Trimester (0-13w)</option>
                <option value="2ND">2nd Trimester (14-27w)</option>
                <option value="3RD">3rd Trimester (28+w)</option>
              </SearchableSelect>
            </div>

            {/* Parity Filter */}
            <div style={{ width: 170 }}>
              <SearchableSelect
                className="form-control"
                value={parityFilter}
                onChange={(e) => setParityFilter(e.target.value)}
              >
                <option value="ALL">All Parities</option>
                <option value="PRIMI">Primigravida (G1)</option>
                <option value="MULTI">Multigravida (G2+)</option>
                <option value="HIGH_PARITY">Grand Multipara (P4+)</option>
              </SearchableSelect>
            </div>

            {/* Status Filter */}
            <div style={{ width: 140 }}>
              <SearchableSelect
                className="form-control"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ACTIVE">Active</option>
                <option value="DELIVERED">Delivered</option>
                <option value="CLOSED">Closed</option>
                <option value="ALL">All Statuses</option>
              </SearchableSelect>
            </div>

            {/* Reset Filters Button */}
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSearchQuery("");
                  setTrimesterFilter("ALL");
                  setParityFilter("ALL");
                  setStatusFilter("ACTIVE");
                }}
              >
                ↺ Clear Filters
              </button>
            )}
          </div>

          {/* ANC Patients Table */}
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>ANC No.</th>
                  <th>Patient Details</th>
                  <th>GPAL</th>
                  <th>EGA / EDD</th>
                  <th>Last Visit</th>
                  <th>Next Visit</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: "48px 0" }}>
                      Loading ANC bookings...
                    </td>
                  </tr>
                )}
                {!isLoading && filteredBookings.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      {hasActiveFilters
                        ? "🔍 No ANC patients match your search or filter criteria."
                        : "No active ANC bookings found."}
                    </td>
                  </tr>
                )}
                {filteredBookings.map((b) => {
                  const lastVisit = b.followupVisits?.[0];
                  const currentWeeks = getEgaWeeks(b);
                  return (
                    <tr key={b.id}>
                      <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{b.ancNumber}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <div style={{ fontWeight: 600 }}>
                            {b.patient.firstName} {b.patient.lastName}
                          </div>
                          {b.patient.bloodGroup?.endsWith("_NEGATIVE") && (
                            <span
                              title={`Rh Negative (${bloodGroupLabel(b.patient.bloodGroup)})`}
                              style={{ padding: "2px 6px", background: "rgba(239,68,68,0.1)", color: "var(--red-400)", borderRadius: 6, fontSize: "0.7rem", fontWeight: 600 }}
                            >
                              Rh- {bloodGroupLabel(b.patient.bloodGroup)}
                            </span>
                          )}
                        </div>
                        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          {b.patient.hospitalNumber} {b.patient.phone ? `• ${b.patient.phone}` : ""}
                        </div>
                      </td>
                      <td>
                        <span style={{ padding: "4px 8px", background: "rgba(255,255,255,0.05)", borderRadius: 6, fontSize: "0.85rem" }}>
                          G{b.gravida} P{b.para} A{(b as any).abortions ?? b.miscarriages ?? 0} L{b.livingChildren ?? 0}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {currentWeeks !== null ? `${currentWeeks} wks` : b.egaAtBooking || "—"}
                        </div>
                        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          EDD: {b.edd ? new Date(b.edd).toLocaleDateString() : "—"}
                        </div>
                      </td>
                      <td>
                        {lastVisit ? (
                          new Date(lastVisit.visitDate).toLocaleDateString()
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>No follow-ups</span>
                        )}
                      </td>
                      <td>
                        {lastVisit?.nextAppointmentDate ? (
                          (() => {
                            const isOverdue = new Date(lastVisit.nextAppointmentDate) < new Date(new Date().toDateString());
                            return (
                              <span style={{ color: isOverdue ? "var(--red-400)" : undefined, fontWeight: isOverdue ? 600 : undefined }}>
                                {isOverdue ? "⚠️ " : ""}{new Date(lastVisit.nextAppointmentDate).toLocaleDateString()}
                              </span>
                            );
                          })()
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-badge ${b.status === "ACTIVE" ? "status-active" : "status-completed"}`}>
                          {b.status}
                        </span>
                      </td>
                      <td>
                        <Link href={`/doctor/maternity/${b.patientId}`} className="btn btn-primary btn-sm">
                          📂 ANC Folder
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
