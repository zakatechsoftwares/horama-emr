"use client";

import { ShowOlderToggle, recentDaysParam } from "@/components/ShowOlderToggle";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import Link from "next/link";
import { format } from "date-fns";
import { Radio } from "lucide-react";
import { VolusonIntegrationModal } from "@/components/radiology/VolusonIntegrationModal";
import { CLOUD } from "@/lib/hospital";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { useSessionState } from "@/hooks/useSessionState";
import { matchesSearch } from "@/lib/search";

interface Investigation {
  id: string;
  urgency: "STAT" | "URGENT" | "ROUTINE";
  notes?: string;
  clinicalDetails?: string | null;
  createdAt: string;
  service: { name: string };
  encounter: {
    patient: { id: string; firstName: string; lastName: string; hospitalNumber: string };
    doctor?: { firstName: string; lastName: string };
  };
}

export default function RadiologyQueuePage() {
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [showVolusonModal, setShowVolusonModal] = useState(false);

  const [showOlder, setShowOlder] = useSessionState("showOlder", false);
  const { data: queue = [], isLoading, refetch } = useQuery<Investigation[]>({
    queryKey: ["radiology-queue", showOlder],
    queryFn: () => api.get(`/investigations?status=PENDING&category=RADIOLOGY${recentDaysParam(showOlder)}`).then((r) => r.data),
    refetchInterval: 20_000,
  });

  useWebSocket({ [NotificationType.INVESTIGATION_ORDERED]: () => refetch() });

  // Orders older than 30 days (QUEUE_RECENT_DAYS) are left out by the server unless "Show older" is ticked.
  const urgencyOrder: Record<string, number> = { STAT: 0, URGENT: 1, ROUTINE: 2 };
  let displayQueue = [...queue].sort((a, b) => {
    const urgencyDiff = (urgencyOrder[a.urgency] ?? 2) - (urgencyOrder[b.urgency] ?? 2);
    if (urgencyDiff !== 0) return urgencyDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const priorityClasses: Record<string, string> = {
    STAT: "badge-red",
    URGENT: "badge-amber",
    ROUTINE: "badge-slate",
  };

  const statusText: Record<string, string> = {
    STAT: "🚨 STAT",
    URGENT: "⚡ Urgent",
    ROUTINE: "Routine",
  };

  displayQueue = displayQueue.filter((inv) => {
    return matchesSearch(searchQuery, inv.encounter.patient.firstName, inv.encounter.patient.lastName, inv.encounter.patient.hospitalNumber, inv.service.name);
  });

  return (
    <>
      <TopBar title="Radiology" subtitle="Imaging queue & report entry" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 12 }}>
            {[
              { label: "Pending Scans", value: displayQueue.length, icon: "🩻", color: "var(--amber-400)" },
              { label: "STAT", value: displayQueue.filter((q) => q.urgency === "STAT").length, icon: "🚨", color: "var(--red-400)" },
              { label: "Urgent", value: displayQueue.filter((q) => q.urgency === "URGENT").length, icon: "⚡", color: "var(--amber-400)" },
            ].map((s) => (
              <div key={s.label} className="glass stat-card animate-fade-up">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ fontSize: "1.1rem" }}>{s.icon}</span>
                  <span style={{ fontSize: "1.6rem", fontWeight: 800, color: s.color }}>{s.value}</span>
                </div>
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div className="sticky-toolbar-inner" style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div className="section-title">Imaging Queue ({displayQueue.length})</div>
              <div className="section-subtitle">STAT → Urgent → Routine order</div>
            </div>
            
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {/* Zakatech EMR Cloud: no scanner link — radiology is a written report only. */}
              {!CLOUD && <button 
                className="btn btn-primary btn-sm"
                onClick={() => setShowVolusonModal(true)}
                style={{ display: "flex", alignItems: "center", gap: 6, background: "#0d9488" }}
              >
                <Radio size={14} /> 📡 GE Voluson Scanner Integration
              </button>}

              <input 
                type="text" 
                className="form-control" 
                placeholder="Search queue..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                style={{ width: 220, fontSize: "0.85rem" }}
              />
              <ShowOlderToggle checked={showOlder} onChange={setShowOlder} />
            </div>
          </div>

          <table className="emr-table">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Requested Scan</th>
                <th>Ordered</th>
                <th>Priority</th>
                <th>Referring Doctor</th>
                <th>Indications</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>Loading imaging queue...</td></tr>
              ) : displayQueue.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>🎉 Radiology queue is clear</td></tr>
              ) : (
                displayQueue.map((inv) => (
                  <tr key={inv.id} style={{ background: inv.urgency === "STAT" ? "rgba(239,68,68,0.04)" : undefined }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inv.encounter.patient.firstName} {inv.encounter.patient.lastName}<DebtBadge patientId={inv.encounter.patient.id} /></div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.encounter.patient.hospitalNumber}</div>
                    </td>
                    <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>{inv.service.name}</td>
                    <td style={{ fontSize: "0.85rem", whiteSpace: "nowrap" }}>{format(new Date(inv.createdAt), "PPP p")}</td>
                    <td>
                      <span className={`badge ${priorityClasses[inv.urgency] || "badge-slate"}`}>
                        {statusText[inv.urgency] || inv.urgency}
                      </span>
                    </td>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                      {inv.encounter.doctor ? `Dr. ${inv.encounter.doctor.firstName} ${inv.encounter.doctor.lastName}` : "—"}
                    </td>
                    <td style={{ fontSize: "0.85rem", color: "var(--text-secondary)", maxWidth: 200, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                      {/* The doctor's clinical details for the request; older orders only had notes. */}
                      {inv.clinicalDetails || inv.notes || "—"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link href={`/radiology/result/${inv.id}`} className="btn btn-primary btn-sm">
                        📝 Enter Report
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Voluson Integration Modal */}
        {!CLOUD && showVolusonModal && (
          <VolusonIntegrationModal onClose={() => setShowVolusonModal(false)} />
        )}
      </div>
    </>
  );
}
