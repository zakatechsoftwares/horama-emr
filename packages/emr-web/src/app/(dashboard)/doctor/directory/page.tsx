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
import { useSessionState } from "@/hooks/useSessionState";

const RECENT_ENCOUNTER_WINDOW_MS = 24 * 60 * 60 * 1000;

interface Patient { id: string; hospitalNumber: string; firstName: string; lastName: string;
  dob: string | null;
  gender: string | null;
  phone: string | null;
  createdAt: string;
  visits?: { id: string }[];
  encounters?: { submittedAt: string | null }[];
}

export default function DoctorDirectoryPage() {
  const router = useRouter();
  const { user } = useAuthStore();
  const [search, setSearch] = useSessionState("search", "");
  const [checkingIn, setCheckingIn] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["doctor-directory", search],
    queryFn: () => api.get(`/patients?q=${search}&limit=30`).then((r) => r.data),
    placeholderData: (prev) => prev,
  });

  const handleStartConsultation = async (patientId: string, activeVisitId?: string) => {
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
      <TopBar title="Patient Directory" subtitle="Search and view all registered patients" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div className="sticky-toolbar" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0" }}>
            <div>
              <div className="section-title">Global Patient Directory</div>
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
                  <th>Registered</th>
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
                  
                  const activeVisitId = p.visits?.[0]?.id;
                  const lastSubmittedAt = p.encounters?.[0]?.submittedAt;
                  const hasRecentEncounter = !!lastSubmittedAt && (Date.now() - new Date(lastSubmittedAt).getTime()) < RECENT_ENCOUNTER_WINDOW_MS;
                  const canStartConsultation = !!activeVisitId || hasRecentEncounter;

                  return (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{p.hospitalNumber}</td>
                      <td style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}<DebtBadge patientId={p.id} /></td>
                      <td>
                        <span style={{ textTransform: "capitalize" }}>{p.gender?.toLowerCase() || "—"}</span>
                        <span style={{ color: "var(--text-muted)", marginLeft: 6 }}>({ageStr})</span>
                      </td>
                      <td style={{ color: "var(--text-muted)" }}>{p.phone || "—"}</td>
                      <td style={{ color: "var(--text-muted)" }}>{new Date(p.createdAt).toLocaleDateString()}</td>
                      <td>
                        <div style={{ display: "flex", gap: 8 }}>
                          <Link href={`/doctor/directory/${p.id}`} className="btn btn-secondary btn-sm">
                            View Profile
                          </Link>
                          <button
                            onClick={() => handleStartConsultation(p.id, activeVisitId)}
                            className="btn btn-primary btn-sm"
                            disabled={!canStartConsultation || checkingIn === p.id}
                            title={canStartConsultation ? undefined : "Only available if the patient has an active visit or had a doctor encounter submitted within the last 24 hours"}
                          >
                            {checkingIn === p.id ? "Starting..." : activeVisitId ? "Continue Consultation" : "Start Consultation"}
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
