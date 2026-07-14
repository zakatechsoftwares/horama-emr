"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";

interface Visit {
  id: string;
  queueNumber: number;
  status: string;
  visitDate: string;
  vitalSigns: any;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; phone: string; gender: string | null };
  encounter?: { id: string; status: string; doctorId: string; type: string };
}

export default function DoctorQueuePage() {
  const { user } = useAuthStore();
  const router = useRouter();
  const today = new Date().toISOString().split("T")[0];
  const [searchQuery, setSearchQuery] = useState("");

  const { data: visits = [], refetch } = useQuery<Visit[]>({
    queryKey: ["doctor-queue", today],
    queryFn: () => api.get(`/visits?date=${today}&doctorId=${user?.id}`).then((r) => r.data),
    refetchInterval: 15_000,
    enabled: !!user?.id,
  });

  useWebSocket({ [NotificationType.QUEUE_UPDATE]: () => refetch() });

  const myQueue = visits.filter((v) => {
    const isWaiting = v.status === "WAITING_DOCTOR" || (v.status === "WITH_DOCTOR" && v.encounter?.status === "DRAFT");
    if (!isWaiting) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const name = `${v.patient.firstName} ${v.patient.lastName}`.toLowerCase();
      return name.includes(q) || v.patient.hospitalNumber.toLowerCase().includes(q);
    }
    return true;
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

  return (
    <>
      <TopBar title="My Queue" subtitle="Patients waiting for your consultation" />
      <div className="page-content animate-fade-up">
        <div className="glass">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="badge badge-amber">⏳ WAITING</span>
              <span className="section-title" style={{ marginLeft: 4 }}>Patients to see ({myQueue.length})</span>
            </div>
            <div style={{ marginTop: 12 }}>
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
            {myQueue.length === 0 && (
              <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                <div style={{ fontSize: "2rem", marginBottom: 8 }}>☕</div>
                Your queue is currently empty.
              </div>
            )}
            
            {myQueue.map((v) => (
              <div key={v.id} className="queue-item" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: 16, background: "var(--bg-card)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <div className="queue-number" style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(26,94,140,0.1)", color: "var(--teal-400)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "1.1rem" }}>
                    {v.queueNumber}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>{v.patient.firstName} {v.patient.lastName}</div>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 2 }}>
                      {v.patient.hospitalNumber} • {v.patient.gender} • {calcAge(v.patient.dob)}
                    </div>
                  </div>
                </div>
                
                <div style={{ display: "flex", gap: 12 }}>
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
          </div>
        </div>
      </div>
    </>
  );
}
