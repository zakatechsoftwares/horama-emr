"use client";
import { useState, use } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { PregnancyProfileDto } from "@emr/shared";
import { useRouter } from "next/navigation";

export default function PatientMaternityPage({ params }: { params: Promise<{ patientId: string }> }) {
  const resolvedParams = use(params);
  const patientId = resolvedParams.patientId;
  const router = useRouter();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<"PROFILE" | "ANC" | "INTRAPARTUM" | "POSTPARTUM">("PROFILE");
  const [showNewProfileModal, setShowNewProfileModal] = useState(false);

  // Fetch Patient Info
  const { data: patient } = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => api.get(`/patients/${patientId}`).then((r) => r.data),
  });

  // Fetch all pregnancy profiles for this patient
  const { data: profiles = [], isLoading } = useQuery<any[]>({
    queryKey: ["maternity-profiles", patientId],
    queryFn: () => api.get(`/maternity/profiles/${patientId}`).then((r) => r.data),
  });

  const activeProfile = profiles[0]; // Most recent profile

  const createProfileMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/profiles", { ...data, patientId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["maternity-profiles", patientId] });
      setShowNewProfileModal(false);
    }
  });

  const handleCreateProfile = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createProfileMutation.mutate({
      gravida: Number(fd.get("gravida")),
      para: Number(fd.get("para")),
      abortions: Number(fd.get("abortions")),
      living: Number(fd.get("living")),
      lmp: fd.get("lmp") || null,
      edd: fd.get("edd") || null,
      bloodGroup: fd.get("bloodGroup") || null,
      rhesus: fd.get("rhesus") || null,
      genotype: fd.get("genotype") || null,
      hivStatus: fd.get("hivStatus") || null,
      notes: fd.get("notes") || null,
    });
  };

  return (
    <>
      <TopBar title={`Maternity Folder: ${patient?.firstName || ""} ${patient?.lastName || ""}`} subtitle={patient?.hospitalNumber || "Loading..."} />
      
      <div className="page-content">
        <button onClick={() => router.back()} className="btn btn-secondary btn-sm mb-4">← Back</button>
        
        {!isLoading && profiles.length === 0 && (
          <div className="glass text-center p-8 animate-fade-up">
            <h3 style={{ fontSize: "1.2rem", fontWeight: 600, marginBottom: "8px" }}>No Maternity Records Found</h3>
            <p style={{ color: "var(--text-muted)", marginBottom: "20px" }}>This patient does not have any pregnancy profiles.</p>
            <button onClick={() => setShowNewProfileModal(true)} className="btn btn-primary">
              Register for ANC (New Profile)
            </button>
          </div>
        )}

        {activeProfile && (
          <div className="glass animate-fade-up">
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>Pregnancy Profile</div>
                <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
                  Status: <span className="status-badge" style={{ marginLeft: 8 }}>{activeProfile.status}</span>
                </div>
              </div>
              <button 
                onClick={() => setShowNewProfileModal(true)} 
                className="btn btn-secondary btn-sm"
                disabled={activeProfile.status === "ACTIVE"}
              >
                Start New Pregnancy
              </button>
            </div>

            {/* TABS */}
            <div style={{ display: "flex", borderBottom: "1px solid var(--border-color)" }}>
              {["PROFILE", "ANC", "INTRAPARTUM", "POSTPARTUM"].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab as any)}
                  style={{
                    padding: "16px 24px",
                    background: "none",
                    border: "none",
                    borderBottom: activeTab === tab ? "2px solid var(--primary-color)" : "2px solid transparent",
                    color: activeTab === tab ? "var(--primary-color)" : "var(--text-muted)",
                    fontWeight: activeTab === tab ? 600 : 500,
                    cursor: "pointer",
                    fontSize: "0.95rem"
                  }}
                >
                  {tab === "PROFILE" ? "Profile & Vitals" : tab === "ANC" ? "Antenatal Visits" : tab === "INTRAPARTUM" ? "Labor & Delivery" : "Postnatal"}
                </button>
              ))}
            </div>

            {/* TAB CONTENT */}
            <div style={{ padding: "24px" }}>
              {activeTab === "PROFILE" && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px" }}>
                  <div>
                    <h4 style={{ marginBottom: 16, fontWeight: 600 }}>Obstetric History</h4>
                    <table className="emr-table">
                      <tbody>
                        <tr><td style={{ color: "var(--text-muted)", width: 150 }}>Gravida</td><td style={{ fontWeight: 600 }}>{activeProfile.gravida}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Para</td><td style={{ fontWeight: 600 }}>{activeProfile.para}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Abortions</td><td style={{ fontWeight: 600 }}>{activeProfile.abortions}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Living Children</td><td style={{ fontWeight: 600 }}>{activeProfile.living}</td></tr>
                      </tbody>
                    </table>
                  </div>
                  <div>
                    <h4 style={{ marginBottom: 16, fontWeight: 600 }}>Current Pregnancy Details</h4>
                    <table className="emr-table">
                      <tbody>
                        <tr><td style={{ color: "var(--text-muted)", width: 150 }}>LMP</td><td style={{ fontWeight: 600 }}>{activeProfile.lmp ? new Date(activeProfile.lmp).toLocaleDateString() : "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>EDD</td><td style={{ fontWeight: 600 }}>{activeProfile.edd ? new Date(activeProfile.edd).toLocaleDateString() : "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Blood Group / Rh</td><td style={{ fontWeight: 600 }}>{activeProfile.bloodGroup || "—"} {activeProfile.rhesus}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Genotype</td><td style={{ fontWeight: 600 }}>{activeProfile.genotype || "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>HIV Status</td><td style={{ fontWeight: 600 }}>{activeProfile.hivStatus || "—"}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === "ANC" && (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
                    <h4 style={{ fontWeight: 600 }}>Antenatal Visits</h4>
                  </div>
                  {activeProfile.antenatalVisits?.length > 0 ? (
                    <div style={{ overflowX: "auto" }}>
                      <table className="emr-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>EGA (Wks)</th>
                            <th>BP (mmHg)</th>
                            <th>Weight (kg)</th>
                            <th>Fundal Ht (cm)</th>
                            <th>FHR (bpm)</th>
                            <th>Presentation</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeProfile.antenatalVisits.map((v: any) => (
                            <tr key={v.id}>
                              <td>{new Date(v.date).toLocaleDateString()}</td>
                              <td>{v.gestationalAgeWeeks || "—"}</td>
                              <td>{v.bloodPressure || "—"}</td>
                              <td>{v.weight || "—"}</td>
                              <td>{v.fundalHeight || "—"}</td>
                              <td>{v.fetalHeartRate || "—"}</td>
                              <td>{v.presentation || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p style={{ color: "var(--text-muted)" }}>No ANC visits recorded yet.</p>
                  )}
                </div>
              )}

              {activeTab === "INTRAPARTUM" && (
                <div>
                  <h4 style={{ marginBottom: 16, fontWeight: 600 }}>Delivery Record</h4>
                  {activeProfile.deliveryRecord ? (
                    <table className="emr-table" style={{ width: "100%", maxWidth: 600 }}>
                      <tbody>
                        <tr><td style={{ color: "var(--text-muted)", width: 200 }}>Delivery Date</td><td style={{ fontWeight: 600 }}>{activeProfile.deliveryRecord.deliveryDate ? new Date(activeProfile.deliveryRecord.deliveryDate).toLocaleString() : "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Mode of Delivery</td><td style={{ fontWeight: 600 }}>{activeProfile.deliveryRecord.modeOfDelivery || "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Baby Sex</td><td style={{ fontWeight: 600 }}>{activeProfile.deliveryRecord.babySex || "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Birth Weight (kg)</td><td style={{ fontWeight: 600 }}>{activeProfile.deliveryRecord.birthWeight || "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>APGAR Score</td><td style={{ fontWeight: 600 }}>1m: {activeProfile.deliveryRecord.apgar1 || "—"} | 5m: {activeProfile.deliveryRecord.apgar5 || "—"}</td></tr>
                        <tr><td style={{ color: "var(--text-muted)" }}>Maternal Complications</td><td style={{ fontWeight: 600 }}>{activeProfile.deliveryRecord.maternalComplications || "None"}</td></tr>
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ color: "var(--text-muted)" }}>No delivery record yet.</p>
                  )}
                </div>
              )}

              {activeTab === "POSTPARTUM" && (
                <div>
                  <h4 style={{ marginBottom: 16, fontWeight: 600 }}>Postnatal Visits</h4>
                  {activeProfile.postpartumVisits?.length > 0 ? (
                    <table className="emr-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Fundus</th>
                          <th>Lochia</th>
                          <th>Breastfeeding</th>
                          <th>Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeProfile.postpartumVisits.map((v: any) => (
                          <tr key={v.id}>
                            <td>{new Date(v.date).toLocaleDateString()}</td>
                            <td>{v.fundus || "—"}</td>
                            <td>{v.lochia || "—"}</td>
                            <td>{v.breastfeedingStatus || "—"}</td>
                            <td>{v.notes || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ color: "var(--text-muted)" }}>No postnatal visits recorded yet.</p>
                  )}
                </div>
              )}

            </div>
          </div>
        )}

      </div>

      {/* New Profile Modal */}
      {showNewProfileModal && (
        <div className="modal-overlay">
          <div className="modal-content animate-zoom-in" style={{ maxWidth: 600 }}>
            <h3 style={{ fontSize: "1.2rem", fontWeight: 600, marginBottom: 16 }}>Register New Pregnancy</h3>
            <form onSubmit={handleCreateProfile} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <label className="form-label">Gravida (Total Pregnancies)</label>
                  <input type="number" name="gravida" className="form-control" defaultValue={1} required />
                </div>
                <div>
                  <label className="form-label">Para (Viable Births)</label>
                  <input type="number" name="para" className="form-control" defaultValue={0} required />
                </div>
                <div>
                  <label className="form-label">Abortions/Miscarriages</label>
                  <input type="number" name="abortions" className="form-control" defaultValue={0} required />
                </div>
                <div>
                  <label className="form-label">Living Children</label>
                  <input type="number" name="living" className="form-control" defaultValue={0} required />
                </div>
                <div>
                  <label className="form-label">LMP (Last Menstrual Period)</label>
                  <input type="date" name="lmp" className="form-control" />
                </div>
                <div>
                  <label className="form-label">EDD (Estimated Delivery Date)</label>
                  <input type="date" name="edd" className="form-control" />
                </div>
                <div>
                  <label className="form-label">Blood Group</label>
                  <select name="bloodGroup" className="form-control">
                    <option value="">Select...</option>
                    <option value="A">A</option>
                    <option value="B">B</option>
                    <option value="AB">AB</option>
                    <option value="O">O</option>
                  </select>
                </div>
                <div>
                  <label className="form-label">Rhesus Factor</label>
                  <select name="rhesus" className="form-control">
                    <option value="">Select...</option>
                    <option value="+">Positive (+)</option>
                    <option value="-">Negative (-)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="form-label">Notes</label>
                <textarea name="notes" className="form-control" rows={3}></textarea>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 16 }}>
                <button type="button" onClick={() => setShowNewProfileModal(false)} className="btn btn-secondary">Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={createProfileMutation.isPending}>
                  {createProfileMutation.isPending ? "Creating..." : "Create Profile"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
