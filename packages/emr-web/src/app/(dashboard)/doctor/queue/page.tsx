"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import { useAuthStore } from "@/store/authStore";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { format } from "date-fns";
import { MedicalReportModal } from "../certificates/components/MedicalReportModal";
import { DeathCertificateModal } from "../certificates/components/DeathCertificateModal";
import { callPatient } from "@/lib/callPatient";
import { useSessionState } from "@/hooks/useSessionState";

interface Visit {
  id: string;
  queueNumber: number;
  status: string;
  visitDate: string;
  vitalSigns: any;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; phone: string; gender: string | null };
  type?: string;
  notes?: string | null;
  encounter?: { id: string; status: string; doctorId: string; type: string };
}

// Recovers the date/time/cause of death the applicant (e.g. reception, from the
// mortality register) already captured — see certificatesController.ts's
// apply-death-cert, which always appends this tag as the last thing in `notes`.
function parseDeathInfo(notes: string | null | undefined): { dateOfDeath?: string; timeOfDeath?: string; immediateCause?: string } | null {
  if (!notes) return null;
  const marker = "[DEATH_INFO]";
  const idx = notes.indexOf(marker);
  if (idx === -1) return null;
  try {
    return JSON.parse(notes.slice(idx + marker.length).trim());
  } catch {
    return null;
  }
}

export default function DoctorQueuePage() {
  const { user } = useAuthStore();
  const router = useRouter();
  const today = new Date().toISOString().split("T")[0];
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [activeTab, setActiveTab] = useSessionState<"WAITING" | "RECENT">("activeTab", "WAITING");
  const [reportTarget, setReportTarget] = useState<any>(null);
  const [deathCertTarget, setDeathCertTarget] = useState<any>(null);

  const { data: visits = [], refetch } = useQuery<Visit[]>({
    queryKey: ["doctor-queue", today],
    queryFn: () => api.get(`/visits?date=${today}&doctorId=${user?.id}`).then((r) => r.data),
    refetchInterval: 15_000,
    enabled: !!user?.id,
  });

  const { data: recentEncounters = [], refetch: refetchRecent } = useQuery({
    queryKey: ["doctor-recent-encounters"],
    queryFn: () => api.get("/encounters/recent/doctor").then((r) => r.data),
    refetchInterval: 20_000,
    enabled: !!user?.id,
  });

  useWebSocket({
    [NotificationType.QUEUE_UPDATE]: () => {
      refetch();
      refetchRecent();
    }
  });

  const myQueue = visits.filter((v) => {
    const isWaiting = v.status === "WAITING_DOCTOR" || (v.status === "WITH_DOCTOR" && (!v.encounter || v.encounter.status === "DRAFT"));
    if (!isWaiting) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const name = `${v.patient.firstName} ${v.patient.lastName}`.toLowerCase();
      return name.includes(q) || v.patient.hospitalNumber.toLowerCase().includes(q);
    }
    return true;
  });

  const filteredRecent = recentEncounters.filter((enc: any) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const name = `${enc.patient.firstName} ${enc.patient.lastName}`.toLowerCase();
    return name.includes(q) || enc.patient.hospitalNumber.toLowerCase().includes(q);
  });

  const calcAge = (dob: string | null) => {
    if (!dob) return "—";
    const y = new Date().getFullYear() - new Date(dob).getFullYear();
    return `${y}y`;
  };

  const startConsultation = async (visitId: string, patientId: string) => {
    try {
      await api.patch(`/visits/${visitId}`, { status: "WITH_DOCTOR" });
      router.push(`/doctor/encounter/new?patientId=${patientId}&visitId=${visitId}`);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to start consultation");
    }
  };

  const handleCallPatient = async (v: Visit) => {
    try {
      await callPatient(v.id, `${v.patient.firstName} ${v.patient.lastName}`, v.queueNumber);
      toast.success(`Calling ${v.patient.firstName} ${v.patient.lastName}`);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to call patient");
    }
  };

  return (
    <>
      <TopBar title="My Patient Queue" subtitle="Manage waiting patients and review recent consultations" />
      <div className="page-content animate-fade-up">
        <div className="glass">
          <div className="sticky-toolbar" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: 12 }}>
                <button
                  type="button"
                  className={`btn ${activeTab === "WAITING" ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setActiveTab("WAITING")}
                >
                  ⏳ Waiting Queue ({myQueue.length})
                </button>
                <button
                  type="button"
                  className={`btn ${activeTab === "RECENT" ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setActiveTab("RECENT")}
                >
                  ✅ Recently Consulted (Last 24h) ({recentEncounters.length})
                </button>
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <input 
                type="text" 
                className="form-control" 
                placeholder="Search by patient name or ID..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                style={{ maxWidth: 400 }}
              />
            </div>
          </div>
          
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {activeTab === "WAITING" ? (
              <>
                {myQueue.length === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                    <div style={{ fontSize: "2rem", marginBottom: 8 }}>☕</div>
                    Your waiting queue is currently empty.
                  </div>
                )}
                
                {myQueue.map((v) => (
                  <div key={v.id} className="queue-item" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: 16, background: "var(--bg-card)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                      <div className="queue-number" style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(26,94,140,0.1)", color: "var(--teal-400)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "1.1rem" }}>
                        {v.queueNumber}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>{v.patient.firstName} {v.patient.lastName}<DebtBadge patientId={v.patient.id} /></div>
                        <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 2 }}>
                          {v.patient.hospitalNumber} • {v.patient.gender} • {calcAge(v.patient.dob)}
                        </div>
                      </div>
                    </div>
                    
                    <div style={{ display: "flex", gap: 12 }}>
                      <button type="button" className="btn btn-secondary" onClick={() => handleCallPatient(v)}>
                        📢 Call
                      </button>
                      <Link href={`/doctor/patients/${v.patient.id}`} className="btn btn-secondary">
                        View Profile
                      </Link>
                      {v.encounter && v.encounter.status === "DRAFT" && v.encounter.doctorId === user?.id ? (
                        <Link
                          href={`/doctor/encounter/new?visitId=${v.id}&patientId=${v.patient.id}`}
                          className="btn btn-primary"
                          style={{ backgroundColor: "var(--teal-600)", borderColor: "var(--teal-600)" }}
                        >
                          🔄 Continue Consultation
                        </Link>
                      ) : v.type === "MEDICAL_REPORT" ? (
                        <button
                          className="btn btn-primary"
                          onClick={() => setReportTarget(v)}
                        >
                          📝 Issue Medical Report
                        </button>
                      ) : v.type === "DEATH_CERTIFICATE" ? (
                        <button 
                          className="btn btn-primary"
                          style={{ backgroundColor: "var(--red-600)", borderColor: "var(--red-600)" }}
                          onClick={() => setDeathCertTarget(v)}
                        >
                          🕊️ Issue Death Certificate
                        </button>
                      ) : (
                        <button 
                          className="btn btn-primary"
                          onClick={() => startConsultation(v.id, v.patient.id)}
                        >
                          🩺 Start Consultation
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </>
            ) : (
              <>
                {filteredRecent.length === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                    <div style={{ fontSize: "2rem", marginBottom: 8 }}>📋</div>
                    No patients consulted in the last 24 hours.
                  </div>
                )}
                {filteredRecent.map((enc: any) => (
                  <div key={enc.id} className="queue-item" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: 16, background: "var(--bg-card)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                      <div className="badge badge-teal" style={{ padding: "8px 12px" }}>
                        ✅ {enc.consultationType || enc.type || "Consultation"}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>{enc.patient.firstName} {enc.patient.lastName}<DebtBadge patientId={enc.patient.id} /></div>
                        <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 2 }}>
                          {enc.patient.hospitalNumber} • Submitted: {enc.submittedAt ? format(new Date(enc.submittedAt), "MMM d, yyyy h:mm a") : format(new Date(enc.createdAt), "MMM d, yyyy h:mm a")}
                        </div>
                      </div>
                    </div>
                    <div>
                      <Link href={`/doctor/recent-history/${enc.patient.id}`} className="btn btn-secondary">
                        👁️ View File / History
                      </Link>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      {reportTarget && (
        <MedicalReportModal 
          initialPatient={reportTarget.patient} 
          onClose={() => setReportTarget(null)} 
          onSuccess={async () => {
            // Mark the visit as completed since it's just a report application
            try {
              await api.patch(`/visits/${reportTarget.id}`, { status: "COMPLETED" });
              refetch();
            } catch (e) {
              console.error(e);
            }
            setReportTarget(null);
          }} 
        />
      )}

      {deathCertTarget && (
        <DeathCertificateModal
          initialPatient={deathCertTarget.patient}
          initialDateOfDeath={parseDeathInfo(deathCertTarget.notes)?.dateOfDeath || undefined}
          initialTimeOfDeath={parseDeathInfo(deathCertTarget.notes)?.timeOfDeath || undefined}
          initialImmediateCause={parseDeathInfo(deathCertTarget.notes)?.immediateCause || undefined}
          onClose={() => setDeathCertTarget(null)}
          onSuccess={async () => {
            try {
              await api.patch(`/visits/${deathCertTarget.id}`, { status: "COMPLETED" });
              refetch();
            } catch (e) {
              console.error(e);
            }
            setDeathCertTarget(null);
          }} 
        />
      )}
    </>
  );
}
