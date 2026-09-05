"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { MedicalReportModal } from "./MedicalReportModal";
import { BirthCertificateModal } from "./BirthCertificateModal";
import { DeathCertificateModal } from "./DeathCertificateModal";
import { PrintableCertificate } from "./PrintableCertificate";
import { useAuthStore } from "@/store/authStore";

// Shared by /doctor/certificates and /reception/certificates — same registry, same
// data, just viewed from two different routes so each role gets its own nav entry
// and URL rather than a receptionist landing inside a /doctor/* route. The
// role-conditional buttons below (hiding doctor-only actions for RECEPTIONIST)
// already make this safe to render unmodified from either route.
export function CertificatesRegistry() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"MEDICAL_REPORT" | "BIRTH" | "DEATH">("MEDICAL_REPORT");
  const [search, setSearch] = useState("");

  const [showMedicalReportModal, setShowMedicalReportModal] = useState(false);
  const [showBirthCertModal, setShowBirthCertModal] = useState(false);
  const [showDeathCertModal, setShowDeathCertModal] = useState(false);

  const [printableCert, setPrintableCert] = useState<{ type: "MEDICAL_REPORT" | "BIRTH" | "DEATH"; data: any } | null>(null);

  // Queries for each certificate category
  const { data: medicalReports = [], isLoading: loadingReports } = useQuery({
    queryKey: ["certificates-medical-reports", search],
    queryFn: () => api.get(`/certificates/medical-reports?q=${search}`).then((r) => r.data),
    enabled: activeTab === "MEDICAL_REPORT",
  });

  const { data: birthCertificates = [], isLoading: loadingBirth } = useQuery({
    queryKey: ["certificates-birth", search],
    queryFn: () => api.get(`/certificates/birth-certificates?q=${search}`).then((r) => r.data),
    enabled: activeTab === "BIRTH",
  });

  const { data: deathCertificates = [], isLoading: loadingDeath } = useQuery({
    queryKey: ["certificates-death", search],
    queryFn: () => api.get(`/certificates/death-certificates?q=${search}`).then((r) => r.data),
    enabled: activeTab === "DEATH",
  });

  return (
    <>
      <TopBar title="Certificates & Clinical Documentation" subtitle="Issue, manage, and print official hospital certificates" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          {/* Header Bar */}
          <div
            style={{
              padding: "20px 24px",
              borderBottom: "1px solid var(--border-color)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 16,
            }}
          >
            <div>
              <div className="section-title">Certificates Registry & Documentation</div>
              <div className="section-subtitle">
                Official letterhead documents with medical officer signatures & verification stamps
              </div>
            </div>

            <div style={{ display: "flex", gap: 12 }}>
              {user?.role !== "RECEPTIONIST" && (
                <button className="btn btn-primary btn-sm" onClick={() => setShowMedicalReportModal(true)}>
                  📝 Issue Medical Report
                </button>
              )}
              <button className="btn btn-secondary btn-sm" onClick={() => setShowBirthCertModal(true)} style={{ borderColor: "var(--teal-500)", color: "var(--teal-400)" }}>
                👶 Issue Birth Cert
              </button>
              {user?.role !== "RECEPTIONIST" && (
                <button className="btn btn-secondary btn-sm" onClick={() => setShowDeathCertModal(true)} style={{ borderColor: "var(--red-500)", color: "var(--red-400)" }}>
                  🕊️ Issue Death Cert
                </button>
              )}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div style={{ display: "flex", borderBottom: "1px solid var(--border-color)", padding: "0 24px", background: "rgba(255,255,255,0.01)" }}>
            {[
              { id: "MEDICAL_REPORT", label: "📝 Medical Reports & Fitness", count: medicalReports.length },
              { id: "BIRTH", label: "👶 Birth Certificates", count: birthCertificates.length },
              { id: "DEATH", label: "🕊️ Death Certificates", count: deathCertificates.length },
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

          {/* Search Toolbar */}
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <input
              type="text"
              className="form-control"
              placeholder="🔍 Search registry by patient name, certificate number, or hospital ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ maxWidth: 480 }}
            />
          </div>

          {/* 1. MEDICAL REPORTS TABLE */}
          {activeTab === "MEDICAL_REPORT" && (
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Ref No.</th>
                    <th>Patient Name</th>
                    <th>Report Type</th>
                    <th>Payment Status</th>
                    <th>Doctor</th>
                    <th>Issued Date</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingReports && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Searching reports...</td>
                    </tr>
                  )}
                  {!loadingReports && medicalReports.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No medical reports issued yet.</td>
                    </tr>
                  )}
                  {medicalReports.map((r: any) => {
                    const isPaid = r.paymentStatus === "PAID" || r.status === "ISSUED";
                    return (
                      <tr key={r.id}>
                        <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 700 }}>{r.certificateNo}</td>
                        <td>
                          <strong>{r.patient?.firstName} {r.patient?.lastName}</strong>
                          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{r.patient?.hospitalNumber}</div>
                        </td>
                        <td>
                          <span className="badge badge-teal" style={{ fontSize: "0.75rem" }}>{r.reportType.replace(/_/g, " ")}</span>
                          {r.sickLeaveDays && (
                            <div style={{ fontSize: "0.75rem", color: "var(--amber-400)", marginTop: 2 }}>
                              Sick Leave: {r.sickLeaveDays} days
                            </div>
                          )}
                        </td>
                        <td>
                          {isPaid ? (
                            <span className="badge badge-green" style={{ fontSize: "0.75rem" }}>✅ PAID & CLEARED</span>
                          ) : (
                            <span className="badge badge-amber" style={{ fontSize: "0.75rem" }}>⏳ PENDING PAYMENT</span>
                          )}
                        </td>
                        <td>Dr. {r.doctor?.firstName} {r.doctor?.lastName}</td>
                        <td style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                          {new Date(r.createdAt).toLocaleDateString("en-GB")}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            className={`btn ${isPaid ? "btn-secondary" : "btn-disabled"} btn-sm`}
                            disabled={!isPaid && user?.role !== "ADMIN" && user?.role !== "PROPRIETOR"}
                            onClick={() => {
                              if (!isPaid && user?.role !== "ADMIN" && user?.role !== "PROPRIETOR") {
                                alert("This report requires payment at Cashier before it can be printed or shared.");
                                return;
                              }
                              setPrintableCert({ type: "MEDICAL_REPORT", data: r });
                            }}
                          >
                            🖨️ View & Print
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* 2. BIRTH CERTIFICATES TABLE */}
          {activeTab === "BIRTH" && (
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Cert No.</th>
                    <th>Child Name</th>
                    <th>Date & Time of Birth</th>
                    <th>Sex / Weight</th>
                    <th>Mother & Father</th>
                    <th>Attending Doctor</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingBirth && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Searching birth certificates...</td>
                    </tr>
                  )}
                  {!loadingBirth && birthCertificates.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No birth certificates issued yet.</td>
                    </tr>
                  )}
                  {birthCertificates.map((c: any) => (
                    <tr key={c.id}>
                      <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 700 }}>{c.certificateNo}</td>
                      <td><strong>{c.childName}</strong></td>
                      <td>
                        {new Date(c.dateOfBirth).toLocaleDateString("en-GB")}
                        {c.timeOfBirth && <span style={{ color: "var(--text-muted)", marginLeft: 6 }}>({c.timeOfBirth})</span>}
                      </td>
                      <td>{c.sex} • {c.birthWeightKg ? `${c.birthWeightKg} kg` : "—"}</td>
                      <td>
                        <div>Mother: <strong>{c.motherName}</strong></div>
                        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Father: {c.fatherName || "—"}</div>
                      </td>
                      <td>{c.attendingDoctor ? `Dr. ${c.attendingDoctor.firstName} ${c.attendingDoctor.lastName}` : "—"}</td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setPrintableCert({ type: "BIRTH", data: c })}
                        >
                          🖨️ View & Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 3. DEATH CERTIFICATES TABLE */}
          {activeTab === "DEATH" && (
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Reg No.</th>
                    <th>Deceased Patient</th>
                    <th>Date & Time of Death</th>
                    <th>Immediate Cause</th>
                    <th>Manner of Death</th>
                    <th>Certifying Doctor</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingDeath && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Searching death certificates...</td>
                    </tr>
                  )}
                  {!loadingDeath && deathCertificates.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No death certificates issued yet.</td>
                    </tr>
                  )}
                  {deathCertificates.map((c: any) => (
                    <tr key={c.id}>
                      <td style={{ fontFamily: "monospace", color: "var(--red-400)", fontWeight: 700 }}>{c.certificateNo}</td>
                      <td>
                        <strong>{c.patient?.firstName} {c.patient?.lastName}</strong>
                        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{c.patient?.hospitalNumber}</div>
                      </td>
                      <td>
                        {new Date(c.dateOfDeath).toLocaleDateString("en-GB")}
                        {c.timeOfDeath && <span style={{ color: "var(--text-muted)", marginLeft: 6 }}>({c.timeOfDeath})</span>}
                      </td>
                      <td style={{ maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: "0.85rem" }}>
                        {c.immediateCause}
                      </td>
                      <td><span className="badge badge-amber">{c.mannerOfDeath}</span></td>
                      <td>Dr. {c.certifyingDoctor?.firstName} {c.certifyingDoctor?.lastName}</td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setPrintableCert({ type: "DEATH", data: c })}
                        >
                          🖨️ View & Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Creation Modals */}
      {showMedicalReportModal && (
        <MedicalReportModal
          onClose={() => setShowMedicalReportModal(false)}
          onSuccess={(newReport) => {
            setShowMedicalReportModal(false);
            queryClient.invalidateQueries({ queryKey: ["certificates-medical-reports"] });
            setPrintableCert({ type: "MEDICAL_REPORT", data: newReport });
          }}
        />
      )}

      {showBirthCertModal && (
        <BirthCertificateModal
          onClose={() => setShowBirthCertModal(false)}
          onSuccess={(newCert) => {
            setShowBirthCertModal(false);
            queryClient.invalidateQueries({ queryKey: ["certificates-birth"] });
            setPrintableCert({ type: "BIRTH", data: newCert });
          }}
        />
      )}

      {showDeathCertModal && (
        <DeathCertificateModal
          onClose={() => setShowDeathCertModal(false)}
          onSuccess={(newCert) => {
            setShowDeathCertModal(false);
            queryClient.invalidateQueries({ queryKey: ["certificates-death"] });
            setPrintableCert({ type: "DEATH", data: newCert });
          }}
        />
      )}

      {/* Print Document Modal */}
      {printableCert && (
        <PrintableCertificate
          type={printableCert.type}
          data={printableCert.data}
          onClose={() => setPrintableCert(null)}
        />
      )}
    </>
  );
}
