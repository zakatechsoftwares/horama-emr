"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";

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

export default function BookNewAncPatientPage() {
  const [search, setSearch] = useState("");

  // 1. Fetch active ANC bookings to exclude already-booked patients
  const { data: activeBookings = [] } = useQuery({
    queryKey: ["anc-active-bookings"],
    queryFn: () => api.get("/maternity/bookings/active").then((r) => r.data),
  });

  const bookedPatientIds = new Set(activeBookings.map((b: any) => b.patientId));

  // 2. Fetch patient index
  const { data: patientsData, isLoading } = useQuery({
    queryKey: ["doctor-maternity-patients-search", search],
    queryFn: () => api.get(`/patients?q=${search}&limit=50`).then((r) => r.data),
  });

  const rawPatients: Patient[] = Array.isArray(patientsData)
    ? patientsData
    : (patientsData?.data || patientsData?.patients || []);

  // Filter out patients already booked for ANC
  const availablePatients = rawPatients.filter((p) => !bookedPatientIds.has(p.id));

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
              <div className="section-title">Patient Search Index</div>
              <div className="section-subtitle">
                Select an unbooked female patient to begin ANC Registration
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
                      Searching patient index...
                    </td>
                  </tr>
                )}
                {!isLoading && availablePatients.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      {search ? "🔍 No unbooked patients match your search query." : "No available patients found."}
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
