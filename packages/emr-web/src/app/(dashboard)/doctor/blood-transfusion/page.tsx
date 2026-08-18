"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { TransfusionRequestDto } from "@emr/shared";
import { getTransfusionRequests, createTransfusionRequest, cancelTransfusionRequest } from "@/lib/api/bloodTransfusion";
import { bloodGroupLabel, bloodComponentLabel, REQUEST_STATUS_BADGE, billingStatus } from "@/lib/bloodLabels";
import toast from "react-hot-toast";

const BLOOD_GROUPS = ["A_POSITIVE", "A_NEGATIVE", "B_POSITIVE", "B_NEGATIVE", "AB_POSITIVE", "AB_NEGATIVE", "O_POSITIVE", "O_NEGATIVE"];
const BLOOD_COMPONENTS = ["WHOLE_BLOOD", "PACKED_RED_CELLS", "FRESH_FROZEN_PLASMA", "PLATELETS", "CRYOPRECIPITATE"];

export default function DoctorBloodTransfusionPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const [showNewModal, setShowNewModal] = useState(false);

  const { data: requests = [], isLoading } = useQuery<TransfusionRequestDto[]>({
    queryKey: ["transfusion-requests", "ALL"],
    queryFn: () => getTransfusionRequests({ status: "PENDING,CROSSMATCH_PENDING,CROSSMATCH_COMPLETE,READY,IN_PROGRESS" }),
    refetchInterval: 20_000,
  });

  const handleCancel = async (id: string) => {
    if (!confirm("Cancel this transfusion request?")) return;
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
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
            <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>+ New Transfusion Request</button>
          </div>
        </div>

        <div className="glass animate-fade-up table-scroll-container" style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>Patient</th><th>Group / Component</th><th>Units</th><th>Urgency</th><th>Indication</th><th>Status</th><th>Billing</th><th>Ordered By</th><th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={9} style={{ textAlign: "center", padding: "48px 0" }}>Loading...</td></tr>}
              {!isLoading && requests.length === 0 && (
                <tr><td colSpan={9} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No active transfusion requests.</td></tr>
              )}
              {requests.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.patient?.firstName} {r.patient?.lastName}<div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{r.patient?.hospitalNumber}</div></td>
                  <td>{bloodGroupLabel(r.bloodGroup)} · {bloodComponentLabel(r.component)}</td>
                  <td>{r.unitsRequested}</td>
                  <td><span className={`badge ${r.urgency === "EMERGENCY" ? "badge-red" : r.urgency === "URGENT" ? "badge-amber" : "badge-slate"}`}>{r.urgency}</span></td>
                  <td style={{ maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.indication}</td>
                  <td><span className={`badge ${REQUEST_STATUS_BADGE[r.status] || "badge-slate"}`}>{r.status.replace(/_/g, " ")}</span></td>
                  <td><span className={`badge ${billingStatus(r).badge}`}>{billingStatus(r).label}</span></td>
                  <td style={{ color: "var(--text-muted)" }}>{r.requestedBy ? `${r.requestedBy.firstName} ${r.requestedBy.lastName}` : "—"}</td>
                  <td style={{ textAlign: "right" }}>
                    {r.requestedById === user?.id && r.status === "PENDING" && (
                      <button className="btn btn-danger btn-sm" onClick={() => handleCancel(r.id)}>Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {showNewModal && (
          <NewRequestModal
            onClose={() => setShowNewModal(false)}
            onSaved={() => { setShowNewModal(false); qc.invalidateQueries({ queryKey: ["transfusion-requests"] }); }}
          />
        )}
      </div>
    </>
  );
}

function NewRequestModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [search, setSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<{ id: string; firstName: string; lastName: string; hospitalNumber: string; bloodGroup?: string | null } | null>(null);
  const [groupUnknown, setGroupUnknown] = useState(false);
  const [encounterId, setEncounterId] = useState<string | null>(null);
  const [checkingEncounter, setCheckingEncounter] = useState(false);
  const [form, setForm] = useState({
    patientId: "", serviceId: "", bloodGroup: "O_POSITIVE", component: "WHOLE_BLOOD",
    unitsRequested: "1", urgency: "ROUTINE", indication: "",
  });
  const [saving, setSaving] = useState(false);

  const { data: patientsData } = useQuery({
    queryKey: ["patient-search-transfusion", search],
    queryFn: () => api.get(`/patients?q=${encodeURIComponent(search)}&limit=20`).then((r) => r.data),
    enabled: search.length > 1,
  });
  const patients: any[] = Array.isArray(patientsData) ? patientsData : (patientsData?.data || []);

  const { data: servicesData } = useQuery({
    queryKey: ["services-blood-bank"],
    queryFn: () => api.get("/services").then((r) => r.data),
  });
  const bloodServices: any[] = (Array.isArray(servicesData) ? servicesData : []).filter((s: any) => s.category === "BLOOD_BANK");

  const set = (k: string) => (e: React.ChangeEvent<any>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const pickPatient = async (p: any) => {
    setSelectedPatient(p);
    setForm((f) => ({ ...f, patientId: p.id, bloodGroup: p.bloodGroup || f.bloodGroup }));
    setGroupUnknown(!p.bloodGroup);
    setSearch("");
    setEncounterId(null);
    setCheckingEncounter(true);
    try {
      const { data } = await api.get(`/encounters/patient/${p.id}`);
      const recent = Array.isArray(data) ? data[0] : null;
      setEncounterId(recent?.id || null);
    } catch {
      setEncounterId(null);
    } finally {
      setCheckingEncounter(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientId) return toast.error("Select a patient");
    if (!form.indication.trim()) return toast.error("Indication is required");
    setSaving(true);
    try {
      await createTransfusionRequest({
        ...form,
        serviceId: form.serviceId || undefined,
        encounterId: encounterId || undefined,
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
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSelectedPatient(null); setForm((f) => ({ ...f, patientId: "" })); setGroupUnknown(false); }}>Change</button>
              </div>
            ) : (
              <>
                <input className="form-control" placeholder="Search patient by name or hospital number..." value={search} onChange={(e) => setSearch(e.target.value)} />
                {patients.length > 0 && (
                  <div style={{ marginTop: 6, maxHeight: 160, overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                    {patients.map((p) => (
                      <div key={p.id} style={{ padding: "8px 12px", cursor: "pointer", fontSize: "0.85rem", borderBottom: "1px solid var(--border-color)" }}
                        onClick={() => pickPatient(p)}>
                        {p.firstName} {p.lastName} <span style={{ color: "var(--text-muted)" }}>({p.hospitalNumber})</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {selectedPatient && (
            <div style={{ fontSize: "0.78rem", color: checkingEncounter ? "var(--text-muted)" : (encounterId ? "var(--green-400)" : "var(--amber-400)"), marginBottom: 14 }}>
              {checkingEncounter
                ? "Checking for an active clinical encounter to bill this to..."
                : encounterId
                ? "✓ Will be billed to this patient's current encounter."
                : "⚠️ No submitted clinical encounter found for this patient — this request won't be billed automatically (bill manually via the cashier if needed)."}
            </div>
          )}

          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Billable Service {bloodServices.length > 0 ? "*" : ""}</label>
            <SearchableSelect className="form-control" value={form.serviceId} onChange={set("serviceId")}>
              <option value="">-- No billing service selected --</option>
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
                  {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{bloodGroupLabel(g)}</option>)}
                </SearchableSelect>
              </div>
            )}
            <div>
              <label className="form-label">Component *</label>
              <SearchableSelect className="form-control" value={form.component} onChange={set("component")}>
                {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{bloodComponentLabel(c)}</option>)}
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Units Requested *</label>
              <input type="number" min={1} className="form-control" value={form.unitsRequested} onChange={set("unitsRequested")} required />
            </div>
            <div>
              <label className="form-label">Urgency *</label>
              <SearchableSelect className="form-control" value={form.urgency} onChange={set("urgency")}>
                <option value="ROUTINE">Routine</option>
                <option value="URGENT">Urgent</option>
                <option value="EMERGENCY">Emergency</option>
              </SearchableSelect>
            </div>
            <div style={{ gridColumn: "span 2" }}>
              <label className="form-label">Indication *</label>
              <textarea className="form-control" rows={3} value={form.indication} onChange={set("indication")} placeholder="e.g. Postpartum haemorrhage, Hb 5.2 g/dL" required />
            </div>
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
