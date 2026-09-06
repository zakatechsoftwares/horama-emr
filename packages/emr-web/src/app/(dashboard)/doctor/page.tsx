"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import { format } from "date-fns";
import { useAuthStore } from "@/store/authStore";

interface Visit {
  id: string;
  queueNumber: number;
  status: string;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; gender: string };
  vitalSigns: any;
  encounter?: { id: string; status: string; doctorId: string; type: string };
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
  const today = new Date().toISOString().split("T")[0];

  const { data: myQueue = [], refetch: refetchQueue } = useQuery<Visit[]>({
    queryKey: ["doctor-queue", today, user?.id],
    queryFn: () => api.get(`/visits?date=${today}&doctorId=${user?.id}&status=WAITING_DOCTOR`).then((r) => r.data),
    refetchInterval: 20_000,
    enabled: !!user,
  });

  const { data: pendingResults = [], refetch: refetchResults } = useQuery<Investigation[]>({
    queryKey: ["pending-results", user?.id],
    queryFn: () => api.get(`/investigations?status=COMPLETED&orderedById=${user?.id}`).then((r) => r.data.slice(0, 10)),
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

  const calcAge = (dob: string | null) => {
    if (!dob) return "—";
    return `${new Date().getFullYear() - new Date(dob).getFullYear()}y`;
  };

  const vitalColor = (v: any) => {
    if (!v) return "var(--text-muted)";
    if (v.bloodPressureSystolic > 160 || v.pulseRate > 100 || v.spo2 < 95) return "var(--red-400)";
    return "var(--green-400)";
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
                        {v.patient.hospitalNumber} • {calcAge(v.patient.dob)} • {v.patient.gender || "—"}
                      </div>
                      {v.vitalSigns && (
                        <div style={{ marginTop: 6, display: "flex", gap: 12, fontSize: "0.78rem" }}>
                          <span style={{ color: vitalColor(v.vitalSigns) }}>
                            ❤️ {v.vitalSigns.bloodPressureSystolic}/{v.vitalSigns.bloodPressureDiastolic}
                          </span>
                          <span style={{ color: vitalColor(v.vitalSigns) }}>
                            💓 {v.vitalSigns.pulseRate} bpm
                          </span>
                          <span>🌡️ {v.vitalSigns.temperature}°C</span>
                          <span style={{ color: v.vitalSigns.spo2 < 95 ? "var(--red-400)" : "inherit" }}>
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
                      {v.encounter && v.encounter.status === "DRAFT" && v.encounter.doctorId === user?.id ? (
                        <Link href={`/doctor/encounter/new?visitId=${v.id}&patientId=${v.patient.id}`} className="btn btn-primary btn-sm" style={{ backgroundColor: "var(--teal-600)", borderColor: "var(--teal-600)" }}>
                          🔄 Continue Consultation
                        </Link>
                      ) : (
                        <Link href={`/doctor/encounter/new?visitId=${v.id}&patientId=${v.patient.id}`} className="btn btn-primary btn-sm">
                          📋 Consult
                        </Link>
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
    </>
  );
}
