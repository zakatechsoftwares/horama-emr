"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";

interface Visit {
  id: string;
  queueNumber: number;
  status: string;
  visitDate: string;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; phone: string; paymentType: string };
  doctor?: { firstName: string; lastName: string };
}

export default function ReceptionPage() {
  const today = new Date().toISOString().split("T")[0];
  const { data: visits = [], refetch } = useQuery<Visit[]>({
    queryKey: ["visits", today],
    queryFn: () => api.get(`/visits?date=${today}`).then((r) => r.data),
    refetchInterval: 30_000,
  });

  useWebSocket({ [NotificationType.QUEUE_UPDATE]: () => refetch() });

  const statusGroups = {
    waiting: visits.filter((v) => v.status === "WAITING_TRIAGE" || v.status === "WAITING_DOCTOR"),
    active: visits.filter((v) => v.status === "WITH_DOCTOR" || v.status === "WAITING_RESULTS" || v.status === "WAITING_PHARMACY"),
    payment: visits.filter((v) => v.status === "WAITING_PAYMENT"),
    done: visits.filter((v) => v.status === "COMPLETED"),
  };

  const statusColor: Record<string, string> = {
    WAITING_TRIAGE: "var(--amber-400)",
    WAITING_DOCTOR: "var(--teal-400)",
    WITH_DOCTOR: "var(--green-400)",
    WAITING_RESULTS: "var(--amber-400)",
    WAITING_PHARMACY: "var(--amber-400)",
    WAITING_PAYMENT: "var(--red-400)",
    COMPLETED: "var(--slate-400)",
  };

  const payBadge: Record<string, string> = {
    OUT_OF_POCKET: "badge-slate",
    INSURANCE: "badge-teal",
    FAMILY_DEFERRED: "badge-amber", CORPORATE_DEFERRED: "badge-amber",
  };

  return (
    <>
      <TopBar title="Reception" subtitle="Patient registration & queue management" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        {/* Stats Row */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 12 }}>
          {[
            { label: "Total Today", value: visits.length, icon: "👥", color: "var(--teal-400)" },
            { label: "Waiting", value: statusGroups.waiting.length, icon: "⏳", color: "var(--amber-400)" },
            { label: "In Progress", value: statusGroups.active.length, icon: "🔄", color: "var(--green-400)" },
            { label: "Completed", value: statusGroups.done.length, icon: "✅", color: "var(--slate-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: "1.1rem" }}>{s.icon}</span>
                <span style={{ fontSize: "1.5rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div style={{ display: "flex", gap: 12, marginBottom: 24 }}>
          <Link href="/reception/register" className="btn btn-primary">
            ➕ Register New Patient
          </Link>
          <Link href="/reception/patients" className="btn btn-secondary">
            🔍 Search Patients
          </Link>
          <Link href="/reception/appointments" className="btn btn-secondary">
            📅 Appointments Schedule
          </Link>
        </div>
        </div>

        {/* Queue Table */}
        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Today&apos;s Queue</div>
              <div className="section-subtitle">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
          </div>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Hospital No.</th>
                  <th>Patient Name</th>
                  <th>Phone</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Doctor</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visits.length === 0 && (
                  <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "40px 0" }}>No visits today yet</td></tr>
                )}
                {visits.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <div className="queue-number" style={{ width: 32, height: 32, fontSize: "0.8rem" }}>{v.queueNumber}</div>
                    </td>
                    <td style={{ fontFamily: "monospace", fontSize: "0.85rem" }}>{v.patient.hospitalNumber}</td>
                    <td>{v.patient.firstName} {v.patient.lastName}<DebtBadge patientId={v.patient.id} /></td>
                    <td style={{ color: "var(--text-muted)" }}>{v.patient.phone || "—"}</td>
                    <td><span className={`badge ${payBadge[v.patient.paymentType] || "badge-slate"}`}>{v.patient.paymentType.replace(/_/g, " ")}</span></td>
                    <td>
                      <span style={{ color: statusColor[v.status], fontWeight: 600, fontSize: "0.8rem" }}>
                        ● {v.status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>{v.doctor ? v.doctor.firstName + ' ' + v.doctor.lastName : '—'}</td>
                    <td>
                      <Link href={`/reception/patients/${v.patient.id}`} className="btn btn-secondary btn-sm">View</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>
    </>
  );
}
