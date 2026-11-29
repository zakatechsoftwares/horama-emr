"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import toast from "react-hot-toast";
import { LatestDiagnosis, LatestPlan, type LatestDiagnosisData, type LatestPlanData } from "@/components/LatestDiagnosis";
import { useSessionState } from "@/hooks/useSessionState";

interface Admission {
  id: string;
  status: string;
  admissionDate: string;
  updatedAt: string;
  admissionDiagnosis: string;
  latestDiagnosis?: LatestDiagnosisData | null;
  latestPlan?: LatestPlanData | null;
  admissionType: string;
  patient: { firstName: string; lastName: string; hospitalNumber: string };
  ward: { id: string; name: string };
  bed?: { id: string; bedNo: string; ward: { name: string } };
  admittedBy: { firstName: string; lastName: string };
}

export default function AdmissionsPage() {
  const [assigningAdmission, setAssigningAdmission] = useState<Admission | null>(null);
  const [bedModalMode, setBedModalMode] = useState<"ASSIGN" | "CHANGE">("ASSIGN");
  const [selectedBedId, setSelectedBedId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [activeTab, setActiveTab] = useSessionState<"PENDING" | "UNPAID" | "ACTIVE">("activeTab", "PENDING");

  // Fetch unpaid admissions
  const { data: unpaidAdmissions = [], refetch: refetchUnpaid } = useQuery<Admission[]>({
    queryKey: ["admissions-unpaid"],
    queryFn: () => api.get("/admissions?status=PENDING_PAYMENT").then(r => r.data),
  });

  // Fetch pending admissions
  const { data: pendingAdmissions = [], refetch: refetchPending } = useQuery<Admission[]>({
    queryKey: ["admissions-pending"],
    queryFn: () => api.get("/admissions?status=PENDING_BED_ASSIGNMENT").then(r => r.data),
  });

  // Fetch active admissions
  const { data: activeAdmissions = [], refetch: refetchActive } = useQuery<Admission[]>({
    queryKey: ["admissions-active"],
    queryFn: () => api.get("/admissions?status=ACTIVE").then(r => r.data),
  });

  // Fetch beds for a selected ward
  const { data: beds = [] } = useQuery<{ id: string; bedNo: string; status: string }[]>({
    queryKey: ["beds", assigningAdmission?.ward?.id],
    queryFn: () => api.get(`/wards/${assigningAdmission!.ward!.id}/beds`).then(r => r.data),
    enabled: !!assigningAdmission?.ward?.id,
  });

  // Wards list, used to let staff repair an admission that lost its ward
  // reference (e.g. the ward it targeted was later deleted).
  const { data: wards = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["wards"],
    queryFn: () => api.get("/wards").then(r => r.data),
  });

  const [settingWardFor, setSettingWardFor] = useState<string | null>(null);

  const handleSetWard = async (admissionId: string, wardId: string) => {
    if (!wardId) return;
    setSettingWardFor(admissionId);
    try {
      await api.patch(`/admissions/${admissionId}/ward`, { wardId });
      refetchUnpaid();
      refetchPending();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to set ward");
    } finally {
      setSettingWardFor(null);
    }
  };

  const filterAdmissions = (list: Admission[]) => {
    return list.filter(adm => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      const name = `${adm.patient.firstName} ${adm.patient.lastName}`.toLowerCase();
      return name.includes(q) || adm.patient.hospitalNumber.toLowerCase().includes(q) || adm.ward?.name.toLowerCase().includes(q);
    });
  };

  // Awaiting Payment / Awaiting Bed Assignment only show admissions that changed
  // in the last 7 days — older ones are stale requests that would otherwise pile
  // up forever. Measured from updatedAt, not admissionDate, so an old order
  // that's only just been paid for (moving it to Awaiting Bed) still shows.
  // Active Admissions is deliberately exempt: a current inpatient can stay > 1 week.
  const withinLastWeek = (list: Admission[]) => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return list.filter(adm => new Date(adm.updatedAt || adm.admissionDate).getTime() >= cutoff);
  };

  const filteredUnpaid = filterAdmissions(withinLastWeek(unpaidAdmissions));
  const filteredPending = filterAdmissions(withinLastWeek(pendingAdmissions));
  const filteredActive = filterAdmissions(activeAdmissions);

  useWebSocket({
    [NotificationType.GENERAL]: () => { refetchUnpaid(); refetchPending(); refetchActive(); },
    [NotificationType.PAYMENT_RECEIVED]: () => { refetchUnpaid(); refetchPending(); },
  });

  const handleAssignBed = async () => {
    if (!assigningAdmission || !selectedBedId) return;
    setAssigning(true);
    try {
      const endpoint = bedModalMode === "CHANGE" ? "change-bed" : "assign-bed";
      await api.post(`/admissions/${assigningAdmission.id}/${endpoint}`, { bedId: selectedBedId });
      setAssigningAdmission(null);
      setSelectedBedId("");
      refetchPending();
      refetchActive();
    } catch (err: any) {
      toast.error(err.response?.data?.error || `Failed to ${bedModalMode === "CHANGE" ? "change" : "assign"} bed`);
    } finally {
      setAssigning(false);
    }
  };

  return (
    <>
      <TopBar title="Admissions Queue" subtitle="Manage incoming admissions and bed assignments" />
      <div className="page-content">

        <div className="sticky-toolbar" style={{ display: "flex", gap: 16, marginBottom: 20, padding: "12px 4px" }}>
          <input
            type="text"
            className="form-control"
            placeholder="Search patient by name, ID, or ward..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, maxWidth: 400 }}
          />
        </div>
        
        <div className="glass animate-fade-up">
          {/* Navigation Tabs */}
          <div style={{ display: "flex", borderBottom: "1px solid var(--border-color)", padding: "0 24px", background: "rgba(255,255,255,0.01)" }}>
            {[
              { id: "PENDING", label: "🛏️ Awaiting Bed Assignment", count: filteredPending.length },
              { id: "UNPAID", label: "💳 Awaiting Payment", count: filteredUnpaid.length },
              { id: "ACTIVE", label: "🏥 Active Admissions", count: filteredActive.length },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                style={{
                  background: "transparent",
                  border: "none",
                  padding: "16px 20px",
                  color: activeTab === tab.id ? "var(--teal-400)" : "var(--text-muted)",
                  fontWeight: activeTab === tab.id ? 700 : 400,
                  borderBottom: activeTab === tab.id ? "3px solid var(--teal-400)" : "3px solid transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span>{tab.label}</span>
                <span className="badge badge-slate" style={{ fontSize: "0.75rem" }}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {activeTab === "PENDING" && (
            <>
              <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-subtitle">Patients who have paid their admission fee</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Target Ward</th>
                      <th>Diagnosis</th>
                      <th>Type</th>
                      <th>Requested By</th>
                      <th>Date</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPending.length === 0 && (
                      <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No patients awaiting bed assignment</td></tr>
                    )}
                    {filteredPending.map(adm => (
                      <tr key={adm.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{adm.patient.firstName} {adm.patient.lastName}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.patient.hospitalNumber}</div>
                        </td>
                        <td>
                          {adm.ward ? (
                            <span className="badge badge-slate">{adm.ward.name}</span>
                          ) : (
                            <SearchableSelect
                              className="form-control form-control-sm"
                              value=""
                              disabled={settingWardFor === adm.id}
                              onChange={e => handleSetWard(adm.id, e.target.value)}
                            >
                              <option value="">-- Ward was deleted, pick a new one --</option>
                              {wards.map(w => (
                                <option key={w.id} value={w.id}>{w.name}</option>
                              ))}
                            </SearchableSelect>
                          )}
                        </td>
                        <td style={{ minWidth: 180, maxWidth: 320 }}><LatestDiagnosis latest={adm.latestDiagnosis} fallback={adm.admissionDiagnosis} /></td>
                        <td>{adm.admissionType}</td>
                        <td>Dr. {(adm.admittedBy ? adm.admittedBy.firstName + ' ' + adm.admittedBy.lastName : '')}</td>
                        <td>{new Date(adm.admissionDate).toLocaleString()}</td>
                        <td>
                          <button className="btn btn-primary btn-sm" onClick={() => { setBedModalMode("ASSIGN"); setAssigningAdmission(adm); }}>Assign Bed</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === "UNPAID" && (
            <>
              <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-subtitle">Patients waiting to pay their admission fee at the cashier</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Target Ward</th>
                      <th>Diagnosis</th>
                      <th>Requested By</th>
                      <th>Date</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUnpaid.length === 0 && (
                      <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No patients awaiting payment</td></tr>
                    )}
                    {filteredUnpaid.map(adm => (
                      <tr key={adm.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{adm.patient.firstName} {adm.patient.lastName}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.patient.hospitalNumber}</div>
                        </td>
                        <td>
                          {adm.ward ? (
                            <span className="badge badge-slate">{adm.ward.name}</span>
                          ) : (
                            <SearchableSelect
                              className="form-control form-control-sm"
                              value=""
                              disabled={settingWardFor === adm.id}
                              onChange={e => handleSetWard(adm.id, e.target.value)}
                            >
                              <option value="">-- Ward was deleted, pick a new one --</option>
                              {wards.map(w => (
                                <option key={w.id} value={w.id}>{w.name}</option>
                              ))}
                            </SearchableSelect>
                          )}
                        </td>
                        <td style={{ minWidth: 180, maxWidth: 320 }}><LatestDiagnosis latest={adm.latestDiagnosis} fallback={adm.admissionDiagnosis} /></td>
                        <td>Dr. {(adm.admittedBy ? adm.admittedBy.firstName + ' ' + adm.admittedBy.lastName : '')}</td>
                        <td>{new Date(adm.admissionDate).toLocaleString()}</td>
                        <td>
                          <span className="badge badge-amber">Awaiting Cashier</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === "ACTIVE" && (
            <>
              <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
                <div className="section-subtitle">Currently admitted patients</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="emr-table">
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Ward & Bed</th>
                      <th>Diagnosis</th>
                      <th>Management Plan</th>
                      <th>Admission Date</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredActive.length === 0 && (
                      <tr><td colSpan={6}style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No active admissions</td></tr>
                    )}
                    {filteredActive.map(adm => (
                      <tr key={adm.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{adm.patient.firstName} {adm.patient.lastName}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.patient.hospitalNumber}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: "var(--teal-400)" }}>{adm.bed?.ward?.name}</div>
                          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Bed {adm.bed?.bedNo}</div>
                        </td>
                        <td style={{ minWidth: 180, maxWidth: 320 }}><LatestDiagnosis latest={adm.latestDiagnosis} fallback={adm.admissionDiagnosis} /></td>
                        <td style={{ minWidth: 220, maxWidth: 380, fontSize: "0.85rem" }}><LatestPlan latest={adm.latestPlan} /></td>
                        <td>{new Date(adm.admissionDate).toLocaleDateString()}</td>
                        <td>
                          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            <span className="badge badge-green">Active</span>
                            <a href={`/nurse/admissions/${adm.id}`} className="btn btn-primary btn-sm">Open Chart</a>
                            <button className="btn btn-secondary btn-sm" onClick={() => { setBedModalMode("CHANGE"); setAssigningAdmission(adm); }}>🛏️ Change Bed</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

      </div>

      {/* Bed Assignment Modal */}
      {assigningAdmission && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-scale-in" style={{ width: "100%", maxWidth: 400, padding: 24 }}>
            <h2 style={{ marginTop: 0, marginBottom: 8, fontSize: "1.25rem" }}>{bedModalMode === "CHANGE" ? "Change Bed" : "Assign Bed"}</h2>
            <p style={{ color: "var(--text-muted)", fontSize: "0.875rem", marginBottom: 20 }}>
              {bedModalMode === "CHANGE" ? "Moving" : "Assigning bed for"} <strong>{assigningAdmission.patient.firstName} {assigningAdmission.patient.lastName}</strong> in <strong>{assigningAdmission.ward?.name}</strong>
              {bedModalMode === "CHANGE" && assigningAdmission.bed && <> from <strong>Bed {assigningAdmission.bed.bedNo}</strong></>}.
            </p>

            <label className="form-label">Select Available Bed</label>
            <SearchableSelect
              className="form-control"
              value={selectedBedId}
              onChange={e => setSelectedBedId(e.target.value)}
              style={{ marginBottom: 24 }}
            >
              <option value="">-- Choose a bed --</option>
              {beds.filter(b => b.status === "AVAILABLE").map(b => (
                <option key={b.id} value={b.id}>Bed {b.bedNo}</option>
              ))}
            </SearchableSelect>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => { setAssigningAdmission(null); setSelectedBedId(""); }} disabled={assigning}>Cancel</button>
              <button className="btn btn-primary" onClick={handleAssignBed} disabled={!selectedBedId || assigning}>
                {assigning ? "Saving..." : bedModalMode === "CHANGE" ? "Confirm Change" : "Confirm Assignment"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
