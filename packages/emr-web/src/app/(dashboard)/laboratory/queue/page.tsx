"use client";
import React, { useState, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { format } from "date-fns";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";

interface Investigation {
  id: string;
  status: string;
  urgency: string;
  notes: string | null;
  result: string | null;
  createdAt: string;
  isDisputed: boolean;
  reviewRequested: boolean;
  reviewedByScientist: boolean;
  service: { name: string };
  encounter: { 
    id: string; 
    patient: { id: string; firstName: string; lastName: string; hospitalNumber: string }; 
    doctor?: { firstName: string; lastName: string } 
  };
}

export default function LaboratoryPage() {
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<"pending" | "partial" | "completed" | "disputed">("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedPatients, setExpandedPatients] = useState<string[]>([]);

  const toggleExpand = (patientId: string) => {
    setExpandedPatients(prev => 
      prev.includes(patientId) ? prev.filter(p => p !== patientId) : [...prev, patientId]
    );
  };

  const statusQuery = activeTab === "pending" ? "PENDING" : activeTab === "partial" ? "PARTIAL" : "COMPLETED";
  const disputedQuery = activeTab === "disputed" ? "&isDisputed=true" : "";

  const { data: queue = [], refetch } = useQuery<Investigation[]>({
    queryKey: ["lab-queue", activeTab],
    queryFn: () => api.get(`/investigations?status=${statusQuery}&category=LABORATORY${disputedQuery}`).then((r) => r.data),
    refetchInterval: 20_000,
  });

  const alertLabStaff = useCallback((title: string, body: string) => {
    // 1. Audio Chime (Web Audio API)
    try {
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContext) {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, ctx.currentTime); // High pitch A5
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(() => osc.stop(), 400);
      }
    } catch (e) {}

    // 2. Browser Push Notification
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body });
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        Notification.requestPermission();
      }
    }
  }, []);

  useWebSocket({ 
    [NotificationType.INVESTIGATION_ORDERED]: () => {
      refetch();
      alertLabStaff("New Lab Request", "A doctor has requested a new laboratory test.");
    },
    [NotificationType.SYSTEM_MESSAGE]: (payload: any) => {
      refetch();
      if (payload?.message && typeof payload.message === "string" && payload.message.toLowerCase().includes("dispute")) {
        alertLabStaff("Result Disputed", "A doctor has disputed a laboratory result.");
      }
    }
  });

  const urgencyColor = { STAT: "badge-red", URGENT: "badge-amber", ROUTINE: "badge-slate" };

  const groupedQueue = queue.reduce((acc, inv) => {
    const pId = inv.encounter.patient.id;
    if (!acc[pId]) {
      acc[pId] = {
        patient: inv.encounter.patient,
        doctor: inv.encounter.doctor,
        urgency: inv.urgency,
        createdAt: inv.createdAt,
        investigations: []
      };
    }
    if (inv.urgency === "STAT" || (inv.urgency === "URGENT" && acc[pId].urgency !== "STAT")) {
      acc[pId].urgency = inv.urgency;
    }
    acc[pId].investigations.push(inv);
    return acc;
  }, {} as Record<string, any>);

  const groupedPatients = Object.values(groupedQueue).filter((group: any) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const name = `${group.patient.firstName} ${group.patient.lastName}`.toLowerCase();
    return name.includes(q) || group.patient.hospitalNumber.toLowerCase().includes(q);
  }).sort((a, b) => {
    if (a.urgency === "STAT" && b.urgency !== "STAT") return -1;
    if (b.urgency === "STAT" && a.urgency !== "STAT") return 1;
    if (a.urgency === "URGENT" && b.urgency === "ROUTINE") return -1;
    if (b.urgency === "URGENT" && a.urgency === "ROUTINE") return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return (
    <>
      <TopBar title="Laboratory Queue" subtitle="Manage test requests and results" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        <div style={{ display: "flex", gap: "12px", marginBottom: "16px", borderBottom: "1px solid var(--border-color)", paddingBottom: "12px" }}>
          <button 
            className={`btn ${activeTab === "pending" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("pending")}
          >
            Pending / Incomplete
          </button>
          <button 
            className={`btn ${activeTab === "partial" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("partial")}
          >
            Partially Completed
          </button>
          <button 
            className={`btn ${activeTab === "completed" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("completed")}
          >
            Completed Results
          </button>
          <button 
            className={`btn ${activeTab === "disputed" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("disputed")}
            style={{ position: "relative" }}
          >
            Disputed Results
            {activeTab !== "disputed" && queue.some(q => q.isDisputed) && (
              <span style={{ position: "absolute", top: -4, right: -4, width: 10, height: 10, background: "var(--red-500)", borderRadius: "50%" }}></span>
            )}
          </button>
        </div>

        </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">{activeTab === "pending" ? "Pending Requests" : activeTab === "partial" ? "Partial Results" : activeTab === "disputed" ? "Disputed Results" : "Completed Results"} ({groupedPatients.length} patients)</div>
              <div className="section-subtitle">Click a patient to view requested tests</div>
            </div>
            <div style={{ display: "flex", gap: 16 }}>
              <input 
                type="text" 
                className="form-control" 
                placeholder="Search patient name or ID..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                style={{ width: 250 }}
              />
              <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
            </div>
          </div>
          
            <table className="emr-table">
              <thead>
                <tr>
                  <th style={{ width: "40px" }}></th>
                  <th>Patient Name</th>
                  <th>Hospital Number</th>
                  <th>Requesting Doctor</th>
                  <th>Arrival Time</th>
                  <th>Tests Count</th>
                  <th>Highest Urgency</th>
                </tr>
              </thead>
              <tbody>
                {groupedPatients.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No records found in this queue.</td></tr>
                )}
                {groupedPatients.map((group) => {
                  const isExpanded = expandedPatients.includes(group.patient.id);
                  return (
                    <React.Fragment key={group.patient.id}>
                      <tr 
                        onClick={() => toggleExpand(group.patient.id)} 
                        style={{ cursor: "pointer", background: isExpanded ? "var(--bg-secondary)" : "transparent" }}
                      >
                        <td style={{ textAlign: "center", fontSize: "12px" }}>{isExpanded ? "▼" : "▶"}</td>
                        <td style={{ fontWeight: 600 }}>{group.patient.firstName} {group.patient.lastName}</td>
                        <td style={{ color: "var(--text-muted)" }}>{group.patient.hospitalNumber}</td>
                        <td style={{ color: "var(--text-muted)" }}>{group.doctor ? group.doctor.firstName + ' ' + group.doctor.lastName : '—'}</td>
                        <td style={{ color: "var(--teal-400)" }}>{format(new Date(group.createdAt), "PPP p")}</td>
                        <td><span className="badge badge-slate">{group.investigations.length} Tests</span></td>
                        <td><span className={`badge ${urgencyColor[group.urgency as keyof typeof urgencyColor] || "badge-slate"}`}>{group.urgency}</span></td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={7} style={{ padding: 0 }}>
                            <div style={{ padding: "16px 24px 16px 48px", background: "var(--bg-tertiary)", borderBottom: "1px solid var(--border-color)" }}>
                              <div className="overflow-x-auto"><table className="emr-table" style={{ background: "var(--bg-primary)", borderRadius: "8px", overflow: "hidden" }}>
                                <thead>
                                  <tr>
                                    <th>Specific Test</th>
                                    <th>Status</th>
                                    <th>Notes</th>
                                    <th>Action</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {group.investigations.map((inv: Investigation) => (
                                    <tr key={inv.id}>
                                      <td style={{ fontWeight: 500 }}>
                                        {inv.service.name}
                                        {inv.isDisputed && <span className="badge badge-red" style={{ marginLeft: "8px" }}>Disputed</span>}
                                        {inv.reviewRequested && !inv.reviewedByScientist && <span className="badge badge-amber" style={{ marginLeft: "8px" }}>Review Requested</span>}
                                      </td>
                                      <td>
                                        <span className={`badge ${inv.status === 'COMPLETED' ? 'badge-green' : inv.status === 'PARTIAL' ? 'badge-amber' : 'badge-slate'}`}>
                                          {inv.status}
                                        </span>
                                      </td>
                                      <td style={{ color: "var(--text-muted)", fontSize: "0.85rem", maxWidth: "200px", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                                        {inv.notes || "—"}
                                      </td>
                                      <td>
                                        <Link href={`/laboratory/result/${inv.id}`} className="btn btn-primary btn-sm">
                                          {inv.status === 'COMPLETED' ? (inv.isDisputed ? 'Respond to Dispute' : 'View') : 'Enter Result'}
                                        </Link>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table></div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
    </>
  );
}
