import { specialistModulesEnabled } from "@/lib/specialistModules";
import { ImplantUsagePanel } from "./ImplantUsagePanel";
import React, { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { TheaterCase, clearTheaterCase, updateTheaterCase } from "@/lib/api/theater";
import { TheaterChecklistPanel } from "./TheaterChecklistPanel";
import { AnaesthesiaRecordPanel } from "./AnaesthesiaRecordPanel";
import { RecordOperationNoteModal } from "./RecordOperationNoteModal";
import { useAuthStore } from "@/store/authStore";

const STATUS_BADGE: Record<string, string> = {
  SCHEDULED: "badge-slate",
  READY: "badge-teal",
  CHECKED_IN: "badge-amber",
  IN_PROGRESS: "badge-amber",
  RECOVERY: "badge-teal",
  COMPLETED: "badge-green",
  CANCELLED: "badge-red",
};

export function TheaterQueueTable({ cases, onUpdate }: { cases: TheaterCase[]; onUpdate: () => void }) {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [noteModalCase, setNoteModalCase] = useState<TheaterCase | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // onUpdate() only kicks off a background refetch — it doesn't resolve until a full
  // round trip completes. Without this, a case that just became checklist-able (e.g.
  // Clear for Theater resolving) still renders its stale pre-clear content for that
  // round trip, so a doctor who immediately clicks where the Sign In checkbox is
  // about to appear clicks on the old "Awaiting payment" panel instead and has to
  // click again once the refetch catches up. Splicing the mutation's own response
  // into the cache makes the new status (and the checklist it unlocks) show up in
  // the very same render as the action that caused it.
  const applyUpdatedCase = (updated: TheaterCase) => {
    queryClient.setQueriesData<TheaterCase[]>({ queryKey: ["theater-cases"] }, (old) =>
      old?.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
    );
  };

  const handleClear = async (id: string) => {
    setBusyId(id);
    try {
      const updated = await clearTheaterCase(id);
      applyUpdatedCase(updated);
      toast.success("Case cleared for theater");
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to clear case");
    } finally {
      setBusyId(null);
    }
  };

  const handleComplete = async (id: string) => {
    setBusyId(id);
    try {
      const updated = await updateTheaterCase(id, { status: "COMPLETED" });
      applyUpdatedCase(updated);
      toast.success("Case marked complete");
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to complete case");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (id: string) => {
    const reason = window.prompt("Reason for cancelling this case:");
    if (!reason) return;
    setBusyId(id);
    try {
      const updated = await updateTheaterCase(id, { status: "CANCELLED", cancelReason: reason });
      applyUpdatedCase(updated);
      toast.success("Case cancelled");
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to cancel case");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      {noteModalCase && (
        <RecordOperationNoteModal
          theaterCase={noteModalCase}
          onClose={() => setNoteModalCase(null)}
          onSuccess={onUpdate}
        />
      )}

      <div className="overflow-x-auto">
        <table className="emr-table">
          <thead>
            <tr>
              <th style={{ width: 40 }}></th>
              <th>Patient</th>
              <th>Procedure</th>
              <th>Room</th>
              <th>Scheduled</th>
              <th>Team</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {cases.length === 0 && (
              <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No theater cases found.</td></tr>
            )}
            {cases.map((c) => {
              const isExpanded = expanded === c.id;
              const busy = busyId === c.id;
              return (
                <React.Fragment key={c.id}>
                  <tr style={{ cursor: "pointer" }} onClick={() => setExpanded(isExpanded ? null : c.id)}>
                    <td style={{ textAlign: "center", fontSize: 12 }}>{isExpanded ? "▼" : "▶"}</td>
                    <td style={{ fontWeight: 600 }}>
                      {c.patient.firstName} {c.patient.lastName}
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 400 }}>{c.patient.hospitalNumber}</div>
                    </td>
                    <td>{c.procedureName}{c.priority === "EMERGENCY" && <span className="badge badge-red" style={{ marginLeft: 8 }}>Emergency</span>}</td>
                    <td>{c.theaterRoom?.name || "—"}</td>
                    <td style={{ color: "var(--teal-400)" }}>{format(new Date(c.scheduledStart), "PPP p")}</td>
                    <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      Dr. {c.surgeon.firstName} {c.surgeon.lastName}
                      {c.anaesthetist && <><br />Anaes: {c.anaesthetist.firstName} {c.anaesthetist.lastName}</>}
                    </td>
                    <td><span className={`badge ${STATUS_BADGE[c.status] || "badge-slate"}`}>{c.status.replace(/_/g, " ")}</span></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {c.status === "SCHEDULED" && (
                          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => handleClear(c.id)}>Clear for Theater</button>
                        )}
                        {c.status === "RECOVERY" && (
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={busy || !c.operationNoteId}
                            title={!c.operationNoteId ? "Record the operative note before marking this case complete" : undefined}
                            onClick={() => handleComplete(c.id)}
                          >
                            Mark Complete
                          </button>
                        )}
                        {(c.status === "IN_PROGRESS" || c.status === "RECOVERY") && !c.operationNoteId && user?.role === "DOCTOR" && (
                          <button className="btn btn-secondary btn-sm" onClick={() => setNoteModalCase(c)}>Record Operative Note</button>
                        )}
                        {(c.status === "SCHEDULED" || c.status === "READY") && (
                          <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} disabled={busy} onClick={() => handleCancel(c.id)}>Cancel</button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr>
                      <td colSpan={8} style={{ padding: 0 }}>
                        <div style={{ padding: "16px 24px 20px 48px", background: "var(--bg-tertiary)", borderBottom: "1px solid var(--border-color)" }}>
                          {c.status === "CANCELLED" ? (
                            <div style={{ color: "var(--text-muted)" }}>Cancelled: {c.cancelReason || "No reason given"}</div>
                          ) : c.status === "SCHEDULED" ? (
                            <div style={{ color: "var(--text-muted)" }}>Awaiting payment/authorization clearance before the safety checklist can begin.</div>
                          ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                              {!c.hasConsent && (
                                <div
                                  style={{
                                    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
                                    padding: "10px 16px", borderRadius: 8,
                                    border: "1px solid var(--amber-400)", background: "rgba(245,158,11,0.08)",
                                    fontSize: "0.85rem",
                                  }}
                                >
                                  <span>⚠️ Informed consent has not been signed for this patient — the Sign In step will be blocked until it is captured.</span>
                                  {user?.role === "DOCTOR" ? (
                                    <Link href={`/doctor/patients/${c.patient.id}#consents`} className="btn btn-primary btn-sm" style={{ whiteSpace: "nowrap" }}>
                                      Capture Consent
                                    </Link>
                                  ) : (
                                    <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>Ask the surgeon to capture it</span>
                                  )}
                                </div>
                              )}
                              <TheaterChecklistPanel theaterCase={c} onUpdate={onUpdate} />
                              {specialistModulesEnabled && c.status === "IN_PROGRESS" && (user?.role === "DOCTOR" || user?.role === "NURSE") && (
                                <ImplantUsagePanel theaterCase={c} onUpdate={onUpdate} />
                              )}
                              {c.status !== "READY" && (
                                <AnaesthesiaRecordPanel theaterCase={c} onUpdate={onUpdate} />
                              )}
                            </div>
                          )}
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
