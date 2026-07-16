"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { AncBookingDto } from "@emr/shared";
import { useAuthStore } from "@/store/authStore";

interface BookingWithPatient extends AncBookingDto {
  patient: {
    firstName: string;
    lastName: string;
    hospitalNumber: string;
    phone: string | null;
  };
  followupVisits: any[];
}

export default function MaternityDashboardPage() {
  const { user } = useAuthStore();
  const { data: bookings = [], isLoading } = useQuery<BookingWithPatient[]>({
    queryKey: ["anc-active-bookings"],
    queryFn: () => api.get("/maternity/bookings/active").then((r) => r.data),
  });

  return (
    <>
      <TopBar title="Maternity Clinic" subtitle="Manage Antenatal Care (ANC) Bookings" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Active ANC Patients</div>
              <div className="section-subtitle">Patients currently booked for Antenatal Care</div>
            </div>
            <div>
              {user?.role === "DOCTOR" && (
                <Link href="/doctor/patients" className="btn btn-secondary">
                  Search Patient Index
                </Link>
              )}
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>ANC No.</th>
                  <th>Patient Details</th>
                  <th>GPAL</th>
                  <th>EGA / EDD</th>
                  <th>Last Visit</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Loading ANC bookings...</td></tr>
                )}
                {!isLoading && bookings.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No active ANC bookings found.</td></tr>
                )}
                {bookings.map((b) => {
                  const lastVisit = b.followupVisits?.[0];
                  return (
                    <tr key={b.id}>
                      <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{b.ancNumber}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{b.patient.firstName} {b.patient.lastName}</div>
                        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{b.patient.hospitalNumber}</div>
                      </td>
                      <td>
                        <span style={{ padding: "4px 8px", background: "rgba(255,255,255,0.05)", borderRadius: 6, fontSize: "0.85rem" }}>
                          G{b.gravida} P{b.para}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{b.egaAtBooking || "—"}</div>
                        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>EDD: {b.edd ? new Date(b.edd).toLocaleDateString() : "—"}</div>
                      </td>
                      <td>
                        {lastVisit ? new Date(lastVisit.visitDate).toLocaleDateString() : <span style={{ color: "var(--text-muted)" }}>No follow-ups</span>}
                      </td>
                      <td>
                        <span className="status-badge status-active">{b.status}</span>
                      </td>
                      <td>
                        <Link href={`/doctor/maternity/${b.patientId}`} className="btn btn-primary btn-sm">
                          ANC Folder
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
