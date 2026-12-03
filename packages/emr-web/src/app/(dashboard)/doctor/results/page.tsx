"use client";
import { usePagedList, loadMoreLabel } from "@/hooks/usePagedList";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/authStore";
import { bloodGroupLabel } from "@/lib/bloodLabels";
import { RadiologyImageViewer, RadiologyImageItem } from "@/components/radiology/RadiologyImageViewer";
import { matchesSearch } from "@/lib/search";

interface Investigation {
  id: string;
  result: string;
  resultData: any;
  resultedAt: string;
  createdAt?: string;
  orderedById?: string;
  notes: string | null;
  isDisputed: boolean;
  disputeReason: string | null;
  disputeReply: string | null;
  service: { name: string };
  encounter: {
    doctorId?: string;
    patient: { id: string; firstName: string; lastName: string; hospitalNumber: string; };
    doctor: { firstName: string; lastName: string } | null;
  };
}

export default function DoctorResultsPage() {
  const { user } = useAuthStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [disputingId, setDisputingId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [submittingDispute, setSubmittingDispute] = useState(false);
  const [viewerState, setViewerState] = useState<{ images: RadiologyImageItem[]; index: number; title: string; patientName: string } | null>(null);

  // Paged (50 at a time, newest first); the search box searches on the server.
  const results = usePagedList<Investigation>({
    key: ["doctor-results", user?.id],
    url: `/investigations?status=COMPLETED,PARTIAL&orderedById=${user?.id}`,
    search: searchQuery,
    enabled: !!user?.id,
    refetchInterval: 30_000,
  });
  const { items: investigations, isLoading, refetch } = results;

  // Track which results were already on screen the last time this doctor
  // viewed this page, so results that arrived since then can be flagged as
  // new. The baseline is captured once per visit (on mount) and kept fixed
  // for the rest of the session — otherwise the 30s poll would fold newly
  // arrived results into "seen" almost as soon as they showed the badge.
  const [seenBaseline, setSeenBaseline] = useState<Set<string> | null>(null);
  const [isFirstEverVisit, setIsFirstEverVisit] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    const key = `doctor-results-seen-${user.id}`;
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) {
        setIsFirstEverVisit(true);
        setSeenBaseline(new Set());
      } else {
        setSeenBaseline(new Set(JSON.parse(raw)));
      }
    } catch {
      setSeenBaseline(new Set());
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || investigations.length === 0) return;
    const key = `doctor-results-seen-${user.id}`;
    try {
      const raw = localStorage.getItem(key);
      const existing: string[] = raw ? JSON.parse(raw) : [];
      const merged = Array.from(new Set([...existing, ...investigations.map((i) => i.id)]));
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // Non-critical: worst case, "new" flags are recomputed next visit.
    }
  }, [investigations, user?.id]);

  const isNewResult = (inv: Investigation) => !isFirstEverVisit && seenBaseline !== null && !seenBaseline.has(inv.id);

  const resultTime = (inv: Investigation) => new Date(inv.resultedAt || inv.createdAt || 0).getTime();

  const filteredInvestigations = investigations.filter((inv) => {
    // Ensure only results ordered by the logged in doctor are displayed
    const isMyOrder = inv.orderedById === user?.id || inv.encounter?.doctorId === user?.id;
    if (user?.id && !isMyOrder) return false;

    if (!searchQuery) return true;
    return matchesSearch(searchQuery, inv.encounter.patient.firstName, inv.encounter.patient.lastName, inv.encounter.patient.hospitalNumber, inv.service.name);
  });

  // Cluster results by patient, then order clusters by each patient's most
  // recent result (and results within a cluster newest-first) so a doctor
  // sees all of one patient's results together, most-recently-updated
  // patient on top, rather than a flat feed interleaved by result time.
  const patientGroups = new Map<string, Investigation[]>();
  for (const inv of filteredInvestigations) {
    const key = inv.encounter.patient.id;
    const group = patientGroups.get(key);
    if (group) group.push(inv);
    else patientGroups.set(key, [inv]);
  }

  const orderedInvestigations = [...patientGroups.values()]
    .map((group) => group.sort((a, b) => resultTime(b) - resultTime(a)))
    .sort((a, b) => resultTime(b[0]) - resultTime(a[0]))
    .flat();

  const handleDispute = async (id: string) => {
    if (!disputeReason.trim()) return;
    setSubmittingDispute(true);
    try {
      await api.post(`/investigations/${id}/dispute`, { reason: disputeReason });
      setDisputingId(null);
      setDisputeReason("");
      refetch();
    } catch (err: any) {
      toast.error("Failed to dispute result");
    } finally {
      setSubmittingDispute(false);
    }
  };

  return (
    <>
      <TopBar title="Lab Results" subtitle="All completed investigation results" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div className="sticky-toolbar" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0" }}>
            <div>
              <div className="section-title">Completed Results</div>
              <div className="section-subtitle">Latest laboratory findings</div>
            </div>
            <div style={{ flex: 1, maxWidth: 300 }}>
              <input
                type="text"
                className="form-control"
                placeholder="Search by patient name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Test Name</th>
                  <th>Result</th>
                  <th>Result Date</th>
                  <th>Action / Status</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: "48px 0" }}>Loading results...</td></tr>
                )}
                {!isLoading && orderedInvestigations.length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No completed results found.</td></tr>
                )}
                {orderedInvestigations.map((inv, idx) => {
                  const isNewPatientCluster = idx === 0 || orderedInvestigations[idx - 1].encounter.patient.id !== inv.encounter.patient.id;
                  const isNew = isNewResult(inv);
                  return (
                  <tr
                    key={inv.id}
                    style={{
                      ...(isNewPatientCluster && idx > 0 ? { borderTop: "2px solid var(--border-color)" } : {}),
                      ...(isNew ? { background: "rgba(13,148,136,0.06)" } : {}),
                    }}
                  >
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ fontWeight: 600 }}>{inv.encounter.patient.firstName + ' ' + inv.encounter.patient.lastName}</div>
                        {isNew && (
                          <span className="badge badge-teal" style={{ fontSize: "0.65rem", fontWeight: 700 }}>
                            NEW
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", fontWeight: 600 }}>
                        {inv.encounter.patient.hospitalNumber}
                      </div>
                    </td>
                    <td style={{ fontWeight: 600 }}>{inv.service.name}</td>
                    <td>
                      {inv.result && (
                        <div style={{ padding: "8px", background: "rgba(255,255,255,0.03)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", marginBottom: inv.resultData ? 8 : 0, fontWeight: 600 }}>
                          {inv.result}
                        </div>
                      )}
                      {inv.resultData && (
                        // Each branch below matches one resultData shape the lab result-entry
                        // page (laboratory/result/[invId]/page.tsx's submitFinalResult) or the
                        // radiology result page (radiology/result/[invId]/page.tsx) can
                        // produce — the only generic fallback is raw JSON, so a new result
                        // format (a new entry in servicesController's VALID_RESULT_TEMPLATES)
                        // needs its own block added here too, or its results will show as
                        // unreadable JSON on this page. Also keep
                        // components/PatientHistoryModal.tsx's matching block in sync.
                        <div style={{ fontSize: "0.85rem", padding: "12px", background: "rgba(0,0,0,0.15)", borderRadius: "var(--radius-sm)", border: "1px solid rgba(255,255,255,0.05)" }}>
                          {typeof inv.resultData === "string" ? (
                            <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit" }}>{inv.resultData}</pre>
                          ) : inv.resultData.bloodGrouping ? (
                            <div>
                              <div><strong>Forward Grouping:</strong> Anti-A {inv.resultData.bloodGrouping.forwardGrouping?.antiA || "—"}, Anti-B {inv.resultData.bloodGrouping.forwardGrouping?.antiB || "—"}, Anti-D {inv.resultData.bloodGrouping.forwardGrouping?.antiD || "—"}</div>
                              <div style={{ marginTop: 6 }}><strong>Reverse Grouping:</strong> A-Cells {inv.resultData.bloodGrouping.reverseGrouping?.aCells || "—"}, B-Cells {inv.resultData.bloodGrouping.reverseGrouping?.bCells || "—"}</div>
                              <div style={{ marginTop: 6 }}><strong>Interpreted Blood Group:</strong> {inv.resultData.bloodGrouping.interpretedGroup ? bloodGroupLabel(inv.resultData.bloodGrouping.interpretedGroup) : "N/A"}</div>
                              {inv.resultData.bloodGrouping.method && <div style={{ marginTop: 6 }}><strong>Method:</strong> {inv.resultData.bloodGrouping.method}</div>}
                              {inv.resultData.bloodGrouping.remarks && <div style={{ marginTop: 6 }}><strong>Remarks:</strong> {inv.resultData.bloodGrouping.remarks}</div>}
                            </div>
                          ) : inv.resultData.parameters ? (
                            <div className="overflow-x-auto"><table style={{ width: "100%", borderCollapse: "collapse" }}>
                              <thead>
                                <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                  <th style={{ textAlign: "left", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Parameter</th>
                                  <th style={{ textAlign: "right", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Value</th>
                                  <th style={{ textAlign: "center", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", width: 80 }}>Unit</th>
                                  <th style={{ textAlign: "right", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase", width: 100 }}>Ref. Range</th>
                                </tr>
                              </thead>
                              <tbody>
                                {inv.resultData.parameters.map((p: any, idx: number) => (
                                  <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                    <td style={{ padding: "6px 0", fontWeight: 600 }}>{p.name}</td>
                                    <td style={{ padding: "6px 0", fontWeight: 700, color: "var(--teal-400)", textAlign: "right" }}>{p.value}</td>
                                    <td style={{ padding: "6px 0", color: "var(--text-muted)", textAlign: "center" }}>{p.unit || "—"}</td>
                                    <td style={{ padding: "6px 0", color: "var(--text-muted)", textAlign: "right", fontSize: "0.8rem" }}>
                                      {p.referenceRanges && p.referenceRanges.length > 0
                                        ? p.referenceRanges.map((r: any, ri: number) => <div key={ri}>{r.label}: {r.rangeText}</div>)
                                        : (p.refRange || "—")}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table></div>
                          ) : inv.resultData.mcs ? (
                            <div>
                              <div><strong>Specimen:</strong> {inv.resultData.mcs.specimenType || "—"}</div>
                              <div>
                                <strong>Culture:</strong>{" "}
                                {inv.resultData.mcs.culture?.organisms && inv.resultData.mcs.culture.organisms.length > 0
                                  ? inv.resultData.mcs.culture.organisms.map((o: any, i: number) => (
                                      <span key={i}>{i > 0 ? ", " : ""}{o.organism}{o.colonyCount ? ` (${o.colonyCount})` : ""}</span>
                                    ))
                                  : (inv.resultData.mcs.culture?.growth === "No" ? "No growth" : "—")}
                              </div>
                              {inv.resultData.mcs.sensitivity && inv.resultData.mcs.sensitivity.length > 0 && (
                                <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
                                  <thead>
                                    <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                                      <th style={{ textAlign: "left", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Antibiotic</th>
                                      <th style={{ textAlign: "right", padding: "4px 0", fontSize: "0.72rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Result</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {inv.resultData.mcs.sensitivity.map((row: any, idx: number) => (
                                      <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                        <td style={{ padding: "6px 0" }}>{row.antibioticName}</td>
                                        <td style={{ padding: "6px 0", textAlign: "right", fontWeight: 700, color: row.result === "S" ? "var(--teal-400)" : row.result === "R" ? "var(--red-400)" : "var(--amber-400)" }}>
                                          {row.result}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          ) : Array.isArray(inv.resultData.images) ? (
                            <div>
                              {inv.resultData.findings && (
                                <div style={{ marginBottom: 8 }}>
                                  <strong>Findings:</strong>{" "}
                                  <span style={{ whiteSpace: "pre-wrap" }}>{inv.resultData.findings}</span>
                                </div>
                              )}
                              {inv.resultData.impression && (
                                <div style={{ marginBottom: 8 }}>
                                  <strong>Impression:</strong>{" "}
                                  <span style={{ whiteSpace: "pre-wrap" }}>{inv.resultData.impression}</span>
                                </div>
                              )}
                              {inv.resultData.images.length > 0 && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() =>
                                    setViewerState({
                                      images: inv.resultData.images,
                                      index: 0,
                                      title: inv.service.name,
                                      patientName: `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`,
                                    })
                                  }
                                >
                                  🩻 View Scan Images ({inv.resultData.images.length})
                                </button>
                              )}
                            </div>
                          ) : (
                            <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit" }}>{JSON.stringify(inv.resultData, null, 2)}</pre>
                          )}
                        </div>
                      )}
                      {inv.notes && (
                        <div style={{ marginTop: 8, fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          <strong>Notes:</strong> {inv.notes}
                        </div>
                      )}
                    </td>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(inv.resultedAt).toLocaleString()}
                    </td>
                    <td>
                      {inv.isDisputed ? (
                        <div style={{ background: "rgba(239, 68, 68, 0.1)", border: "1px solid var(--red-400)", padding: 12, borderRadius: 8 }}>
                          <div style={{ color: "var(--red-400)", fontWeight: 600, fontSize: "0.85rem", marginBottom: 4 }}>Disputed</div>
                          <div style={{ fontSize: "0.8rem", marginBottom: 8 }}><strong>Reason:</strong> {inv.disputeReason}</div>
                          {inv.disputeReply && (
                            <div style={{ fontSize: "0.8rem", background: "rgba(255,255,255,0.05)", padding: 8, borderRadius: 4 }}>
                              <strong>Lab Reply:</strong> {inv.disputeReply}
                            </div>
                          )}
                        </div>
                      ) : disputingId === inv.id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          <input 
                            className="form-control" 
                            placeholder="Reason for dispute..." 
                            value={disputeReason} 
                            onChange={e => setDisputeReason(e.target.value)} 
                          />
                          <div style={{ display: "flex", gap: 8 }}>
                            <button className="btn btn-primary btn-sm" onClick={() => handleDispute(inv.id)} disabled={submittingDispute}>
                              Submit
                            </button>
                            <button className="btn btn-secondary btn-sm" onClick={() => { setDisputingId(null); setDisputeReason(""); }}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button className="btn btn-secondary btn-sm" onClick={() => setDisputingId(inv.id)} style={{ color: "var(--red-400)", borderColor: "var(--red-400)" }}>
                          Dispute Result
                        </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {results.hasMore && (
            <div style={{ textAlign: "center", padding: 16 }}>
              <button className="btn btn-secondary btn-sm" disabled={results.loadingMore} onClick={() => results.loadMore()}>
                {results.loadingMore ? "Loading…" : loadMoreLabel(results.items.length, results.total)}
              </button>
            </div>
          )}
        </div>
      </div>

      {viewerState && (
        <RadiologyImageViewer
          images={viewerState.images}
          initialIndex={viewerState.index}
          title={viewerState.title}
          patientName={viewerState.patientName}
          onClose={() => setViewerState(null)}
        />
      )}
    </>
  );
}
