"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { TransfusionRequestDto, BloodUnitDto, NotificationType } from "@emr/shared";
import { getTransfusionRequests, createTransfusionRequest, cancelTransfusionRequest, authorizeTransfusionRequest, getBloodUnits } from "@/lib/api/bloodTransfusion";
import { bloodGroupLabel, bloodComponentLabel, REQUEST_STATUS_BADGE, BLOOD_UNIT_STATUS_BADGE, billingStatus } from "@/lib/bloodLabels";
import { useWebSocket } from "@/hooks/useWebSocket";
import toast from "react-hot-toast";

const BLOOD_GROUPS = ["A_POSITIVE", "A_NEGATIVE", "B_POSITIVE", "B_NEGATIVE", "AB_POSITIVE", "AB_NEGATIVE", "O_POSITIVE", "O_NEGATIVE"];
const BLOOD_COMPONENTS = ["WHOLE_BLOOD", "PACKED_RED_CELLS", "FRESH_FROZEN_PLASMA", "PLATELETS", "CRYOPRECIPITATE"];

export default function DoctorBloodTransfusionPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const [tab, setTab] = useState<"REQUESTS" | "INVENTORY">("REQUESTS");
  const [showNewModal, setShowNewModal] = useState(false);
  const [authorizeTarget, setAuthorizeTarget] = useState<TransfusionRequestDto | null>(null);
  const [progressTarget, setProgressTarget] = useState<TransfusionRequestDto | null>(null);

  const { data: requests = [], isLoading, refetch: refetchRequests } = useQuery<TransfusionRequestDto[]>({
    queryKey: ["transfusion-requests", "ALL"],
    queryFn: () => getTransfusionRequests({ status: "PENDING,CROSSMATCH_PENDING,CROSSMATCH_COMPLETE,AWAITING_AUTHORIZATION,READY,IN_PROGRESS" }),
    refetchInterval: 20_000,
  });

  // Blood bank inventory, read-only here — lets the doctor see stock on hand
  // without needing to ask the lab.
  const { data: units = [], isLoading: loadingUnits } = useQuery<BloodUnitDto[]>({
    queryKey: ["blood-units"],
    queryFn: () => getBloodUnits(),
    enabled: tab === "INVENTORY",
  });

  // Cross-match results (ready for authorization) and other request updates
  // arrive as SYSTEM_MESSAGE (see bloodTransfusionController.ts / notify.ts) —
  // refetch immediately rather than waiting on the 20s poll above.
  useWebSocket({
    [NotificationType.SYSTEM_MESSAGE]: () => refetchRequests(),
  });

  const handleCancel = async (id: string) => {
    if (!confirm("Cancel this transfusion request? Any blood unit already held for it will be released back into inventory.")) return;
    try {
      await cancelTransfusionRequest(id);
      toast.success("Request cancelled");
      qc.invalidateQueries({ queryKey: ["transfusion-requests"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to cancel request");
    }
  };

  return (
    <>
      <TopBar title="Blood Transfusion" subtitle="Order and track transfusion requests" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <button className={`btn btn-sm ${tab === "REQUESTS" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("REQUESTS")}>Requests</button>
              <button className={`btn btn-sm ${tab === "INVENTORY" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("INVENTORY")}>Blood Bank Inventory</button>
            </div>
            {tab === "REQUESTS" && (
              <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>+ New Transfusion Request</button>
            )}
          </div>
        </div>

        {tab === "REQUESTS" ? (
        <div className="glass animate-fade-up table-scroll-container" style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>Patient</th><th>Date/Time</th><th>Group / Component</th><th>Units</th><th>Urgency</th><th>Indication</th><th>Status</th><th>Billing</th><th>Ordered By</th><th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={10} style={{ textAlign: "center", padding: "48px 0" }}>Loading...</td></tr>}
              {!isLoading && requests.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No active transfusion requests.</td></tr>
              )}
              {requests.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.patient?.firstName} {r.patient?.lastName}<div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{r.patient?.hospitalNumber}</div></td>
                  <td style={{ color: "var(--text-muted)", fontSize: "0.85rem", whiteSpace: "nowrap" }}>{new Date(r.createdAt).toLocaleString("en-GB")}</td>
                  <td>{bloodGroupLabel(r.bloodGroup)} · {bloodComponentLabel(r.component)}</td>
                  <td>{r.unitsRequested}</td>
                  <td><span className={`badge ${r.urgency === "EMERGENCY" ? "badge-red" : r.urgency === "URGENT" ? "badge-amber" : "badge-slate"}`}>{r.urgency}</span></td>
                  <td style={{ maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.indication}</td>
                  <td><span className={`badge ${REQUEST_STATUS_BADGE[r.status] || "badge-slate"}`}>{r.status.replace(/_/g, " ")}</span></td>
                  <td><span className={`badge ${billingStatus(r).badge}`}>{billingStatus(r).label}</span></td>
                  <td style={{ color: "var(--text-muted)" }}>{r.requestedBy ? `${r.requestedBy.firstName} ${r.requestedBy.lastName}` : "—"}</td>
                  <td style={{ textAlign: "right", display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => setProgressTarget(r)}>Progress</button>
                    {r.status === "AWAITING_AUTHORIZATION" && (
                      <button className="btn btn-primary btn-sm" onClick={() => setAuthorizeTarget(r)}>Authorize</button>
                    )}
                    {r.requestedById === user?.id && ["PENDING", "CROSSMATCH_PENDING", "CROSSMATCH_COMPLETE", "AWAITING_AUTHORIZATION", "READY"].includes(r.status) && (
                      <button className="btn btn-danger btn-sm" onClick={() => handleCancel(r.id)}>Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        ) : (
        <div className="glass animate-fade-up table-scroll-container" style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>Unit No.</th><th>Group</th><th>Component</th><th>Volume</th><th>Source</th><th>Collection Date</th><th>Expiry</th><th>Status</th><th>Received By</th>
              </tr>
            </thead>
            <tbody>
              {loadingUnits && <tr><td colSpan={9} style={{ textAlign: "center", padding: "48px 0" }}>Loading...</td></tr>}
              {!loadingUnits && units.length === 0 && (
                <tr><td colSpan={9} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No blood units in inventory.</td></tr>
              )}
              {units.map((u) => (
                <tr key={u.id}>
                  <td style={{ fontWeight: 600, fontFamily: "monospace" }}>{u.unitNumber}</td>
                  <td>{bloodGroupLabel(u.bloodGroup)}</td>
                  <td>{bloodComponentLabel(u.component)}</td>
                  <td>{u.volumeMl ? `${u.volumeMl} mL` : "—"}</td>
                  <td>{u.source || "—"}</td>
                  <td>{u.collectionDate ? new Date(u.collectionDate).toLocaleDateString() : "—"}</td>
                  <td>{new Date(u.expiryDate).toLocaleDateString()}</td>
                  <td><span className={`badge ${BLOOD_UNIT_STATUS_BADGE[u.status] || "badge-slate"}`}>{u.status}</span></td>
                  <td style={{ color: "var(--text-muted)" }}>{u.receivedBy ? `${u.receivedBy.firstName} ${u.receivedBy.lastName}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}

        {showNewModal && (
          <NewRequestModal
            onClose={() => setShowNewModal(false)}
            onSaved={() => { setShowNewModal(false); qc.invalidateQueries({ queryKey: ["transfusion-requests"] }); }}
          />
        )}

        {authorizeTarget && (
          <AuthorizeModal
            request={authorizeTarget}
            onClose={() => setAuthorizeTarget(null)}
            onSaved={() => { setAuthorizeTarget(null); qc.invalidateQueries({ queryKey: ["transfusion-requests"] }); }}
          />
        )}

        {progressTarget && (
          <ProgressModal request={progressTarget} onClose={() => setProgressTarget(null)} />
        )}
      </div>
    </>
  );
}

// Read-only view of what the lab has done so far on a request — cross-match
// attempts (which units were tried, and the result) and, once administration
// has started, the transfusion record's status — so the doctor can track
// progress without having to ask the lab directly.
function ProgressModal({ request, onClose }: { request: TransfusionRequestDto; onClose: () => void }) {
  const crossMatches = request.crossMatches || [];
  const records = request.transfusionRecords || [];

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 560, padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700 }}>Progress: {request.patient?.firstName} {request.patient?.lastName}</h2>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>
        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 20 }}>
          Requesting {request.unitsRequested} unit(s) of {bloodGroupLabel(request.bloodGroup)} {bloodComponentLabel(request.component)} —
          {" "}<span className={`badge ${REQUEST_STATUS_BADGE[request.status] || "badge-slate"}`}>{request.status.replace(/_/g, " ")}</span>
        </div>

        <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Cross-Match History</div>
        {crossMatches.length === 0 ? (
          <div style={{ padding: "16px", color: "var(--text-muted)", fontSize: "0.85rem", border: "1px dashed var(--border-color)", borderRadius: 8, marginBottom: 20 }}>
            The lab hasn&apos;t started cross-matching a unit for this request yet.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
            {crossMatches.map((cm) => (
              <div key={cm.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "rgba(255,255,255,0.03)", borderRadius: 8 }}>
                <div>
                  <div style={{ fontWeight: 600, fontFamily: "monospace", fontSize: "0.85rem" }}>{cm.bloodUnit?.unitNumber}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    {cm.bloodUnit ? `${bloodGroupLabel(cm.bloodUnit.bloodGroup)} · ${bloodComponentLabel(cm.bloodUnit.component)}` : ""}
                    {cm.performedBy ? ` · by ${cm.performedBy.firstName} ${cm.performedBy.lastName}` : ""}
                    {cm.resultAt ? ` · ${new Date(cm.resultAt).toLocaleString("en-GB")}` : ""}
                  </div>
                </div>
                <span className={`badge ${cm.result === "COMPATIBLE" ? "badge-green" : cm.result === "INCOMPATIBLE" ? "badge-red" : "badge-amber"}`}>{cm.result}</span>
              </div>
            ))}
          </div>
        )}

        <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Administration</div>
        {records.length === 0 ? (
          <div style={{ padding: "16px", color: "var(--text-muted)", fontSize: "0.85rem", border: "1px dashed var(--border-color)", borderRadius: 8 }}>
            Not started yet.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {records.map((rec) => (
              <div key={rec.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: rec.status === "STOPPED_REACTION" ? "rgba(239,68,68,0.08)" : "rgba(255,255,255,0.03)", borderRadius: 8, border: rec.status === "STOPPED_REACTION" ? "1px solid rgba(239,68,68,0.3)" : undefined }}>
                <div>
                  <div style={{ fontWeight: 600, fontFamily: "monospace", fontSize: "0.85rem" }}>{rec.bloodUnit?.unitNumber}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    {rec.startedAt ? `Started ${new Date(rec.startedAt).toLocaleString("en-GB")}` : ""}
                    {rec.completedAt ? ` · Completed ${new Date(rec.completedAt).toLocaleString("en-GB")}` : ""}
                    {rec.administeredBy ? ` · by ${rec.administeredBy.firstName} ${rec.administeredBy.lastName}` : ""}
                  </div>
                  {rec.reactionOccurred && (
                    <div style={{ fontSize: "0.75rem", color: "var(--red-400)", marginTop: 2 }}>
                      ⚠️ Reaction ({rec.reactionSeverity}){rec.reactionDetails ? `: ${rec.reactionDetails}` : ""}
                    </div>
                  )}
                </div>
                <span className={`badge ${rec.status === "COMPLETED" ? "badge-slate" : rec.status === "STOPPED_REACTION" ? "badge-red" : "badge-teal"}`}>{rec.status.replace(/_/g, " ")}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function AuthorizeModal({ request, onClose, onSaved }: { request: TransfusionRequestDto; onClose: () => void; onSaved: () => void }) {
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const compatibleMatch = (request.crossMatches || []).find((cm) => cm.result === "COMPATIBLE");

  const handleAuthorize = async () => {
    setSaving(true);
    try {
      await authorizeTransfusionRequest(request.id, notes.trim() || undefined);
      toast.success("Transfusion authorized");
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to authorize transfusion");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 520, padding: 28 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: "1.125rem", fontWeight: 700 }}>Authorize Transfusion</h2>
        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 20 }}>
          {request.patient?.firstName} {request.patient?.lastName} ({request.patient?.hospitalNumber})
        </div>

        <div style={{ padding: "14px", background: "rgba(255,255,255,0.03)", borderRadius: 8, marginBottom: 16, fontSize: "0.85rem" }}>
          <div style={{ marginBottom: 6 }}><strong>{bloodGroupLabel(request.bloodGroup)} {bloodComponentLabel(request.component)}</strong> · {request.unitsRequested} unit(s)</div>
          <div style={{ color: "var(--text-muted)", marginBottom: 6 }}>Indication: {request.indication}</div>
          {compatibleMatch ? (
            <div style={{ color: "var(--green-400)" }}>
              ✓ Cross-matched compatible — unit {compatibleMatch.bloodUnit?.unitNumber}
              {compatibleMatch.performedBy ? ` (by ${compatibleMatch.performedBy.firstName} ${compatibleMatch.performedBy.lastName})` : ""}
            </div>
          ) : (
            <div style={{ color: "var(--amber-400)" }}>⚠️ No compatible cross-match record found — verify with the lab before authorizing.</div>
          )}
        </div>

        <div style={{ marginBottom: 16 }}>
          <label className="form-label">Authorization Notes (optional)</label>
          <textarea className="form-control" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Reviewed indication and cross-match, cleared to proceed" />
        </div>

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={handleAuthorize}>{saving ? "Authorizing..." : "Authorize Transfusion"}</button>
        </div>
      </div>
    </div>
  );
}

interface PickablePatient {
  id: string;
  firstName: string;
  lastName: string;
  hospitalNumber: string;
  bloodGroup?: string | null;
  source: "queue" | "admission";
  encounterId?: string | null;
  admissionId?: string | null;
  contextLabel: string;
}

function NewRequestModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { user } = useAuthStore();
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [selectedPatient, setSelectedPatient] = useState<PickablePatient | null>(null);
  const [groupUnknown, setGroupUnknown] = useState(false);
  const [encounterId, setEncounterId] = useState<string | null>(null);
  const [admissionId, setAdmissionId] = useState<string | null>(null);
  const [form, setForm] = useState({
    patientId: "", serviceId: "", bloodGroup: "", component: "",
    unitsRequested: "1", urgency: "ROUTINE", indication: "",
  });
  const [saving, setSaving] = useState(false);

  const today = new Date().toISOString().split("T")[0];
  const { data: visits = [] } = useQuery({
    queryKey: ["doctor-queue-transfusion", today, user?.id],
    queryFn: () => api.get(`/visits?date=${today}&doctorId=${user?.id}`).then((r) => r.data),
    enabled: !!user?.id,
  });
  const { data: admissions = [] } = useQuery({
    queryKey: ["admissions-active-transfusion"],
    queryFn: () => api.get("/admissions?status=ACTIVE").then((r) => r.data),
  });

  const queuePatients: PickablePatient[] = (visits as any[])
    .filter((v) => v.status === "WAITING_DOCTOR" || (v.status === "WITH_DOCTOR" && (!v.encounter || v.encounter.status === "DRAFT")))
    .map((v) => ({
      id: v.patient.id, firstName: v.patient.firstName, lastName: v.patient.lastName, hospitalNumber: v.patient.hospitalNumber,
      source: "queue", encounterId: v.encounter?.id || null, admissionId: null, contextLabel: "On queue",
    }));
  const admittedPatients: PickablePatient[] = (admissions as any[]).map((a) => ({
    id: a.patient.id, firstName: a.patient.firstName, lastName: a.patient.lastName, hospitalNumber: a.patient.hospitalNumber,
    source: "admission", encounterId: null, admissionId: a.id, contextLabel: `Admitted${a.bed ? ` — ${a.bed.ward.name}` : ""}`,
  }));
  const seen = new Set<string>();
  const pickable: PickablePatient[] = [...queuePatients, ...admittedPatients].filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  const filteredPickable = pickable.filter((p) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) || p.hospitalNumber.toLowerCase().includes(q);
  });

  const { data: servicesData } = useQuery({
    queryKey: ["services-blood-bank"],
    queryFn: () => api.get("/services").then((r) => r.data),
  });
  const bloodServices: any[] = (Array.isArray(servicesData) ? servicesData : []).filter((s: any) => s.category === "BLOOD_BANK");

  const set = (k: string) => (e: React.ChangeEvent<any>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (!pickerOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [pickerOpen]);

  const pickPatient = async (p: PickablePatient) => {
    setSelectedPatient(p);
    setForm((f) => ({ ...f, patientId: p.id }));
    setEncounterId(p.encounterId || null);
    setAdmissionId(p.admissionId || null);
    setSearch("");
    setPickerOpen(false);
    try {
      const { data } = await api.get(`/patients/${p.id}`);
      setSelectedPatient({ ...p, bloodGroup: data?.bloodGroup || null });
      setForm((f) => ({ ...f, bloodGroup: data?.bloodGroup || f.bloodGroup }));
      setGroupUnknown(!data?.bloodGroup);
    } catch {
      setGroupUnknown(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientId) return toast.error("Select a patient");
    if (bloodServices.length > 0 && !form.serviceId) return toast.error("Select a billable service — grouping/cross-matching cannot be billed later otherwise");
    if (!groupUnknown && !form.bloodGroup) return toast.error("Select a blood group, or check \"Blood group unknown\"");
    if (!form.component) return toast.error("Select a component");
    if (!form.indication.trim()) return toast.error("Indication is required");
    setSaving(true);
    try {
      await createTransfusionRequest({
        ...form,
        serviceId: form.serviceId || undefined,
        encounterId: encounterId || undefined,
        admissionId: admissionId || undefined,
        bloodGroup: groupUnknown ? undefined : form.bloodGroup,
        unitsRequested: Number(form.unitsRequested),
      });
      toast.success("Transfusion request created");
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to create request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 560, padding: 28 }}>
        <h2 style={{ margin: "0 0 20px", fontSize: "1.125rem", fontWeight: 700 }}>New Transfusion Request</h2>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Patient *</label>
            {selectedPatient ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "rgba(255,255,255,0.05)", borderRadius: 8 }}>
                <span>{selectedPatient.firstName} {selectedPatient.lastName} <span style={{ color: "var(--text-muted)" }}>({selectedPatient.hospitalNumber})</span></span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSelectedPatient(null); setForm((f) => ({ ...f, patientId: "" })); setGroupUnknown(false); setEncounterId(null); setAdmissionId(null); }}>Change</button>
              </div>
            ) : (
              <div ref={pickerRef} style={{ position: "relative" }}>
                <input
                  className="form-control"
                  placeholder="Click to pick from your queue or admitted patients..."
                  value={search}
                  onFocus={() => setPickerOpen(true)}
                  onClick={() => setPickerOpen(true)}
                  onChange={(e) => { setSearch(e.target.value); setPickerOpen(true); }}
                />
                {pickerOpen && (
                  <div style={{ marginTop: 6, maxHeight: 220, overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                    {filteredPickable.length === 0 && (
                      <div style={{ padding: "12px", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        No patients on your queue or currently admitted{search ? " match that search" : ""}.
                      </div>
                    )}
                    {filteredPickable.map((p) => (
                      <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", cursor: "pointer", fontSize: "0.85rem", borderBottom: "1px solid var(--border-color)" }}
                        onClick={() => pickPatient(p)}>
                        <span>{p.firstName} {p.lastName} <span style={{ color: "var(--text-muted)" }}>({p.hospitalNumber})</span></span>
                        <span className={`badge ${p.source === "admission" ? "badge-teal" : "badge-slate"}`} style={{ fontSize: "0.7rem" }}>{p.contextLabel}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {selectedPatient && (
            <div style={{ fontSize: "0.78rem", color: admissionId ? "var(--teal-400)" : (encounterId ? "var(--green-400)" : "var(--amber-400)"), marginBottom: 14 }}>
              {admissionId
                ? "✓ Inpatient — billed via the admission, no upfront payment required."
                : encounterId
                ? "✓ Will be billed to this patient's current encounter."
                : "⚠️ No submitted clinical encounter found for this patient — this request won't be billed automatically (bill manually via the cashier if needed)."}
            </div>
          )}

          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Billable Service {bloodServices.length > 0 ? "*" : ""}</label>
            <SearchableSelect className="form-control" value={form.serviceId} onChange={set("serviceId")} required={bloodServices.length > 0}>
              <option value="">{bloodServices.length > 0 ? "-- Select billing service --" : "-- No billing service selected --"}</option>
              {bloodServices.map((s) => (
                <option key={s.id} value={s.id}>{s.name} — ₦{Number(s.price).toLocaleString()}</option>
              ))}
            </SearchableSelect>
            {bloodServices.length === 0 && (
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 4 }}>
                No Blood Bank services configured yet — ask an admin to add pricing under Service Prices.
              </div>
            )}
          </div>

          <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 8 }}>
            <input
              id="groupUnknown"
              type="checkbox"
              checked={groupUnknown}
              onChange={(e) => setGroupUnknown(e.target.checked)}
              style={{ width: 16, height: 16, cursor: "pointer" }}
            />
            <label htmlFor="groupUnknown" style={{ fontSize: "0.85rem", cursor: "pointer", color: "var(--text-secondary)" }}>
              Blood group unknown — lab to determine before cross-matching
            </label>
          </div>
          {!groupUnknown && selectedPatient?.bloodGroup && (
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: -8, marginBottom: 14 }}>
              Using {selectedPatient.firstName}&apos;s blood group on file: {bloodGroupLabel(selectedPatient.bloodGroup)}
            </div>
          )}

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
            {!groupUnknown && (
              <div>
                <label className="form-label">Blood Group *</label>
                <SearchableSelect className="form-control" value={form.bloodGroup} onChange={set("bloodGroup")}>
                  <option value="">-- Select --</option>
                  {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{bloodGroupLabel(g)}</option>)}
                </SearchableSelect>
              </div>
            )}
            <div>
              <label className="form-label">Component *</label>
              <SearchableSelect className="form-control" value={form.component} onChange={set("component")}>
                <option value="">-- Select --</option>
                {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{bloodComponentLabel(c)}</option>)}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Units Requested *</label>
              <input type="number" min={1} className="form-control" value={form.unitsRequested} onChange={set("unitsRequested")} required />
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Urgency *</label>
            <SearchableSelect className="form-control" value={form.urgency} onChange={set("urgency")}>
              <option value="ROUTINE">Routine</option>
              <option value="URGENT">Urgent</option>
              <option value="EMERGENCY">Emergency</option>
            </SearchableSelect>
          </div>

          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Clinical Indication *</label>
            <textarea className="form-control" rows={3} value={form.indication} onChange={set("indication")} placeholder="e.g. Postpartum haemorrhage, Hb 5.2 g/dL" required />
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Submitting..." : "Submit Request"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
