"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import Link from "next/link";
import { useSessionState } from "@/hooks/useSessionState";

interface Patient {
  id: string;
  hospitalNumber: string;
  firstName: string;
  lastName: string;
  dob: string | null;
  gender: string | null;
  phone: string | null;
  createdAt: string;
}

interface Visit {
  id: string;
  doctorId: string | null;
  patient: Patient;
}

export default function BookNewAncPatientPage() {
  const { user } = useAuthStore();
  const [search, setSearch] = useSessionState("search", "");
  const today = new Date().toISOString().split("T")[0];

  // 1. Fetch active ANC bookings to exclude already-booked patients
  const { data: activeBookings = [] } = useQuery({
    queryKey: ["anc-active-bookings"],
    queryFn: () => api.get("/maternity/bookings/active").then((r) => r.data),
  });

  const bookedPatientIds = new Set(activeBookings.map((b: any) => b.patientId));

  // 2. Fetch today's visits assigned to this doctor
  const { data: visits = [], isLoading } = useQuery<Visit[]>({
    queryKey: ["doctor-maternity-assigned-patients", today, user?.id],
    queryFn: () => api.get(`/visits?date=${today}&doctorId=${user?.id}`).then((r) => r.data),
    enabled: !!user?.id,
  });

  // De-dupe patients from today's visits actually assigned to this doctor (the
  // /visits endpoint also returns still-unassigned visits so the doctor can pick
  // them up, which we don't want here — only patients already assigned to them).
  const assignedPatients = new Map<string, Patient>();
  for (const v of visits) {
    if (v.doctorId === user?.id && v.patient) {
      assignedPatients.set(v.patient.id, v.patient);
    }
  }
  const rawPatients = Array.from(assignedPatients.values());

  // Filter out male patients (ANC booking is female-only — the backend also
  // enforces this, this just keeps them from being offered as selectable at all),
  // patients already booked for ANC, then apply the search box
  const q = search.trim().toLowerCase();
  const availablePatients = rawPatients.filter((p) => {
    if (p.gender !== "FEMALE") return false;
    if (bookedPatientIds.has(p.id)) return false;
    if (!q) return true;
    return (
      `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) ||
      p.hospitalNumber.toLowerCase().includes(q) ||
      (p.phone || "").toLowerCase().includes(q)
    );
  });

  const calcAge = (dob: string | null) => {
    if (!dob) return "—";
    const y = new Date().getFullYear() - new Date(dob).getFullYear();
    return `${y}y`;
  };

  return (
    <>
      <TopBar title="Book New ANC Patient" subtitle="Select a patient to initiate Antenatal Care (ANC) booking" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          {/* Header Bar */}
          <div
            style={{
              padding: "20px 24px",
              borderBottom: "1px solid var(--border-color)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 16
            }}
          >
            <div>
              <div className="section-title">Patients Assigned to You</div>
              <div className="section-subtitle">
                Select an unbooked patient currently assigned to you to begin ANC Registration
              </div>
            </div>
            <div>
              <Link href="/doctor/maternity" className="btn btn-secondary btn-sm">
                ← Back to Active ANC List
              </Link>
            </div>
          </div>

          {/* Search Toolbar */}
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <input
              type="text"
              className="form-control"
              placeholder="🔍 Search by patient name, hospital number, or phone number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ maxWidth: 480 }}
            />
          </div>

          {/* Patients Table */}
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Hospital No.</th>
                  <th>Patient Name</th>
                  <th>Gender / Age</th>
                  <th>Phone Number</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", padding: "48px 0" }}>
                      Loading your assigned patients...
                    </td>
                  </tr>
                )}
                {!isLoading && availablePatients.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      {search ? "🔍 No unbooked patients match your search query." : "No unbooked patients currently assigned to you today."}
                    </td>
                  </tr>
                )}
                {availablePatients.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{p.hospitalNumber}</td>
                    <td style={{ fontWeight: 600 }}>
                      {p.firstName} {p.lastName}
                    </td>
                    <td>
                      {p.gender || "—"} • {calcAge(p.dob)}
                    </td>
                    <td>{p.phone || "—"}</td>
                    <td style={{ textAlign: "right" }}>
                      <Link href={`/doctor/maternity/${p.id}`} className="btn btn-primary btn-sm">
                        📋 Start ANC Booking
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
