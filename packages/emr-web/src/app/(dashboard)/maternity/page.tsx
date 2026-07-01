"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { PregnancyProfileDto } from "@emr/shared";

interface ProfileWithPatient extends PregnancyProfileDto {
  patient: {
    firstName: string;
    lastName: string;
    hospitalNumber: string;
    phone: string | null;
  };
  antenatalVisits: any[];
}

export default function MaternityDashboardPage() {
  const { data: profiles = [], isLoading } = useQuery<ProfileWithPatient[]>({
    queryKey: ["maternity-active"],
    queryFn: () => api.get("/maternity/active").then((r) => r.data),
  });

  return (
    <>
      <TopBar title="Maternity Clinic" subtitle="Manage Antenatal, Intrapartum, and Postpartum records" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Active ANC Patients</div>
              <div className="section-subtitle">Patients currently enrolled in the Maternity program</div>
            </div>
            <div>
              {/* Optional: Add button to link a new ANC patient from the Master Index */}
              <Link href="/doctor/patients" className="btn btn-secondary">
                Search Patient Index
              </Link>
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Hospital No.</th>
                  <th>Patient Name</th>
                  <th>GPAL</th>
                  <th>EDD</th>
                  <th>Last Visit</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Loading ANC patients...</td></tr>
                )}
                {!isLoading && profiles.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No active maternity profiles found.</td></tr>
                )}
                {profiles.map((p) => {
                  const lastVisit = p.antenatalVisits?.[0];
                  return (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{p.patient.hospitalNumber}</td>
                      <td style={{ fontWeight: 600 }}>{p.patient.firstName} {p.patient.lastName}</td>
                      <td>
                        <span style={{ padding: "4px 8px", background: "rgba(255,255,255,0.05)", borderRadius: 6, fontSize: "0.85rem" }}>
                          G{p.gravida} P{p.para}
                        </span>
                      </td>
                      <td>
                        {p.edd ? new Date(p.edd).toLocaleDateString() : <span style={{ color: "var(--text-muted)" }}>Not Set</span>}
                      </td>
                      <td>
                        {lastVisit ? new Date(lastVisit.date).toLocaleDateString() : <span style={{ color: "var(--text-muted)" }}>No visits</span>}
                      </td>
                      <td>
                        <span className="status-badge status-active">{p.status}</span>
                      </td>
                      <td>
                        <Link href={`/maternity/${p.patientId}`} className="btn btn-primary btn-sm">
                          Open Folder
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
