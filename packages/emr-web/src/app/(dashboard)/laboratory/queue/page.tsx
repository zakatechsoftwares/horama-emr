"use client";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import { format } from "date-fns";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { useReactToPrint } from "react-to-print";
import { PrintableLabReportBatch } from "@/components/print/PrintableLabReportBatch";
import toast from "react-hot-toast";
import Link from "next/link";
import { useSessionState } from "@/hooks/useSessionState";
import { groupByPatientAndDate } from "@/lib/groupByPatientAndDate";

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
  service: { name: string; category: string; labDiscipline: string | null };
  encounter: {
    id: string;
    patient: { id: string; firstName: string; lastName: string; hospitalNumber: string };
    doctor?: { firstName: string; lastName: string }
  };
}

const DISCIPLINE_TABS: { key: string; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "HAEMATOLOGY", label: "Haematology" },
  { key: "IMMUNOLOGY", label: "Immunology" },
  { key: "CHEMICAL_PATHOLOGY", label: "Chemical Pathology" },
  { key: "MICROBIOLOGY", label: "Microbiology" },
  { key: "HISTOPATHOLOGY", label: "Histopathology" },
  { key: "UNCLASSIFIED", label: "Unclassified" },
];

export default function LaboratoryPage() {
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useSessionState<"pending" | "partial" | "completed" | "disputed">("activeTab", "pending");
  const [activeDiscipline, setActiveDiscipline] = useSessionState<string>("activeDiscipline", "ALL");
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [expandedPatients, setExpandedPatients] = useSessionState<string[]>("expandedPatients", []);

  // Keyed by group (patient + order date), not just patient — see groupedPatients.
  const toggleExpand = (groupKey: string) => {
    setExpandedPatients(prev =>
      prev.includes(groupKey) ? prev.filter(p => p !== groupKey) : [...prev, groupKey]
    );
  };

  const statusQuery = activeTab === "pending" ? "PENDING" : activeTab === "partial" ? "PARTIAL" : "COMPLETED";
  const disputedQuery = activeTab === "disputed" ? "&isDisputed=true" : "";
  const disciplineQuery = activeDiscipline !== "ALL" && activeDiscipline !== "UNCLASSIFIED" ? `&labDiscipline=${activeDiscipline}` : "";

  const { data: rawQueue = [], refetch } = useQuery<Investigation[]>({
    queryKey: ["lab-queue", activeTab, activeDiscipline],
    queryFn: () => api.get(`/investigations?status=${statusQuery}&category=LABORATORY${disputedQuery}${disciplineQuery}`).then((r) => r.data),
    refetchInterval: 20_000,
  });

  // "Unclassified" has no server-side param (no service has labDiscipline=null filterable
  // the same way) — filter client-side against the already-small LABORATORY result set,
  // same approach already used for searchQuery below.
  const queue = activeDiscipline === "UNCLASSIFIED" ? rawQueue.filter((inv) => !inv.service.labDiscipline) : rawQueue;

  const alertLabStaff = useCallback((title: string, body: string) => {
    // Audio chime is now handled globally by TopBar's repeating queue alert (rings
    // until the bell is opened) — this only fires the browser push notification.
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

  // Per-patient category-grouped print: fetch full result detail (including resultData,
  // which this queue's list query deliberately omits to stay lightweight) only when a
  // print is actually requested, then print once the batch component has rendered it.
  const printRef = useRef<HTMLDivElement>(null);
  const [printData, setPrintData] = useState<{ patient: any; investigations: any[] } | null>(null);
  const [printingPatientId, setPrintingPatientId] = useState<string | null>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: printData ? `LabReport-${printData.patient.hospitalNumber}` : "LabReport",
  });

  useEffect(() => {
    // Deliberately not clearing printData after calling handlePrint(): react-to-print
    // needs the hidden content to stay mounted while it captures/renders the print job,
    // so it's left in place (harmless, display:none) until the next print request
    // overwrites it with a different patient's data.
    if (printData) handlePrint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printData]);

  const handlePrintPatient = async (group: any) => {
    const completed = group.investigations.filter((inv: Investigation) => inv.status === "COMPLETED");
    if (completed.length === 0) {
      toast.error("No completed results to print for this patient.");
      return;
    }
    setPrintingPatientId(group.key);
    try {
      const full = await Promise.all(
        completed.map((inv: Investigation) => api.get(`/investigations/${inv.id}`).then((r) => r.data))
      );
      setPrintData({ patient: group.patient, investigations: full });
    } catch {
      toast.error("Failed to load results for printing.");
    } finally {
      setPrintingPatientId(null);
    }
  };

  // One row per patient per order date, newest order date first (see
  // groupByPatientAndDate). A patient with tests ordered on two different days gets
  // two rows. The highest urgency in each group is still shown as a badge.
  const urgencyRank: Record<string, number> = { STAT: 0, URGENT: 1, ROUTINE: 2 };
  const groupedPatients = groupByPatientAndDate(queue, (inv) => inv.encounter.patient.id)
    .map((g) => ({
      key: g.key,
      patient: g.items[0].encounter.patient,
      doctor: g.items[0].encounter.doctor,
      createdAt: g.latestOrderedAt,
      urgency: g.items.reduce((best, inv) => ((urgencyRank[inv.urgency] ?? 9) < (urgencyRank[best] ?? 9) ? inv.urgency : best), g.items[0].urgency),
      investigations: g.items,
    }))
    .filter((group) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      const name = `${group.patient.firstName} ${group.patient.lastName}`.toLowerCase();
      return name.includes(q) || group.patient.hospitalNumber.toLowerCase().includes(q);
    })
    // Urgent requests first (STAT, then URGENT, by each group's highest urgency);
    // within the same urgency, newest order date first. sort() is stable, so the
    // newest-first order from groupByPatientAndDate is kept inside each level.
    .sort((a, b) => (urgencyRank[a.urgency] ?? 9) - (urgencyRank[b.urgency] ?? 9));

  return (
    <>
      <TopBar title="Laboratory Queue" subtitle="Manage test requests and results" />

      {printData && (
        <div style={{ display: "none" }}>
          <PrintableLabReportBatch ref={printRef} patient={printData.patient} investigations={printData.investigations} />
        </div>
      )}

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

        <div style={{ display: "flex", gap: "8px", marginBottom: "16px", flexWrap: "wrap" }}>
          {DISCIPLINE_TABS.map((d) => (
            <button
              key={d.key}
              className={`btn btn-sm ${activeDiscipline === d.key ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveDiscipline(d.key)}
            >
              {d.label}
            </button>
          ))}
        </div>

        </div>

        <div className="table-scroll-container animate-fade-up">
          <div className="sticky-toolbar-inner" style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">{activeTab === "pending" ? "Pending Requests" : activeTab === "partial" ? "Partial Results" : activeTab === "disputed" ? "Disputed Results" : "Completed Results"} ({groupedPatients.length} {groupedPatients.length === 1 ? "order" : "orders"})</div>
              <div className="section-subtitle">Grouped by patient and order date. STAT and urgent first, then newest first. Click a row to view its tests.</div>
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
                  <th>Date Ordered</th>
                  <th>Tests Count</th>
                  <th>Highest Urgency</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {groupedPatients.length === 0 && (
                  <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No records found in this queue.</td></tr>
                )}
                {groupedPatients.map((group) => {
                  const isExpanded = expandedPatients.includes(group.key);
                  return (
                    <React.Fragment key={group.key}>
                      <tr
                        onClick={() => toggleExpand(group.key)}
                        style={{ cursor: "pointer", background: isExpanded ? "var(--bg-secondary)" : "transparent" }}
                      >
                        <td style={{ textAlign: "center", fontSize: "12px" }}>{isExpanded ? "▼" : "▶"}</td>
                        <td style={{ fontWeight: 600 }}>{group.patient.firstName} {group.patient.lastName}<DebtBadge patientId={group.patient.id} /></td>
                        <td style={{ color: "var(--text-muted)" }}>{group.patient.hospitalNumber}</td>
                        <td style={{ color: "var(--text-muted)" }}>{group.doctor ? group.doctor.firstName + ' ' + group.doctor.lastName : '—'}</td>
                        <td style={{ color: "var(--teal-400)" }}>{format(new Date(group.createdAt), "PPP p")}</td>
                        <td><span className="badge badge-slate">{group.investigations.length} Tests</span></td>
                        <td><span className={`badge ${urgencyColor[group.urgency as keyof typeof urgencyColor] || "badge-slate"}`}>{group.urgency}</span></td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {activeTab === "completed" && (
                            <button
                              className="btn btn-secondary btn-sm"
                              disabled={printingPatientId === group.key}
                              onClick={() => handlePrintPatient(group)}
                            >
                              {printingPatientId === group.key ? "Loading..." : "🖨️ Print Results"}
                            </button>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={8} style={{ padding: 0 }}>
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
      </div>
    </>
  );
}
