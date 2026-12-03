"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType, formatAge, vitalFlags } from "@emr/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/authStore";
import { MedicalReportModal } from "./certificates/components/MedicalReportModal";
import { DeathCertificateModal } from "./certificates/components/DeathCertificateModal";
import { callPatient } from "@/lib/callPatient";

interface Visit {
  id: string;
  queueNumber: number;
  status: string;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; dobEstimated?: boolean; gender: string };
  vitalSigns: any;
  type?: string;
  notes?: string | null;
  encounter?: { id: string; status: string; doctorId: string; type: string };
}

// Recovers the date/time/cause of death the applicant already captured — see
// certificatesController.ts's apply-death-cert, which always appends this tag
// as the last thing in `notes` (mirrors doctor/queue's identical helper).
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

interface Investigation {
  id: string;
  status: string;
  result: string | null;
  resultedAt: string | null;
  service: { name: string };
  encounter: { status: string; visitId: string | null; patient: { id: string; firstName: string; lastName: string; hospitalNumber: string } };
}

export default function DoctorPage() {
  const { user } = useAuthStore();
  const router = useRouter();
  const today = new Date().toISOString().split("T")[0];
  const [reportTarget, setReportTarget] = useState<Visit | null>(null);
  const [deathCertTarget, setDeathCertTarget] = useState<Visit | null>(null);

  // Fetches every one of today's visits assigned to this doctor (not just
  // WAITING_DOCTOR) and filters client-side, same as /doctor/queue — a visit
  // that's WITH_DOCTOR with a still-DRAFT encounter (a paused consultation)
  // must keep showing here so it can be resumed, not silently disappear.
  const { data: visits = [], refetch: refetchQueue } = useQuery<Visit[]>({
    queryKey: ["doctor-queue", today, user?.id],
    queryFn: () => api.get(`/visits?date=${today}&doctorId=${user?.id}`).then((r) => r.data),
    refetchInterval: 20_000,
    enabled: !!user,
  });

  const myQueue = visits.filter((v) => v.status === "WAITING_DOCTOR" || (v.status === "WITH_DOCTOR" && (!v.encounter || v.encounter.status === "DRAFT")));

  const { data: pendingResults = [], refetch: refetchResults } = useQuery<Investigation[]>({
    queryKey: ["pending-results", user?.id],
    queryFn: () => api.get(`/investigations?status=COMPLETED&orderedById=${user?.id}&limit=10`).then((r) => r.data.slice(0, 10)),
    refetchInterval: 30_000,
    enabled: !!user,
  });

  const { data: recentEncounters = [], refetch: refetchRecent } = useQuery({
    queryKey: ["doctor-recent-encounters"],
    queryFn: () => api.get("/encounters/recent/doctor").then((r) => r.data),
    refetchInterval: 20_000,
    enabled: !!user,
  });

  useWebSocket({
    [NotificationType.QUEUE_UPDATE]: () => {
      refetchQueue();
      refetchRecent();
    },
    [NotificationType.RESULT_AVAILABLE]: () => refetchResults(),
  });

  const calcAge = (dob: string | null, estimated?: boolean) => formatAge(dob, { estimated });

  // Red when any reading is outside the normal range for the patient's age.
  const vitalColor = (v: any, dob?: string | null) => {
    if (!v) return "var(--text-muted)";
    const f = vitalFlags(v, dob);
    if (f.bloodPressureSystolic || f.pulseRate || f.spo2) return "var(--red-400)";
    return "var(--green-400)";
  };

  // Marks the visit WITH_DOCTOR before navigating — matches /doctor/queue's
  // startConsultation; encounter/new itself never makes this transition.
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
      <TopBar title="Doctor's Workstation" subtitle={`Dr. ${(user?.firstName ? user.firstName + ' ' + user.lastName : '')} — Today's Queue`} />
      <div className="page-content">
        <div className="max-lg:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 20 }}>

          {/* Main Queue */}
          <div>
            <div className="glass animate-fade-up" style={{ marginBottom: 16 }}>
              <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <div className="section-title">My Patient Queue</div>
                  <div className="section-subtitle">{myQueue.length} patient{myQueue.length !== 1 ? "s" : ""} waiting</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => refetchQueue()}>↻</button>
              </div>
              <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                {myQueue.length === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                    🏖️ No patients in queue
                  </div>
                )}
                {myQueue.map((v) => (
                  <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 16, padding: "16px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", background: "rgba(255,255,255,0.02)" }}>
                    <div className="queue-number">{v.queueNumber}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: "1rem" }}>{v.patient.firstName} {v.patient.lastName}</div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {v.patient.hospitalNumber} • {calcAge(v.patient.dob, v.patient.dobEstimated)} • {v.patient.gender || "—"}
                      </div>
                      {v.vitalSigns && (
                        <div style={{ marginTop: 6, display: "flex", gap: 12, fontSize: "0.78rem" }}>
                          <span style={{ color: vitalColor(v.vitalSigns, v.patient.dob) }}>
                            ❤️ {v.vitalSigns.bloodPressureSystolic}/{v.vitalSigns.bloodPressureDiastolic}
                          </span>
                          <span style={{ color: vitalColor(v.vitalSigns, v.patient.dob) }}>
                            💓 {v.vitalSigns.pulseRate} bpm
                          </span>
                          <span>🌡️ {v.vitalSigns.temperature}°C</span>
                          {v.vitalSigns.pewsScore != null && (
                            <span style={{ fontWeight: 700, color: v.vitalSigns.pewsScore >= 5 ? "var(--red-400)" : v.vitalSigns.pewsScore >= 3 ? "var(--amber-400)" : "var(--green-400)" }}>
                              PEWS {v.vitalSigns.pewsScore}
                            </span>
                          )}
                          <span style={{ color: vitalFlags(v.vitalSigns, v.patient.dob).spo2 ? "var(--red-400)" : "inherit" }}>
                            O₂ {v.vitalSigns.spo2}%
                          </span>
                          {v.vitalSigns.painScore > 0 && (
                            <span style={{ color: v.vitalSigns.painScore >= 7 ? "var(--red-400)" : "var(--amber-400)" }}>
                              Pain: {v.vitalSigns.painScore}/10
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleCallPatient(v)}>
                        📢 Call
                      </button>
                      {v.encounter && v.encounter.status === "DRAFT" && v.encounter.doctorId === user?.id ? (
                        <Link href={`/doctor/encounter/new?visitId=${v.id}&patientId=${v.patient.id}`} className="btn btn-primary btn-sm" style={{ backgroundColor: "var(--teal-600)", borderColor: "var(--teal-600)" }}>
                          🔄 Continue Consultation
                        </Link>
                      ) : v.type === "MEDICAL_REPORT" ? (
                        <button className="btn btn-primary btn-sm" onClick={() => setReportTarget(v)}>
                          📝 Issue Medical Report
                        </button>
                      ) : v.type === "DEATH_CERTIFICATE" ? (
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ backgroundColor: "var(--red-600)", borderColor: "var(--red-600)" }}
                          onClick={() => setDeathCertTarget(v)}
                        >
                          🕊️ Issue Death Certificate
                        </button>
                      ) : (
                        <button className="btn btn-primary btn-sm" onClick={() => startConsultation(v.id, v.patient.id)}>
                          🩺 Start Consultation
                        </button>
                      )}
                      <Link href={`/doctor/patients/${v.patient.id}`} className="btn btn-secondary btn-sm">
                        👤 Profile
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recently Consulted Patients (Last 24h) */}
            <div className="glass animate-fade-up" style={{ marginTop: 20 }}>
              <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="badge badge-teal">✅ CONSULTED</span>
                  <div>
                    <div className="section-title">Recently Consulted Patients (Last 24h)</div>
                    <div className="section-subtitle">{recentEncounters.length} patient{recentEncounters.length !== 1 ? "s" : ""} consulted in the last 24 hours</div>
                  </div>
                </div>
              </div>
              <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                {recentEncounters.length === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "24px 0", fontSize: "0.875rem" }}>
                    📋 No patients consulted in the last 24 hours
                  </div>
                )}
                {recentEncounters.map((enc: any) => (
                  <div key={enc.id} style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 16px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", background: "rgba(255,255,255,0.02)" }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{enc.patient.firstName} {enc.patient.lastName}</div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {enc.patient.hospitalNumber} • {enc.consultationType || enc.type || "Outpatient"} • {enc.submittedAt ? format(new Date(enc.submittedAt), "MMM d, h:mm a") : format(new Date(enc.createdAt), "MMM d, h:mm a")}
                      </div>
                    </div>
                    <div>
                      <Link href={`/doctor/recent-history/${enc.patient.id}`} className="btn btn-secondary btn-sm" style={{ padding: "4px 12px", fontSize: "0.78rem" }}>
                        👁️ View File / History
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sidebar Panels */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

            {/* Pending Results */}
            <div className="glass animate-fade-up">
              <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-color)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="badge badge-teal">🧪 RESULTS</span>
                  <span style={{ fontWeight: 700, fontSize: "0.9rem" }}>Lab Results ({pendingResults.length})</span>
                </div>
              </div>
              <div style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                {pendingResults.length === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "20px 0", fontSize: "0.875rem" }}>No pending results</div>
                )}
                {pendingResults.slice(0, 6).map((inv) => {
                  const isDraft = inv.encounter.status === "DRAFT" && inv.encounter.visitId;
                  const href = isDraft
                    ? `/doctor/encounter/new?visitId=${inv.encounter.visitId}&patientId=${inv.encounter.patient.id}`
                    : `/doctor/patients/${inv.encounter.patient.id}`;
                  return (
                    <Link key={inv.id} href={href} style={{ padding: "10px 12px", borderRadius: "var(--radius-md)", border: "1px solid rgba(46,74,158,0.15)", background: "rgba(46,74,158,0.05)", display: "block", color: "inherit", textDecoration: "none" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                        <div style={{ fontWeight: 600, fontSize: "0.8rem" }}>{inv.service.name}</div>
                        {isDraft && <span className="badge badge-amber" style={{ fontSize: "0.65rem", flexShrink: 0 }}>Resume consult</span>}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName} • {inv.encounter.patient.hospitalNumber}
                      </div>
                      {inv.result && (
                        <div style={{ marginTop: 4, fontSize: "0.78rem", color: "var(--teal-400)", fontWeight: 500 }}>
                          ✅ {inv.result.slice(0, 80)}{inv.result.length > 80 ? "..." : ""}
                        </div>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Quick Links */}
            <div className="glass animate-fade-up" style={{ padding: 16 }}>
              <div style={{ fontWeight: 700, marginBottom: 12, fontSize: "0.875rem" }}>Quick Actions</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Link href="/doctor/appointments" className="btn btn-secondary" style={{ justifyContent: "flex-start" }}>📅 My Appointments</Link>
                <Link href="/doctor/inpatients" className="btn btn-secondary" style={{ justifyContent: "flex-start" }}>🛏️ My Inpatients</Link>
                <Link href="/doctor/results" className="btn btn-secondary" style={{ justifyContent: "flex-start" }}>🔬 All Results</Link>
              </div>
            </div>
          </div>
        </div>
      </div>

      {reportTarget && (
        <MedicalReportModal
          initialPatient={reportTarget.patient}
          onClose={() => setReportTarget(null)}
          onSuccess={async () => {
            try {
              await api.patch(`/visits/${reportTarget.id}`, { status: "COMPLETED" });
              refetchQueue();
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
              refetchQueue();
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
