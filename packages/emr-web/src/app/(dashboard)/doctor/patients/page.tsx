"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";
import { format } from "date-fns";

import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { useSessionState } from "@/hooks/useSessionState";

interface Patient { id: string; hospitalNumber: string; firstName: string; lastName: string;
  dob: string | null;
  gender: string | null;
  phone: string | null;
  createdAt: string;
}

export default function DoctorPatientsPage() {
  const router = useRouter();
  const { user } = useAuthStore();
  const [search, setSearch] = useSessionState("search", "");
  const [checkingIn, setCheckingIn] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["doctor-patients", search],
    queryFn: () => api.get(`/patients?q=${search}&clinicalOnly=true`).then((r) => r.data),
    placeholderData: (prev) => prev,
  });

  const { data: visitsData, refetch: refetchVisits } = useQuery({
    queryKey: ["doctor-queue-active"],
    queryFn: () => api.get(`/visits?doctorId=${user?.id}`).then((r) => r.data),
    enabled: !!user?.id,
    refetchInterval: 15_000,
  });

  useWebSocket({ [NotificationType.QUEUE_UPDATE]: () => refetchVisits() });
  
  const activeVisits = (visitsData || []).filter((v: any) =>
    v.status === "WAITING_DOCTOR" || (v.status === "WITH_DOCTOR" && (!v.encounter || v.encounter.status === "DRAFT"))
  );

  const handleAction = async (patientId: string, activeVisitId?: string) => {
    if (activeVisitId) {
      router.push(`/doctor/encounter/new?patientId=${patientId}&visitId=${activeVisitId}`);
      return;
    }
    
    setCheckingIn(patientId);
    try {
      const res = await api.post("/visits", {
        patientId,
        doctorId: user?.id,
        status: "WITH_DOCTOR"
      });
      const visit = res.data;
      router.push(`/doctor/encounter/new?patientId=${patientId}&visitId=${visit.id}`);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to start encounter");
    } finally {
      setCheckingIn(null);
    }
  };

  const patients: Patient[] = data?.data || [];

  return (
    <>
      <TopBar title="Active Patients" subtitle="Search clinical patients currently in the hospital" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div className="sticky-toolbar" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0" }}>
            <div>
              <div className="section-title">Active Patients</div>
              <div className="section-subtitle">Find patients by name or hospital number</div>
            </div>
            <div>
              <input
                type="text"
                className="form-control"
                placeholder="Search patients..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 250 }}
              />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Hospital No.</th>
                  <th>Patient Name</th>
                  <th>Gender & Age</th>
                  <th>Contact</th>
                  <th>Arrival Time</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && patients.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0" }}>Loading patients...</td></tr>
                )}
                {!isLoading && patients.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No patients found.</td></tr>
                )}
                {patients.map((p) => {
                  let ageStr = "Unknown";
                  if (p.dob) {
                    const diff = Date.now() - new Date(p.dob).getTime();
                    const age = new Date(diff).getUTCFullYear() - 1970;
                    ageStr = `${age} yrs`;
                  }

                  const activeVisit = activeVisits.find((v: any) => 
                    v.patient?.id === p.id && 
                    (v.status === "WAITING_DOCTOR" || (v.status === "WITH_DOCTOR" && (!v.encounter || v.encounter.status === "DRAFT")))
                  );
                  const isContinuing = !!activeVisit;
                  
                  return (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{p.hospitalNumber}</td>
                      <td style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}<DebtBadge patientId={p.id} /></td>
                      <td>
                        <span style={{ textTransform: "capitalize" }}>{p.gender?.toLowerCase() || "—"}</span>
                        <span style={{ color: "var(--text-muted)", marginLeft: 6 }}>({ageStr})</span>
                      </td>
                      <td style={{ color: "var(--text-muted)" }}>{p.phone || "—"}</td>
                      <td style={{ color: activeVisit ? "var(--teal-400)" : "var(--text-muted)", fontSize: "0.8rem" }}>
                        {activeVisit ? format(new Date(activeVisit.visitDate || activeVisit.createdAt), "PPP p") : new Date(p.createdAt).toLocaleDateString()}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 8 }}>
                          <Link href={`/doctor/patients/${p.id}`} className="btn btn-secondary btn-sm">
                            View Profile
                          </Link>
                          <button
                            onClick={() => handleAction(p.id, activeVisit?.id)}
                            className="btn btn-primary btn-sm"
                            disabled={checkingIn === p.id}
                          >
                            {checkingIn === p.id ? "Starting..." : isContinuing ? "Continue Consultation" : "Start Consultation"}
                          </button>
                        </div>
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
