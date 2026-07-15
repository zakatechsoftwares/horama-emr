"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { useAuthStore } from "@/store/authStore";
import Link from "next/link";

interface Investigation {
  id: string;
  status: string;
  urgency: string;
  notes: string | null;
  result: string | null;
  createdAt: string;
  service: { name: string };
  encounter: { id: string; patient: { firstName: string; lastName: string; hospitalNumber: string }; doctor?: { firstName: string; lastName: string } };
}

export default function RadiologyQueuePage() {
  const { user } = useAuthStore();
  const [searchQuery, setSearchQuery] = useState("");

  const { data: queue = [], refetch } = useQuery<Investigation[]>({
    queryKey: ["radiology-queue"],
    queryFn: () => api.get("/investigations?status=PENDING&category=RADIOLOGY").then((r) => r.data),
    refetchInterval: 20_000,
  });

  useWebSocket({ [NotificationType.INVESTIGATION_ORDERED]: () => refetch() });

  const urgencyColor = { STAT: "badge-red", URGENT: "badge-amber", ROUTINE: "badge-slate" };

  // If the user is a DOCTOR, they should only see Ultrasound scans in their imaging queue
  let displayQueue = queue;
  if (user?.role === "DOCTOR") {
    displayQueue = queue.filter((q) => {
      const name = q.service.name.toLowerCase();
      return (
        name.includes("ultrasound") || 
        name.includes("uss") ||
        name.includes("obstetric") ||
        name.includes("abdominal") ||
        name.includes("pelvic") ||
        name.includes("abdominopelvic")
      );
    });
  }

  displayQueue = displayQueue.filter((inv) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const name = `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`.toLowerCase();
    return name.includes(q) || inv.encounter.patient.hospitalNumber.toLowerCase().includes(q) || inv.service.name.toLowerCase().includes(q);
  });

  return (
    <>
      <TopBar title="Radiology" subtitle="Imaging queue & report entry" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, marginBottom: 16 }}>
            {[
              { label: "Pending Scans", value: displayQueue.length, icon: "🩻", color: "var(--amber-400)" },
              { label: "STAT", value: displayQueue.filter((q) => q.urgency === "STAT").length, icon: "🚨", color: "var(--red-400)" },
              { label: "Urgent", value: displayQueue.filter((q) => q.urgency === "URGENT").length, icon: "⚡", color: "var(--amber-400)" },
            ].map((s) => (
              <div key={s.label} className="glass stat-card animate-fade-up">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                  <span style={{ fontSize: "2.25rem", fontWeight: 800, color: s.color }}>{s.value}</span>
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
            <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div className="section-title">Imaging Queue ({displayQueue.length})</div>
                <div className="section-subtitle">STAT → Urgent → Routine order</div>
              </div>
              <div style={{ display: "flex", gap: 16 }}>
                <input 
                  type="text" 
                  className="form-control" 
                  placeholder="Search scan, patient name or ID..." 
                  value={searchQuery} 
                  onChange={(e) => setSearchQuery(e.target.value)} 
                  style={{ width: 250 }}
                />
                <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻</button>
              </div>
            </div>
              <table className="emr-table">
                <thead>
                  <tr><th>Scan</th><th>Patient</th><th>Requesting Doctor</th><th>Urgency</th><th>Time</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {displayQueue.length === 0 && (
                    <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>🎉 Radiology queue is clear</td></tr>
                  )}
                  {displayQueue.map((inv) => (
                  <tr key={inv.id}>
                    <td>{inv.service.name}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.encounter.patient.hospitalNumber}</div>
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>{inv.encounter?.doctor ? inv.encounter.doctor.firstName + ' ' + inv.encounter.doctor.lastName : '—'}</td>
                    <td><span className={`badge ${urgencyColor[inv.urgency as keyof typeof urgencyColor] || "badge-slate"}`}>{inv.urgency}</span></td>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{new Date(inv.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td>
                    <td><Link href={`/radiology/result/${inv.id}`} className="btn btn-primary btn-sm">📝 Enter Report</Link></td>
                  </tr>
                ))}
                </tbody>
              </table>
          </div>
      </div>
    </>
  );
}
