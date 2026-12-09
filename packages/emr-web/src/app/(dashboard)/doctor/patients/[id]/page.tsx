"use client";
import { formatAge, isPaediatric } from "@emr/shared";
import { GrowthCharts } from "@/components/GrowthCharts";
import { ImmunisationPanel } from "@/components/ImmunisationPanel";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge, DebtBanner } from "@/components/DebtBadge";
import { useAuthStore } from "@/store/authStore";
import ConsentHistoryPanel from "@/components/consent/ConsentHistoryPanel";
import { PatientHistoryModal } from "@/components/PatientHistoryModal";
import { LegacyDocumentsSection } from "@/components/LegacyDocumentsSection";
import { ScanImage } from "@/components/ScanImage";
import { RadiologyImageViewer, RadiologyImageItem } from "@/components/radiology/RadiologyImageViewer";
import { getPatientFractures } from "@/lib/api/fractures";
import { FractureChartForm } from "@/components/fractures/FractureChartForm";
import { FractureFollowUp } from "@/components/fractures/FractureFollowUp";

export default function DoctorPatientProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [scanViewer, setScanViewer] = useState<{ images: RadiologyImageItem[]; index: number; title: string } | null>(null);
  const [fractureEncounterId, setFractureEncounterId] = useState<string | null>(null);

  const { data: patient, isLoading } = useQuery({
    queryKey: ["patient", id],
    queryFn: () => api.get(`/patients/${id}`).then((r) => r.data),
  });

  const { data: visits = [] } = useQuery({
    queryKey: ["patient-visits", id],
    queryFn: () => api.get(`/visits?patientId=${id}`).then((r) => r.data),
  });

  const { data: patientFractures = [] } = useQuery({
    queryKey: ["patient-fractures", id],
    queryFn: () => getPatientFractures(id as string),
    enabled: !!id,
  });

  const activeVisit = visits.find((v: any) =>
    v.status === "WAITING_DOCTOR" || 
    (v.status === "WITH_DOCTOR" && (!v.encounter || v.encounter.status === "DRAFT"))
  );
  
  const isContinuing = !!activeVisit;

  if (isLoading) {
    return (
      <>
        <TopBar title="Patient Profile" />
        <div className="page-content">
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="skeleton" style={{ height: 100, borderRadius: "var(--radius-lg)" }} />
            ))}
          </div>
        </div>
      </>
    );
  }

  if (!patient) {
    return (
      <>
        <TopBar title="Patient Not Found" />
        <div className="page-content" style={{ textAlign: "center", color: "var(--text-muted)", padding: "80px 0" }}>Patient not found.</div>
      </>
    );
  }

  const calcAge = (dob: string | null, estimated?: boolean) => formatAge(dob, { estimated });

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
  const statusColor: Record<string, string> = { PAID: "badge-green", PARTIAL: "badge-teal", ISSUED: "badge-amber" };

  return (
    <>
      <TopBar
        title={(patient.firstName + ' ' + patient.lastName)}
        subtitle={`${patient.hospitalNumber} · ${calcAge(patient.dob, patient.dobEstimated)} · ${patient.gender || "—"}`}
      />
      <div className="page-content">
        <DebtBanner patientId={patient.id} />

        {/* Header card */}
        <div className="glass animate-fade-up" style={{ padding: "24px 28px", marginBottom: 20, display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
            <div style={{ width: 64, height: 64, borderRadius: "50%", background: "linear-gradient(135deg, var(--teal-500), var(--teal-600))", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.5rem", fontWeight: 700, flexShrink: 0 }}>
              {(patient.firstName + ' ' + patient.lastName).charAt(0)}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: "1.25rem" }}>{(patient.firstName + ' ' + patient.lastName)}</div>
              <div style={{ color: "var(--teal-400)", fontFamily: "monospace", fontSize: "0.9rem", fontWeight: 600 }}>{patient.hospitalNumber}</div>
              <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
                <span className={`badge ${patient.paymentType === "INSURANCE" ? "badge-teal" : (patient.paymentType === "FAMILY_DEFERRED" || patient.paymentType === "CORPORATE_DEFERRED") ? "badge-amber" : "badge-slate"}`}>
                  {patient.paymentType.replace(/_/g, " ")}
                </span>
                {patient.paymentType === "INSURANCE" && patient.hmoCompany && (
                  <span className="badge badge-slate">{patient.hmoCompany.name}</span>
                )}
                {(patient.paymentType === "FAMILY_DEFERRED" || patient.paymentType === "FAMILY_ACCOUNT") && patient.familyProfile && (
                  <span className="badge badge-slate">{patient.familyProfile.familyName}</span>
                )}
                {patient.paymentType === "CORPORATE_DEFERRED" && patient.corporateOrganization && (
                  <span className="badge badge-slate">{patient.corporateOrganization.name}</span>
                )}
                {/* FAMILY_DEFERRED/CORPORATE_DEFERRED patients have no personal balance —
                    their spending pools onto the family/org above, so its own balance is
                    shown here instead of a stale, never-updated per-patient figure. */}
                {patient.paymentType === "FAMILY_DEFERRED" && patient.familyProfile && Number(patient.familyProfile.accountBalance) < 0 && (
                  <span className="badge badge-red">Family Owes: {fmt(Math.abs(patient.familyProfile.accountBalance))}</span>
                )}
                {patient.paymentType === "CORPORATE_DEFERRED" && patient.corporateOrganization && Number(patient.corporateOrganization.accountBalance) < 0 && (
                  <span className="badge badge-red">Org Owes: {fmt(Math.abs(patient.corporateOrganization.accountBalance))}</span>
                )}
                <DebtBadge patientId={patient.id} />
              </div>
            </div>
          </div>
          {/* Doctors actions */}
          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn btn-secondary" onClick={() => setShowHistoryModal(true)}>
              📖 View Medical History
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                if (activeVisit) {
                  router.push(`/doctor/encounter/new?patientId=${patient.id}&visitId=${activeVisit.id}`);
                } else {
                  router.push(`/doctor/encounter/new?patientId=${patient.id}`);
                }
              }}
              style={{ fontWeight: 600 }}
            >
              {isContinuing ? "Continue Consultation" : "Start Consultation"}
            </button>
          </div>
        </div>

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>

          {/* Personal Info */}
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <div className="section-title" style={{ marginBottom: 16 }}>Personal Information</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                ["Date of Birth", patient.dob ? new Date(patient.dob).toLocaleDateString("en-GB") : "Not recorded"],
                ["Age", calcAge(patient.dob, patient.dobEstimated)],
                ["Gender", patient.gender || "Not recorded"],
                ["Phone", patient.phone || "Not recorded"],
                ["Email", patient.email || "Not recorded"],
                ["Address", [patient.address, patient.city, patient.state].filter(Boolean).join(", ") || "Not recorded"],
                ...(patient.legacyHospitalNumber ? [["Legacy Hospital Number", patient.legacyHospitalNumber]] : []),
              ].map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{k}</span>
                  <span style={{ color: "var(--text-primary)", fontSize: "0.85rem", fontWeight: 500, textAlign: "right", maxWidth: "60%" }}>{v}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Next of Kin & Insurance */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="glass animate-fade-up" style={{ padding: 24 }}>
              <div className="section-title" style={{ marginBottom: 16 }}>{isPaediatric(patient.dob) ? "Parent / Guardian" : "Next of Kin"}</div>
              {patient.guardian && (
                <div style={{ fontSize: "0.8rem", marginBottom: 8 }}>
                  🔗 Linked record: <strong>{patient.guardian.firstName} {patient.guardian.lastName}</strong>{" "}
                  <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{patient.guardian.hospitalNumber}</span>
                </div>
              )}
              {[
                ["Name", patient.nextOfKinFirstName],
                ["Phone", patient.nextOfKinPhone],
                ["Relationship", patient.nextOfKinRelationship],
              ].map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", fontSize: "0.85rem" }}>
                  <span style={{ color: "var(--text-muted)" }}>{k}</span>
                  <span style={{ fontWeight: 500 }}>{v || "—"}</span>
                </div>
              ))}
            </div>
            {patient.paymentType === "INSURANCE" && (
              <div className="glass animate-fade-up" style={{ padding: 24 }}>
                <div className="section-title" style={{ marginBottom: 16 }}>Insurance Details</div>
                {[
                  ["Provider", patient.insuranceProvider],
                  ["Policy No.", patient.insurancePolicyNo],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", fontSize: "0.85rem" }}>
                    <span style={{ color: "var(--text-muted)" }}>{k}</span>
                    <span style={{ fontWeight: 500 }}>{v || "—"}</span>
                  </div>
                ))}
              </div>
            )}
            {patient.paymentType === "CORPORATE_DEFERRED" && (
              <div className="glass animate-fade-up" style={{ padding: 24 }}>
                <div className="section-title" style={{ marginBottom: 16 }}>Corporate Details</div>
                {[
                  ["Organization", patient.corporateOrganization?.name],
                  ["ID Number", patient.corporateIdNumber],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", fontSize: "0.85rem" }}>
                    <span style={{ color: "var(--text-muted)" }}>{k}</span>
                    <span style={{ fontWeight: 500 }}>{v || "—"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Past Clinical Encounters */}
        {patient.encounters?.length > 0 && (
          <div className="glass animate-fade-up" style={{ marginTop: 20, padding: "24px" }}>
            <div className="section-title" style={{ marginBottom: 16 }}>Past Clinical Encounters (Progress Notes)</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {patient.encounters.filter((e: any) => e.status !== "DRAFT").map((enc: any) => (
                <div key={enc.id} style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: 8, padding: 16 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12, borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: 8 }}>
                    <div>
                      <span style={{ fontWeight: 600, color: "var(--teal-400)" }}>{new Date(enc.createdAt).toLocaleDateString("en-GB")}</span>
                      <span style={{ marginLeft: 12, fontSize: "0.85rem", color: "var(--text-muted)" }}>{enc.type} • {enc.consultationType || "General"}</span>
                    </div>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                      Dr. {enc.doctor ? enc.doctor.firstName + " " + enc.doctor.lastName : "Unknown"}
                    </div>
                  </div>
                  
                  {/* Fractures charted on this note */}
                  {(() => {
                    const encFractures = patientFractures.filter((f: any) => f.encounterId === enc.id);
                    const canChart = user?.role === "DOCTOR" && enc.status !== "LOCKED";
                    return (
                      <div style={{ marginBottom: 12 }}>
                        {encFractures.length > 0 && (
                          <div style={{ marginBottom: 8 }}>
                            <strong style={{ fontSize: "0.8rem", textTransform: "uppercase", color: "var(--text-secondary)" }}>🦴 Fractures charted:</strong>
                            <div style={{ marginTop: 4 }}>
                              {encFractures.map((f: any) => (
                                <FractureFollowUp
                                  key={f.id}
                                  record={f}
                                  canEdit={user?.role === "DOCTOR"}
                                  onUpdated={() => queryClient.invalidateQueries({ queryKey: ["patient-fractures", id] })}
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        {canChart && fractureEncounterId !== enc.id && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFractureEncounterId(enc.id)}>+ Chart fracture</button>
                        )}
                        {user?.role === "DOCTOR" && enc.status === "LOCKED" && (
                          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>This note is locked. Fractures can no longer be added to it.</div>
                        )}
                        {fractureEncounterId === enc.id && (
                          <div style={{ marginTop: 8 }}>
                            <FractureChartForm
                              patientId={id as string}
                              encounterId={enc.id}
                              onSaved={() => {
                                setFractureEncounterId(null);
                                queryClient.invalidateQueries({ queryKey: ["patient-fractures", id] });
                              }}
                              onCancel={() => setFractureEncounterId(null)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {enc.historyOfPresentingComplaint && (
                    <div style={{ marginBottom: 12 }}>
                      <strong style={{ fontSize: "0.8rem", textTransform: "uppercase", color: "var(--text-secondary)" }}>History:</strong>
                      <div style={{ fontSize: "0.9rem", marginTop: 4 }}>{enc.historyOfPresentingComplaint}</div>
                    </div>
                  )}

                  {enc.problemList && Array.isArray(enc.problemList) && enc.problemList.length > 0 && (
                    <div style={{ marginBottom: 12 }}>
                      <strong style={{ fontSize: "0.8rem", textTransform: "uppercase", color: "var(--text-secondary)" }}>Problem List / Diagnosis:</strong>
                      <ul style={{ margin: "4px 0 0 0", paddingLeft: 20, fontSize: "0.9rem" }}>
                        {enc.problemList.map((p: any, i: number) => <li key={i}>{p.diagnosis || p.name || p}</li>)}
                      </ul>
                    </div>
                  )}

                  {enc.investigations && enc.investigations.length > 0 && (
                    <div style={{ marginBottom: 16 }}>
                      <strong style={{ fontSize: "0.8rem", textTransform: "uppercase", color: "var(--teal-500)", display: "block", marginBottom: 8 }}>
                        🔬 Investigation & Diagnostic Results ({enc.investigations.length}):
                      </strong>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {enc.investigations.map((inv: any) => {
                          const cat = (inv.service?.category || "").toUpperCase();
                          const isObs = cat === "ULTRASOUND" || cat.includes("OBSTETRIC") || cat.includes("ULTRASOUND");
                          const isRad = cat === "RADIOLOGY" || cat === "IMAGING" || cat === "X-RAY" || cat === "CT" || cat === "MRI";
                          const categoryLabel = isObs ? "👶 Ultrasound" : (isRad ? "🩻 Radiology" : "🧪 Laboratory");

                          return (
                            <div key={inv.id} style={{ background: "rgba(20, 184, 166, 0.05)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(20, 184, 166, 0.15)" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
                                <div>
                                  <strong style={{ fontSize: "0.88rem" }}>{inv.service?.name}</strong>
                                  <span style={{ marginLeft: 8, fontSize: "0.68rem", padding: "2px 6px", borderRadius: 4, background: "rgba(20,184,166,0.15)", color: "var(--teal-400)", fontWeight: 700 }}>
                                    {categoryLabel}
                                  </span>
                                </div>
                                <span className={`badge ${inv.status === "COMPLETED" ? "badge-green" : "badge-amber"}`} style={{ fontSize: "0.7rem" }}>{inv.status}</span>
                              </div>

                              {(inv.status === "COMPLETED" || inv.status === "PARTIAL") ? (
                                <div>
                                  {inv.result && (
                                    <div style={{ fontSize: "0.85rem", color: "var(--text-primary)", whiteSpace: "pre-wrap", background: "rgba(0,0,0,0.15)", padding: "8px 10px", borderRadius: 6, marginBottom: inv.resultData ? 6 : 0, lineHeight: 1.5 }}>
                                      {inv.result}
                                    </div>
                                  )}

                                  {/* Lab parameters */}
                                  {inv.resultData?.parameters && Array.isArray(inv.resultData.parameters) && (
                                    <div style={{ marginTop: 6, fontSize: "0.8rem" }}>
                                      <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                        <tbody>
                                          {inv.resultData.parameters.map((p: any, idx: number) => (
                                            <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                                              <td style={{ padding: "3px 0", color: "var(--text-muted)" }}>{p.name}</td>
                                              <td style={{ padding: "3px 0", fontWeight: 700, textAlign: "right", color: "var(--teal-400)" }}>{p.value} {p.unit || ""}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}

                                  {/* Scan images preview */}
                                  {inv.resultData?.images && Array.isArray(inv.resultData.images) && inv.resultData.images.length > 0 && (
                                    <div style={{ display: "flex", gap: 8, marginTop: 8, overflowX: "auto" }}>
                                      {inv.resultData.images.map((img: any, imgIdx: number) => (
                                        <button
                                          key={imgIdx}
                                          type="button"
                                          onClick={() => setScanViewer({ images: inv.resultData.images, index: imgIdx, title: inv.service?.name || "Scan" })}
                                          title={img.caption || img.name}
                                          style={{ display: "inline-block", padding: 0, background: "none", border: "none", cursor: "pointer" }}
                                        >
                                          {img.isDicom ? (
                                            <div style={{ width: 60, height: 60, borderRadius: 4, border: "1px solid var(--teal-500)", background: "#0f172a", color: "#38bdf8", fontSize: "0.65rem", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                              DICOM
                                            </div>
                                          ) : (
                                            <ScanImage src={img.url} mimeType={img.mimeType} alt={img.name} style={{ width: 60, height: 60, objectFit: "cover", borderRadius: 4, border: "1px solid var(--teal-500)" }} />
                                          )}
                                        </button>
                                      ))}
                                    </div>
                                  )}

                                  {/* Notes */}
                                  {inv.notes && (
                                    <div style={{ marginTop: 6, fontSize: "0.78rem", color: "var(--text-muted)", fontStyle: "italic" }}>
                                      Note: {inv.notes}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", fontStyle: "italic" }}>
                                  Awaiting result...
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {enc.managementPlan && (
                    <div style={{ marginTop: 12 }}>
                      <strong style={{ fontSize: "0.8rem", textTransform: "uppercase", color: "var(--text-secondary)" }}>Management Plan:</strong>
                      <div style={{ fontSize: "0.9rem", marginTop: 4 }}>{enc.managementPlan}</div>
                    </div>
                  )}
                </div>
              ))}
              {patient.encounters.filter((e: any) => e.status !== "DRAFT").length === 0 && (
                <div style={{ color: "var(--text-muted)", fontSize: "0.9rem", fontStyle: "italic" }}>No completed clinical notes available.</div>
              )}
            </div>
          </div>
        )}

        {/* Recent Visits */}
        {patient.visits?.length > 0 && (
          <div className="glass animate-fade-up" style={{ marginTop: 20, overflow: "hidden" }}>
            <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
              <div className="section-title">Recent Visits</div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr><th>Date</th><th>Queue #</th><th>Status</th><th>Doctor</th><th>BP</th><th>Pulse</th></tr>
                </thead>
                <tbody>
                  {patient.visits.map((v: any) => (
                    <tr key={v.id}>
                      <td>{new Date(v.visitDate).toLocaleDateString("en-GB")}</td>
                      <td>{v.queueNumber}</td>
                      <td><span style={{ fontSize: "0.8rem", color: "var(--teal-400)" }}>{v.status?.replace(/_/g, " ")}</span></td>
                      <td>{v.doctor ? v.doctor.firstName + ' ' + v.doctor.lastName : '—'}</td>
                      <td>{v.vitalSigns ? `${v.vitalSigns.bloodPressureSystolic}/${v.vitalSigns.bloodPressureDiastolic}` : "—"}</td>
                      <td>{v.vitalSigns?.pulseRate ? `${v.vitalSigns.pulseRate} bpm` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Recent Invoices */}
        {patient.invoices?.length > 0 && (
          <div className="glass animate-fade-up" style={{ marginTop: 16, overflow: "hidden" }}>
            <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
              <div className="section-title">Recent Invoices</div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr><th>Invoice No.</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {patient.invoices.map((inv: any) => (
                    <tr key={inv.id}>
                      <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{inv.invoiceNo}</td>
                      <td>{fmt(inv.totalAmount)}</td>
                      <td style={{ color: "var(--green-400)" }}>{fmt(inv.paidAmount)}</td>
                      <td style={{ color: Number(inv.balanceDue) > 0 ? "var(--red-400)" : "var(--green-400)", fontWeight: 600 }}>{fmt(inv.balanceDue)}</td>
                      <td><span className={`badge ${statusColor[inv.status] || "badge-slate"}`}>{inv.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {/* WHO growth charts — children under 16 */}
        {isPaediatric(patient.dob) && (
          <div className="glass animate-fade-up" style={{ marginTop: 16, padding: 20 }}>
            <div className="section-title" style={{ marginBottom: 12 }}>📈 Growth charts (WHO)</div>
            <GrowthCharts patientId={patient.id} />
          </div>
        )}
        {isPaediatric(patient.dob) && (
          <div className="glass animate-fade-up" style={{ marginTop: 16, padding: 20 }}>
            <div className="section-title" style={{ marginBottom: 12 }}>💉 Immunisations (recorded by nurses)</div>
            <ImmunisationPanel patientId={patient.id} />
          </div>
        )}
        {/* Consents */}
        <div id="consents" className="glass animate-fade-up" style={{ marginTop: 16, padding: 20 }}>
          <ConsentHistoryPanel
            patientId={id}
            patientName={`${patient.firstName} ${patient.lastName}`}
            canCreate={true}
          />
        </div>

        <LegacyDocumentsSection patientId={id} />
      </div>
      {showHistoryModal && (
        <PatientHistoryModal patientId={id} onClose={() => setShowHistoryModal(false)} />
      )}
      {scanViewer && (
        <RadiologyImageViewer
          images={scanViewer.images}
          initialIndex={scanViewer.index}
          title={scanViewer.title}
          onClose={() => setScanViewer(null)}
        />
      )}
    </>
  );
}
