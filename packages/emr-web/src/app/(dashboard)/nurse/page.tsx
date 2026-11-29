"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import { format } from "date-fns";
import { NursePrescribeModal } from "@/components/NursePrescribeModal";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useSessionState } from "@/hooks/useSessionState";

interface Visit {
  id: string;
  queueNumber: number;
  status: string;
  visitDate: string;
  type?: string;
  vitalSigns: any;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; phone: string };
  doctor?: { id: string; firstName?: string; lastName?: string; name?: string };
  doctorId?: string | null;
}

export default function NursePage() {
  const qc = useQueryClient();
  const today = new Date().toISOString().split("T")[0];
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [prescribeTarget, setPrescribeTarget] = useState<{ visitId: string; patientId: string } | null>(null);
  const [selectedDoctors, setSelectedDoctors] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useSessionState<"TRIAGE" | "VITALS">("activeTab", "TRIAGE");
  
  const { data: vData, refetch } = useQuery({
    queryKey: ["nurse-queue"],
    queryFn: () => api.get(`/visits?date=${today}`).then((r) => r.data),
    refetchInterval: 15_000,
  });

  const { data: usersData } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });
  const rawUsers = Array.isArray(usersData) ? usersData : (usersData?.data || []);
  const doctors = rawUsers.filter((u: any) => u.role === "DOCTOR");

  const updateDoctorMutation = useMutation({
    mutationFn: ({ visitId, doctorId }: { visitId: string, doctorId: string }) => api.patch(`/visits/${visitId}`, { doctorId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["nurse-queue"] });
      toast.success("Doctor reassigned successfully");
    },
    onError: () => toast.error("Failed to reassign doctor")
  });

  const { data: apptsData } = useQuery({
    queryKey: ["nurse-appointments-today"],
    queryFn: () => {
      const today = new Date();
      const start = new Date(today.setHours(0,0,0,0)).toISOString();
      const end = new Date(today.setHours(23,59,59,999)).toISOString();
      return api.get(`/appointments?start=${start}&end=${end}`).then((r) => r.data);
    }
  });

  const appts = apptsData?.data || [];
  const getApptScheduler = (patientId: string) => {
    const appt = appts.find((a: any) => a.patientId === patientId);
    if (!appt || !appt.notes) return null;
    const match = appt.notes.match(/\[SCHEDULER_NAME:(.*?)\]/);
    return match ? match[1] : (appt.doctor ? `Dr. ${appt.doctor.lastName}` : null);
  };

  const visits: Visit[] = vData || [];

  useWebSocket({ [NotificationType.QUEUE_UPDATE]: () => refetch() });

  const filteredVisits = visits.filter(v => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const name = `${v.patient.firstName} ${v.patient.lastName}`.toLowerCase();
    return name.includes(q) || v.patient.hospitalNumber.toLowerCase().includes(q);
  });

  // Only show patients that are still in the nurse's domain:
  // - WAITING_TRIAGE (needs vitals) or WAITING_DOCTOR (vitals done, waiting for doctor)
  // Patients that are WITH_DOCTOR, COMPLETED, or CANCELLED are excluded
  const activeNurseVisits = filteredVisits.filter(v =>
    v.status === "WAITING_TRIAGE" || v.status === "WAITING_DOCTOR"
  );

  const triageQueue = activeNurseVisits.filter((v) => v.status === "WAITING_TRIAGE" && !v.vitalSigns);
  const vitalsRecorded = activeNurseVisits.filter((v) => v.vitalSigns && v.status === "WAITING_DOCTOR");

  const calcAge = (dob: string | null) => {
    if (!dob) return "—";
    const y = new Date().getFullYear() - new Date(dob).getFullYear();
    return `${y}y`;
  };

  const getVitalsOverdueInfo = (v: Visit) => {
    const plan = (v as any).encounter?.managementPlan || "";
    const match = plan.match(/\[VITALS_FREQ:(15m|30m|1h|2h|4h|6h|8h|12h|24h)\]/);
    if (!match) return null;

    const freqCode = match[1];
    let freqMinutes = 24 * 60;
    if (freqCode === "15m") freqMinutes = 15;
    else if (freqCode === "30m") freqMinutes = 30;
    else if (freqCode.endsWith("h")) freqMinutes = parseInt(freqCode) * 60;

    const lastVitalsTime = v.vitalSigns?.updatedAt || v.vitalSigns?.createdAt || v.visitDate;
    const elapsedMinutes = Math.floor((Date.now() - new Date(lastVitalsTime).getTime()) / (1000 * 60));

    const isOverdue = elapsedMinutes > freqMinutes || !v.vitalSigns;

    return {
      freqCode,
      freqLabel: freqCode,
      elapsedMinutes,
      isOverdue,
      timeAgoStr: elapsedMinutes < 60 ? `${elapsedMinutes}m ago` : `${Math.floor(elapsedMinutes / 60)}h ago`
    };
  };

  return (
    <>
      <TopBar title="Nurse Station" subtitle="Vitals recording & triage queue" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
        <div style={{ display: "flex", gap: 16, marginBottom: 16 }}>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Search patient by name or ID..." 
            value={searchQuery} 
            onChange={(e) => setSearchQuery(e.target.value)} 
            style={{ flex: 1, maxWidth: 400 }}
          />
        </div>

        {/* Stats */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 12 }}>
          {[
            { label: "Pending Triage", value: triageQueue.length, icon: "⏳", color: "var(--amber-400)" },
            { label: "Vitals Recorded", value: vitalsRecorded.length, icon: "✅", color: "var(--green-400)" },
            { label: "With Doctor", value: visits.filter(v => v.status === "WITH_DOCTOR").length, icon: "🩺", color: "var(--teal-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: "1.1rem" }}>{s.icon}</span>
                <span style={{ fontSize: "1.6rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>{s.label}</div>
            </div>
          ))}
        </div>
        </div>

        <div className="glass animate-fade-up" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          {/* Navigation Tabs */}
          <div style={{ display: "flex", flexShrink: 0, borderBottom: "1px solid var(--border-color)", padding: "0 24px", background: "rgba(255,255,255,0.01)" }}>
            {[
              { id: "TRIAGE", label: "⏳ Pending Vitals", count: triageQueue.length },
              { id: "VITALS", label: "✅ Vitals Recorded", count: vitalsRecorded.length },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                style={{
                  background: "transparent",
                  border: "none",
                  padding: "16px 20px",
                  color: activeTab === tab.id ? "var(--teal-400)" : "var(--text-muted)",
                  fontWeight: activeTab === tab.id ? 700 : 400,
                  borderBottom: activeTab === tab.id ? "3px solid var(--teal-400)" : "3px solid transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span>{tab.label}</span>
                <span className="badge badge-slate" style={{ fontSize: "0.75rem" }}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="table-scroll-container" style={{ border: "none", borderRadius: 0 }}>
          {activeTab === "TRIAGE" && (
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {triageQueue.length === 0 && (
              <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "32px 0" }}>
                🎉 All patients have been triaged
              </div>
            )}
            {triageQueue.map((v) => (
              <div key={v.id} className="queue-item">
                <div className="queue-number">{v.queueNumber}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{v.patient.firstName} {v.patient.lastName}<DebtBadge patientId={v.patient.id} /></div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    {v.patient.hospitalNumber} • {calcAge(v.patient.dob)} • {v.patient.phone}
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", marginTop: 4 }}>
                    🕒 Arrived: {format(new Date(v.visitDate), "PPP p")}
                  </div>
                  {getApptScheduler(v.patient.id) && (
                    <div style={{ fontSize: "0.75rem", color: "var(--amber-400)", marginTop: 4, fontWeight: 500 }}>
                      🗓 Scheduled By: {getApptScheduler(v.patient.id)}
                    </div>
                  )}
                  {(v.type === "MEDICAL_REPORT" || v.type === "DEATH_CERTIFICATE") && (
                    <div style={{ marginTop: 6 }}>
                      <span className="badge badge-teal" style={{ fontSize: "0.72rem", padding: "3px 8px" }}>
                        📄 {v.type === "DEATH_CERTIFICATE" ? "Death Certificate" : "Medical Report"} (Vitals Optional)
                      </span>
                    </div>
                  )}
                  {(() => {
                    if (v.type === "MEDICAL_REPORT" || v.type === "DEATH_CERTIFICATE") return null;
                    const info = getVitalsOverdueInfo(v);
                    if (!info) return null;
                    return (
                      <div style={{ marginTop: 6 }}>
                        <span className={`badge ${info.isOverdue ? "badge-red" : "badge-amber"}`} style={{ fontSize: "0.72rem", padding: "3px 8px" }}>
                          {info.isOverdue ? "⚠️ OVERDUE VITALS" : "⏱️ Vitals Scheduled"} (Freq: {info.freqLabel} • Last: {info.timeAgoStr})
                        </span>
                      </div>
                    );
                  })()}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {(v.type === "MEDICAL_REPORT" || v.type === "DEATH_CERTIFICATE") && (
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <SearchableSelect 
                        className="form-control" 
                        style={{ padding: "4px 8px", fontSize: "0.85rem", height: "auto", minWidth: 140 }}
                        value={selectedDoctors[v.id] || ""}
                        onChange={(e) => setSelectedDoctors(prev => ({ ...prev, [v.id]: e.target.value }))}
                      >
                        <option value="">Assign Doctor...</option>
                        {doctors.map((d: any) => (
                          <option key={d.id} value={d.id}>Dr. {d.firstName} {d.lastName}</option>
                        ))}
                      </SearchableSelect>
                      <button
                        onClick={async () => {
                          const docId = selectedDoctors[v.id];
                          if (!docId) return alert("Please select a doctor to assign.");
                          try {
                            await api.patch(`/visits/${v.id}`, { status: "WAITING_DOCTOR", doctorId: docId });
                            qc.invalidateQueries({ queryKey: ["active-nurse-visits"] });
                            toast.success("Application forwarded to doctor");
                          } catch (err: any) {
                            alert("Failed to forward visit to doctor");
                          }
                        }}
                        className="btn btn-secondary btn-sm"
                        style={{ color: "var(--teal-400)", borderColor: "var(--teal-500)", whiteSpace: "nowrap" }}
                      >
                        Forward →
                      </button>
                    </div>
                  )}
                  <button onClick={() => setPrescribeTarget({ visitId: v.id, patientId: v.patient.id })} className="btn btn-secondary btn-sm" style={{ padding: "0 12px" }}>
                    💊 Prescribe
                  </button>
                  <Link href={`/nurse/vitals/${v.id}`} className="btn btn-primary btn-sm">
                    💉 Record Vitals
                  </Link>
                </div>
              </div>
            ))}
          </div>
          )}

          {activeTab === "VITALS" && (
            <table className="emr-table">
              <thead>
                <tr><th>#</th><th>Patient</th><th>BP</th><th>Pulse</th><th>Temp</th><th>SpO₂</th><th>Recorded At</th><th>Assigned Doctor</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {vitalsRecorded.map((v) => (
                  <tr key={v.id}>
                    <td><div className="queue-number" style={{ width: 28, height: 28, fontSize: "0.75rem" }}>{v.queueNumber}</div></td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{v.patient.firstName} {v.patient.lastName}<DebtBadge patientId={v.patient.id} /></div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{v.patient.hospitalNumber}</div>
                      {(() => {
                        const info = getVitalsOverdueInfo(v);
                        if (!info) return null;
                        return (
                          <div style={{ marginTop: 4 }}>
                            <span className={`badge ${info.isOverdue ? "badge-red" : "badge-teal"}`} style={{ fontSize: "0.68rem", padding: "2px 6px" }}>
                              {info.isOverdue ? "⚠️ Overdue" : "✅ On Schedule"} ({info.freqLabel} • {info.timeAgoStr})
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td>{v.vitalSigns?.bloodPressureSystolic}/{v.vitalSigns?.bloodPressureDiastolic} mmHg</td>
                    <td>{v.vitalSigns?.pulseRate ?? "—"} bpm</td>
                    <td>{v.vitalSigns?.temperature ?? "—"} °C</td>
                    <td>{v.vitalSigns?.spo2 ?? "—"}%</td>
                    <td style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                      {v.vitalSigns?.recordedAt
                        ? new Date(v.vitalSigns.recordedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })
                        : "—"}
                    </td>
                    <td>
                      <SearchableSelect
                        className="form-control" 
                        value={v.doctor?.id || v.doctorId || ""} 
                        onChange={(e) => updateDoctorMutation.mutate({ visitId: v.id, doctorId: e.target.value })}
                        disabled={updateDoctorMutation.isPending}
                        style={{ padding: "4px 8px", fontSize: "0.8rem", width: 140 }}
                      >
                        <option value="">Unassigned</option>
                        {doctors.map((d: any) => (
                          <option key={d.id} value={d.id}>Dr. {d.firstName ? `${d.firstName} ${d.lastName}` : d.lastName}</option>
                        ))}
                      </SearchableSelect>
                    </td>
                    <td><span style={{ color: "var(--teal-400)", fontSize: "0.8rem", fontWeight: 600 }}>● {v.status.replace(/_/g, " ")}</span></td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Link href={`/nurse/vitals/${v.id}`} className="btn btn-secondary btn-sm" style={{ padding: "2px 8px", fontSize: "0.75rem" }}>
                          ✏️ Edit Vitals
                        </Link>
                        <button onClick={() => setPrescribeTarget({ visitId: v.id, patientId: v.patient.id })} className="btn btn-secondary btn-sm" style={{ padding: "2px 8px", fontSize: "0.75rem" }}>
                          💊 Prescribe
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          </div>
        </div>
      </div>

      {prescribeTarget && (
        <NursePrescribeModal
          visitId={prescribeTarget.visitId}
          patientId={prescribeTarget.patientId}
          onClose={() => setPrescribeTarget(null)}
          onSuccess={() => {
            setPrescribeTarget(null);
            alert("Prescription added successfully!");
          }}
        />
      )}
    </>
  );
}
