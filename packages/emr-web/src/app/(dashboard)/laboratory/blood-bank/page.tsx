"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { BloodUnitDto, TransfusionRequestDto, NotificationType } from "@emr/shared";
import {
  getBloodUnits, receiveBloodUnit, updateBloodUnit,
  getTransfusionRequests, startCrossMatch, recordCrossMatchResult, recordBloodGroup,
} from "@/lib/api/bloodTransfusion";
import { bloodGroupLabel, bloodComponentLabel, BLOOD_UNIT_STATUS_BADGE, REQUEST_STATUS_BADGE, billingStatus } from "@/lib/bloodLabels";
import { useWebSocket } from "@/hooks/useWebSocket";
import toast from "react-hot-toast";

const BLOOD_GROUPS = ["A_POSITIVE", "A_NEGATIVE", "B_POSITIVE", "B_NEGATIVE", "AB_POSITIVE", "AB_NEGATIVE", "O_POSITIVE", "O_NEGATIVE"];
const BLOOD_COMPONENTS = ["WHOLE_BLOOD", "PACKED_RED_CELLS", "FRESH_FROZEN_PLASMA", "PLATELETS", "CRYOPRECIPITATE"];

function daysUntil(dateStr: string) {
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

export default function BloodBankPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"REQUESTS" | "INVENTORY">("REQUESTS");
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [crossMatchTarget, setCrossMatchTarget] = useState<TransfusionRequestDto | null>(null);

  const { data: units = [] } = useQuery<BloodUnitDto[]>({
    queryKey: ["blood-units"],
    queryFn: () => getBloodUnits(),
  });

  const { data: requests = [], refetch: refetchRequests } = useQuery<TransfusionRequestDto[]>({
    queryKey: ["transfusion-requests"],
    queryFn: () => getTransfusionRequests(),
    refetchInterval: 20_000,
  });

  // New requests, cross-match/authorization updates, and disputed results all
  // arrive as SYSTEM_MESSAGE (see bloodTransfusionController.ts / notify.ts) —
  // refetch immediately rather than waiting on the 20s poll above.
  useWebSocket({
    [NotificationType.SYSTEM_MESSAGE]: () => refetchRequests(),
  });

  const availableUnits = units.filter((u) => u.status === "AVAILABLE");
  const expiringSoon = units.filter((u) => u.status === "AVAILABLE" && daysUntil(u.expiryDate) <= 7);
  const crossMatchPendingCount = requests.filter((r) => r.status === "CROSSMATCH_PENDING").length;

  return (
    <>
      <TopBar title="Blood Bank" subtitle="Unit inventory, transfusion requests & cross-matching" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 12 }}>
            <div className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Available Units</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--green-400)" }}>{availableUnits.length}</div>
            </div>
            <div className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Pending Requests</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{requests.filter(r => r.status === "PENDING").length}</div>
            </div>
            <div className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Cross-Match Pending</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: crossMatchPendingCount > 0 ? "var(--amber-400)" : "var(--text-primary)" }}>{crossMatchPendingCount}</div>
            </div>
            <div className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Expiring ≤7 Days</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: expiringSoon.length > 0 ? "var(--red-400)" : "var(--text-primary)" }}>{expiringSoon.length}</div>
            </div>
          </div>
        </div>

        <div className="glass animate-fade-up" style={{ padding: "16px 24px", marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <button className={`btn btn-sm ${tab === "REQUESTS" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("REQUESTS")}>Transfusion Requests</button>
            <button className={`btn btn-sm ${tab === "INVENTORY" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("INVENTORY")}>Inventory</button>
          </div>
          {tab === "INVENTORY" && (
            <button className="btn btn-primary btn-sm" onClick={() => setShowReceiveModal(true)}>+ Receive Unit</button>
          )}
        </div>

        {tab === "REQUESTS" ? (
          <div className="glass animate-fade-up table-scroll-container" style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th><th>Date/Time</th><th>Group / Component</th><th>Units</th><th>Urgency</th><th>Indication</th><th>Status</th><th>Billing</th><th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.length === 0 && (
                  <tr><td colSpan={9} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No transfusion requests.</td></tr>
                )}
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.patient?.firstName} {r.patient?.lastName}<div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{r.patient?.hospitalNumber}</div></td>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.85rem", whiteSpace: "nowrap" }}>{new Date(r.createdAt).toLocaleString("en-GB")}</td>
                    <td>{bloodGroupLabel(r.bloodGroup)} · {bloodComponentLabel(r.component)}</td>
                    <td>{r.unitsRequested}</td>
                    <td><span className={`badge ${r.urgency === "EMERGENCY" ? "badge-red" : r.urgency === "URGENT" ? "badge-amber" : "badge-slate"}`}>{r.urgency}</span></td>
                    <td style={{ maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.indication}</td>
                    <td><span className={`badge ${REQUEST_STATUS_BADGE[r.status] || "badge-slate"}`}>{r.status.replace(/_/g, " ")}</span></td>
                    <td><span className={`badge ${billingStatus(r).badge}`}>{billingStatus(r).label}</span></td>
                    <td style={{ textAlign: "right" }}>
                      {(r.status === "PENDING" || r.status === "CROSSMATCH_PENDING") && (
                        <button className="btn btn-secondary btn-sm" onClick={() => setCrossMatchTarget(r)}>Cross-Match</button>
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
                  <th>Unit No.</th><th>Group</th><th>Component</th><th>Volume</th><th>Source</th><th>Collection Date</th><th>Expiry</th><th>Status</th><th>Received By</th><th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {units.length === 0 && (
                  <tr><td colSpan={10} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No blood units in inventory.</td></tr>
                )}
                {units.map((u) => {
                  const daysLeft = daysUntil(u.expiryDate);
                  return (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600, fontFamily: "monospace" }}>{u.unitNumber}</td>
                      <td>{bloodGroupLabel(u.bloodGroup)}</td>
                      <td>{bloodComponentLabel(u.component)}</td>
                      <td>{u.volumeMl ? `${u.volumeMl} mL` : "—"}</td>
                      <td>{u.source || "—"}</td>
                      <td>{u.collectionDate ? new Date(u.collectionDate).toLocaleDateString() : "—"}</td>
                      <td style={{ color: u.status === "AVAILABLE" && daysLeft <= 7 ? "var(--red-400)" : undefined }}>
                        {new Date(u.expiryDate).toLocaleDateString()}{u.status === "AVAILABLE" && daysLeft <= 7 && ` (${daysLeft}d)`}
                      </td>
                      <td><span className={`badge ${BLOOD_UNIT_STATUS_BADGE[u.status] || "badge-slate"}`}>{u.status}</span></td>
                      <td style={{ color: "var(--text-muted)" }}>{u.receivedBy ? `${u.receivedBy.firstName} ${u.receivedBy.lastName}` : "—"}</td>
                      <td style={{ maxWidth: 180, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-muted)" }} title={u.notes || undefined}>{u.notes || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {showReceiveModal && (
          <ReceiveUnitModal
            onClose={() => setShowReceiveModal(false)}
            onSaved={() => { setShowReceiveModal(false); qc.invalidateQueries({ queryKey: ["blood-units"] }); }}
          />
        )}

        {crossMatchTarget && (
          <CrossMatchModal
            request={crossMatchTarget}
            availableUnits={availableUnits}
            onClose={() => setCrossMatchTarget(null)}
            onChanged={() => {
              qc.invalidateQueries({ queryKey: ["transfusion-requests"] });
              qc.invalidateQueries({ queryKey: ["blood-units"] });
            }}
          />
        )}
      </div>
    </>
  );
}

function ReceiveUnitModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    bloodGroup: "O_POSITIVE", component: "WHOLE_BLOOD",
    volumeMl: "", source: "", collectionDate: "", expiryDate: "", notes: "",
  });
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<any>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bloodGroup || !form.component || !form.volumeMl || !form.source || !form.collectionDate || !form.expiryDate) {
      return toast.error("All fields except Notes are required");
    }
    setSaving(true);
    try {
      await receiveBloodUnit({
        ...form,
        volumeMl: form.volumeMl ? Number(form.volumeMl) : undefined,
      } as any);
      toast.success("Blood unit received into inventory");
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to receive unit");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 560, padding: 28 }}>
        <h2 style={{ margin: "0 0 20px", fontSize: "1.125rem", fontWeight: 700 }}>Receive Blood Unit</h2>
        <form onSubmit={handleSubmit}>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
            <div style={{ gridColumn: "span 2", fontSize: "0.78rem", color: "var(--text-muted)" }}>
              Unit number is assigned automatically (format YEAR/NNNN) once this unit is received.
            </div>
            <div>
              <label className="form-label">Blood Group *</label>
              <SearchableSelect className="form-control" value={form.bloodGroup} onChange={set("bloodGroup")} required>
                {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{bloodGroupLabel(g)}</option>)}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Component *</label>
              <SearchableSelect className="form-control" value={form.component} onChange={set("component")} required>
                {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{bloodComponentLabel(c)}</option>)}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Volume (mL) *</label>
              <input type="number" className="form-control" value={form.volumeMl} onChange={set("volumeMl")} required placeholder="e.g. 450" />
            </div>
            <div>
              <label className="form-label">Source / Supplier *</label>
              <input className="form-control" value={form.source} onChange={set("source")} required placeholder="e.g. NBTS Lagos" />
            </div>
            <div>
              <label className="form-label">Collection Date *</label>
              <input type="date" className="form-control" value={form.collectionDate} onChange={set("collectionDate")} required />
            </div>
            <div>
              <label className="form-label">Expiry Date *</label>
              <input type="date" className="form-control" value={form.expiryDate} onChange={set("expiryDate")} required />
            </div>
            <div style={{ gridColumn: "span 2" }}>
              <label className="form-label">Notes</label>
              <textarea className="form-control" rows={2} value={form.notes} onChange={set("notes")} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Receive Unit"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CrossMatchModal({ request, availableUnits, onClose, onChanged }: {
  request: TransfusionRequestDto; availableUnits: BloodUnitDto[]; onClose: () => void; onChanged: () => void;
}) {
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [groupInput, setGroupInput] = useState(request.patient?.bloodGroup || "O_POSITIVE");
  const [busy, setBusy] = useState(false);

  // Not restricted to units matching the request's blood group/component — the lab
  // scientist can cross-match against any available unit and judge compatibility
  // themselves, rather than being blocked here when no exact-type unit is in stock.
  const compatibleUnits = availableUnits;

  const handleSetGroup = async (group?: string) => {
    setBusy(true);
    try {
      await recordBloodGroup(request.id, group || groupInput);
      toast.success("Blood group recorded");
      onChanged();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record blood group");
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!selectedUnitId) return toast.error("Select a unit to cross-match");
    setBusy(true);
    try {
      await startCrossMatch(request.id, selectedUnitId);
      toast.success("Cross-match started");
      setSelectedUnitId("");
      onChanged();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to start cross-match");
    } finally {
      setBusy(false);
    }
  };

  const handleResult = async (crossMatchId: string, result: "COMPATIBLE" | "INCOMPATIBLE") => {
    setBusy(true);
    try {
      await recordCrossMatchResult(crossMatchId, result);
      toast.success(`Recorded as ${result.toLowerCase()}`);
      onChanged();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record result");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 640, padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700 }}>Cross-Match: {request.patient?.firstName} {request.patient?.lastName}</h2>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>
        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 20 }}>
          Requires {request.unitsRequested} unit(s) of {bloodGroupLabel(request.bloodGroup)} {bloodComponentLabel(request.component)}
        </div>

        {!request.bloodGroup ? (
          <div style={{ padding: "16px", background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.25)", borderRadius: 8, marginBottom: 4 }}>
            <div style={{ fontWeight: 600, color: "var(--amber-400)", marginBottom: 10, fontSize: "0.9rem" }}>⚠️ Blood group not yet determined on this request</div>

            {request.patient?.bloodGroup ? (
              <>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginBottom: 12 }}>
                  This patient already has a blood group on file from a previous typing: <strong>{bloodGroupLabel(request.patient.bloodGroup)}</strong>.
                </div>
                <button className="btn btn-primary" disabled={busy} onClick={() => handleSetGroup(request.patient!.bloodGroup!)} style={{ marginBottom: 12 }}>
                  Use {bloodGroupLabel(request.patient.bloodGroup)} (on file)
                </button>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: 8 }}>Or re-type the sample and record a fresh result:</div>
              </>
            ) : (
              <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginBottom: 12 }}>
                Type the patient's sample and record the result below before cross-matching can start. This will also be saved to the patient's record.
              </div>
            )}

            <div style={{ display: "flex", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <SearchableSelect className="form-control" value={groupInput} onChange={(e) => setGroupInput(e.target.value)}>
                  {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{bloodGroupLabel(g)}</option>)}
                </SearchableSelect>
              </div>
              <button className="btn btn-secondary" disabled={busy} onClick={() => handleSetGroup()}>Record Blood Group</button>
            </div>
          </div>
        ) : (
        <>
        {request.crossMatches && request.crossMatches.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Cross-Match History</div>
            {request.crossMatches.map((cm) => (
              <div key={cm.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "rgba(255,255,255,0.03)", borderRadius: 8, marginBottom: 8 }}>
                <div>
                  <div style={{ fontWeight: 600, fontFamily: "monospace", fontSize: "0.85rem" }}>{cm.bloodUnit?.unitNumber}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{bloodGroupLabel(cm.bloodUnit?.bloodGroup || "")} · {bloodComponentLabel(cm.bloodUnit?.component || "")}</div>
                </div>
                {cm.result === "PENDING" ? (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn btn-sm" style={{ background: "rgba(34,197,94,0.15)", color: "var(--green-400)" }} disabled={busy} onClick={() => handleResult(cm.id, "COMPATIBLE")}>Compatible</button>
                    <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => handleResult(cm.id, "INCOMPATIBLE")}>Incompatible</button>
                  </div>
                ) : (
                  <span className={`badge ${cm.result === "COMPATIBLE" ? "badge-green" : "badge-red"}`}>{cm.result}</span>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="section-title" style={{ fontSize: "0.9rem", marginBottom: 10 }}>Start New Cross-Match</div>
        {compatibleUnits.length === 0 ? (
          <div style={{ padding: "16px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: 8, color: "var(--red-400)", fontSize: "0.85rem" }}>
            No available units in inventory.
          </div>
        ) : (
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <SearchableSelect className="form-control" value={selectedUnitId} onChange={(e) => setSelectedUnitId(e.target.value)}>
                <option value="">-- Select unit --</option>
                {compatibleUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unitNumber} — {bloodGroupLabel(u.bloodGroup)} {bloodComponentLabel(u.component)} — expires {new Date(u.expiryDate).toLocaleDateString()}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <button className="btn btn-primary" disabled={busy} onClick={handleStart}>Start Cross-Match</button>
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
}
