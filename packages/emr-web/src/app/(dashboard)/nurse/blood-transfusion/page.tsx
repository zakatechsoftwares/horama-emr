"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { TransfusionRequestDto, TransfusionRecordDto } from "@emr/shared";
import { getTransfusionRequests, startTransfusion, addMonitoringVitals, logReaction, completeTransfusion } from "@/lib/api/bloodTransfusion";
import { bloodGroupLabel, bloodComponentLabel, REQUEST_STATUS_BADGE } from "@/lib/bloodLabels";
import toast from "react-hot-toast";

export default function NurseBloodTransfusionPage() {
  const qc = useQueryClient();
  const [manageTargetId, setManageTargetId] = useState<string | null>(null);

  const { data: requests = [], isLoading } = useQuery<TransfusionRequestDto[]>({
    queryKey: ["transfusion-requests", "NURSE"],
    queryFn: () => getTransfusionRequests({ status: "READY,IN_PROGRESS" }),
    refetchInterval: 15_000,
  });
  const manageTarget = requests.find((r) => r.id === manageTargetId) || null;

  const readyCount = requests.filter((r) => r.status === "READY").length;
  const inProgressCount = requests.filter((r) => r.status === "IN_PROGRESS").length;

  return (
    <>
      <TopBar title="Blood Transfusion" subtitle="Administer and monitor cross-matched transfusions" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 12, marginBottom: 12 }}>
            <div className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Ready for Administration</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--green-400)" }}>{readyCount}</div>
            </div>
            <div className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>In Progress</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--teal-400)" }}>{inProgressCount}</div>
            </div>
          </div>
        </div>

        <div className="glass animate-fade-up table-scroll-container" style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>Patient</th><th>Date/Time</th><th>Group / Component</th><th>Units</th><th>Status</th><th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0" }}>Loading...</td></tr>}
              {!isLoading && requests.length === 0 && (
                <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No transfusions ready or in progress.</td></tr>
              )}
              {requests.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.patient?.firstName} {r.patient?.lastName}<div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{r.patient?.hospitalNumber}</div></td>
                  <td style={{ color: "var(--text-muted)", fontSize: "0.85rem", whiteSpace: "nowrap" }}>{new Date(r.createdAt).toLocaleString("en-GB")}</td>
                  <td>{bloodGroupLabel(r.bloodGroup)} · {bloodComponentLabel(r.component)}</td>
                  <td>{r.unitsRequested}</td>
                  <td><span className={`badge ${REQUEST_STATUS_BADGE[r.status] || "badge-slate"}`}>{r.status.replace(/_/g, " ")}</span></td>
                  <td style={{ textAlign: "right" }}>
                    <button className="btn btn-primary btn-sm" onClick={() => setManageTargetId(r.id)}>Manage</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {manageTarget && (
          <ManageTransfusionModal
            request={manageTarget}
            onClose={() => setManageTargetId(null)}
            onChanged={() => qc.invalidateQueries({ queryKey: ["transfusion-requests"] })}
          />
        )}
      </div>
    </>
  );
}

function ManageTransfusionModal({ request, onClose, onChanged }: {
  request: TransfusionRequestDto; onClose: () => void; onChanged: () => void;
}) {
  const { user } = useAuthStore();
  const [busy, setBusy] = useState(false);
  const [startingUnitId, setStartingUnitId] = useState("");
  const [witnessId, setWitnessId] = useState("");
  const [patientIdConfirmed, setPatientIdConfirmed] = useState(false);
  const [unitNumberConfirmed, setUnitNumberConfirmed] = useState(false);
  const [compatibilityConfirmed, setCompatibilityConfirmed] = useState(false);
  const [vitalsRecordId, setVitalsRecordId] = useState<string | null>(null);
  const [reactionRecordId, setReactionRecordId] = useState<string | null>(null);

  // compatible cross-matched units that don't yet have a transfusion record
  const usedUnitIds = new Set((request.transfusionRecords || []).map((r) => r.bloodUnitId));
  const compatibleUnusedUnits = (request.crossMatches || []).filter((cm) => cm.result === "COMPATIBLE" && !usedUnitIds.has(cm.bloodUnitId));

  const activeRecords = (request.transfusionRecords || []).filter((r) => r.status === "IN_PROGRESS" || r.status === "STOPPED_REACTION");
  const completedRecords = (request.transfusionRecords || []).filter((r) => r.status === "COMPLETED");

  const { data: staffData } = useQuery({
    queryKey: ["clinician-witnesses"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });
  const witnessOptions: any[] = (Array.isArray(staffData) ? staffData : [])
    .filter((u: any) => ["NURSE", "DOCTOR"].includes(u.role) && u.isActive && u.id !== user?.id);

  const checklistComplete = patientIdConfirmed && unitNumberConfirmed && compatibilityConfirmed;

  const handleStart = async () => {
    if (!startingUnitId) return toast.error("Select a compatible unit");
    if (!witnessId) return toast.error("Select the witnessing clinician for bedside verification");
    if (!checklistComplete) return toast.error("Confirm all three bedside verification checks");
    setBusy(true);
    try {
      await startTransfusion(request.id, {
        bloodUnitId: startingUnitId,
        witnessedById: witnessId,
        patientIdConfirmed,
        unitNumberConfirmed,
        compatibilityConfirmed,
      });
      toast.success("Transfusion started");
      setStartingUnitId("");
      setWitnessId("");
      setPatientIdConfirmed(false);
      setUnitNumberConfirmed(false);
      setCompatibilityConfirmed(false);
      onChanged();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to start transfusion");
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async (recordId: string) => {
    setBusy(true);
    try {
      await completeTransfusion(recordId);
      toast.success("Transfusion completed");
      onChanged();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to complete transfusion");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 680, padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700 }}>{request.patient?.firstName} {request.patient?.lastName} — {bloodGroupLabel(request.bloodGroup)} {bloodComponentLabel(request.component)}</h2>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        {activeRecords.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Active Transfusion</div>
            {activeRecords.map((rec) => (
              <div key={rec.id} style={{ padding: "14px", background: rec.status === "STOPPED_REACTION" ? "rgba(239,68,68,0.08)" : "rgba(255,255,255,0.03)", borderRadius: 8, marginBottom: 10, border: rec.status === "STOPPED_REACTION" ? "1px solid rgba(239,68,68,0.3)" : undefined }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div style={{ fontWeight: 600, fontFamily: "monospace", fontSize: "0.85rem" }}>{rec.bloodUnit?.unitNumber}</div>
                  {rec.status === "STOPPED_REACTION" ? (
                    <span className="badge badge-red">Reaction — {rec.reactionSeverity}</span>
                  ) : (
                    <span className="badge badge-teal">In Progress</span>
                  )}
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: 10 }}>
                  Started {rec.startedAt ? new Date(rec.startedAt).toLocaleTimeString() : "—"} · {(rec.monitoringVitals || []).length} monitoring reading(s)
                  {rec.witnessedBy && ` · witnessed by ${rec.witnessedBy.firstName} ${rec.witnessedBy.lastName}`}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => setVitalsRecordId(rec.id)}>+ Vitals</button>
                  <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => setReactionRecordId(rec.id)}>⚠️ Log Reaction</button>
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => handleComplete(rec.id)}>Mark Completed</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {completedRecords.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Completed Units</div>
            {completedRecords.map((rec) => (
              <div key={rec.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 14px", background: "rgba(255,255,255,0.02)", borderRadius: 8, marginBottom: 6, fontSize: "0.85rem" }}>
                <span style={{ fontFamily: "monospace" }}>{rec.bloodUnit?.unitNumber}</span>
                <span style={{ color: "var(--text-muted)" }}>{rec.completedAt ? new Date(rec.completedAt).toLocaleString() : ""}</span>
              </div>
            ))}
          </div>
        )}

        {request.status === "READY" && (
          <div>
            <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Start Administration</div>
            {compatibleUnusedUnits.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No compatible cross-matched units available to start.</div>
            ) : (
              <>
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">Cross-matched Unit</label>
                  <SearchableSelect className="form-control" value={startingUnitId} onChange={(e) => setStartingUnitId(e.target.value)}>
                    <option value="">-- Select cross-matched unit --</option>
                    {compatibleUnusedUnits.map((cm) => (
                      <option key={cm.bloodUnitId} value={cm.bloodUnitId}>{cm.bloodUnit?.unitNumber}</option>
                    ))}
                  </SearchableSelect>
                </div>

                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">Witnessing Clinician *</label>
                  <SearchableSelect className="form-control" value={witnessId} onChange={(e) => setWitnessId(e.target.value)}>
                    <option value="">-- Select second clinician present at bedside --</option>
                    {witnessOptions.map((w) => (
                      <option key={w.id} value={w.id}>{w.firstName} {w.lastName} ({w.role})</option>
                    ))}
                  </SearchableSelect>
                </div>

                <div style={{ padding: "12px 14px", background: "rgba(255,255,255,0.03)", borderRadius: 8, marginBottom: 14 }}>
                  <div style={{ fontSize: "0.8rem", fontWeight: 600, marginBottom: 8, color: "var(--text-secondary)" }}>Bedside Verification (both clinicians confirm together)</div>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.83rem", marginBottom: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={patientIdConfirmed} onChange={(e) => setPatientIdConfirmed(e.target.checked)} style={{ width: 15, height: 15, cursor: "pointer" }} />
                    Patient identity confirmed at bedside (name + hospital number match)
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.83rem", marginBottom: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={unitNumberConfirmed} onChange={(e) => setUnitNumberConfirmed(e.target.checked)} style={{ width: 15, height: 15, cursor: "pointer" }} />
                    Unit number on the bag matches the cross-match record
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.83rem", cursor: "pointer" }}>
                    <input type="checkbox" checked={compatibilityConfirmed} onChange={(e) => setCompatibilityConfirmed(e.target.checked)} style={{ width: 15, height: 15, cursor: "pointer" }} />
                    Blood group / compatibility label checked against the request
                  </label>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button className="btn btn-primary" disabled={busy} onClick={handleStart}>Start Transfusion</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {vitalsRecordId && (
        <VitalsModal recordId={vitalsRecordId} onClose={() => setVitalsRecordId(null)} onSaved={() => { setVitalsRecordId(null); onChanged(); }} />
      )}
      {reactionRecordId && (
        <ReactionModal recordId={reactionRecordId} onClose={() => setReactionRecordId(null)} onSaved={() => { setReactionRecordId(null); onChanged(); }} />
      )}
    </div>
  );
}

function VitalsModal({ recordId, onClose, onSaved }: { recordId: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ temperature: "", pulseRate: "", bloodPressureSystolic: "", bloodPressureDiastolic: "", respiratoryRate: "", spo2: "" });
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const vitals: Record<string, number> = {};
      Object.entries(form).forEach(([k, v]) => { if (v) vitals[k] = Number(v); });
      await addMonitoringVitals(recordId, vitals);
      toast.success("Vitals recorded");
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save vitals");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" style={{ zIndex: 2147483647 }}>
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 420, padding: 28 }}>
        <h3 style={{ margin: "0 0 16px" }}>Record Monitoring Vitals</h3>
        <form onSubmit={handleSubmit}>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
            <div><label className="form-label">Temp (°C)</label><input type="number" step="0.1" className="form-control" value={form.temperature} onChange={set("temperature")} /></div>
            <div><label className="form-label">Pulse (bpm)</label><input type="number" className="form-control" value={form.pulseRate} onChange={set("pulseRate")} /></div>
            <div><label className="form-label">BP Systolic</label><input type="number" className="form-control" value={form.bloodPressureSystolic} onChange={set("bloodPressureSystolic")} /></div>
            <div><label className="form-label">BP Diastolic</label><input type="number" className="form-control" value={form.bloodPressureDiastolic} onChange={set("bloodPressureDiastolic")} /></div>
            <div><label className="form-label">Resp. Rate</label><input type="number" className="form-control" value={form.respiratoryRate} onChange={set("respiratoryRate")} /></div>
            <div><label className="form-label">SpO2 (%)</label><input type="number" className="form-control" value={form.spo2} onChange={set("spo2")} /></div>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Save Vitals"}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

function ReactionModal({ recordId, onClose, onSaved }: { recordId: string; onClose: () => void; onSaved: () => void }) {
  const [severity, setSeverity] = useState("MILD");
  const [reactionDetails, setReactionDetails] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await logReaction(recordId, { severity, reactionDetails, actionTaken });
      toast.success("Reaction logged");
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to log reaction");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" style={{ zIndex: 2147483647 }}>
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 460, padding: 28 }}>
        <h3 style={{ margin: "0 0 16px", color: "var(--red-400)" }}>⚠️ Log Transfusion Reaction</h3>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Severity *</label>
            <SearchableSelect className="form-control" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="MILD">Mild</option>
              <option value="MODERATE">Moderate</option>
              <option value="SEVERE">Severe</option>
            </SearchableSelect>
          </div>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Reaction Details</label>
            <textarea className="form-control" rows={3} value={reactionDetails} onChange={(e) => setReactionDetails(e.target.value)} placeholder="e.g. Fever, chills, urticaria..." />
          </div>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Action Taken</label>
            <textarea className="form-control" rows={2} value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} placeholder="e.g. Transfusion paused, doctor notified, antihistamine given..." />
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-danger" disabled={saving}>{saving ? "Saving..." : "Log Reaction"}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
