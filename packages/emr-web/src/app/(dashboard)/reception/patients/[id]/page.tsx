"use client";
import { formatAge, isPaediatric } from "@emr/shared";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import toast from "react-hot-toast";
import { LegacyDocumentsSection } from "@/components/LegacyDocumentsSection";
import { DebtBadge, DebtBanner } from "@/components/DebtBadge";
import { useDebtors } from "@/hooks/useDebtors";

export default function PatientProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { getDebt } = useDebtors();

  const { data: patient, isLoading } = useQuery({
    queryKey: ["patient", id],
    queryFn: () => api.get(`/patients/${id}`).then((r) => r.data),
  });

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

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const hasActiveVisit = (patient.visits || []).some((v: any) => {
    const isToday = new Date(v.visitDate) >= startOfToday;
    const isWaiting = ["WAITING_TRIAGE", "WAITING_DOCTOR", "WITH_DOCTOR"].includes(v.status);
    return isToday && isWaiting;
  });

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
                <span className={`badge ${patient.familyApprovalStatus === "PENDING" ? "badge-slate" : patient.paymentType === "INSURANCE" ? "badge-teal" : ((patient.paymentType === "FAMILY_DEFERRED" || patient.paymentType === "CORPORATE_DEFERRED") || patient.paymentType === "FAMILY_ACCOUNT") ? "badge-amber" : "badge-slate"}`}>
                  {patient.familyApprovalStatus === "PENDING" ? "OUT OF POCKET (PENDING FAMILY APPROVAL)" : patient.paymentType.replace(/_/g, " ")}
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
          <div style={{ display: "flex", gap: 10 }}>
            {hasActiveVisit ? (
              <button
                className="btn btn-secondary"
                disabled
                style={{ opacity: 0.5, cursor: "not-allowed" }}
                title="Patient is already in queue"
              >
                Check In (In Queue)
              </button>
            ) : (
              <button
                className="btn btn-primary"
                onClick={async () => {
                  const debt = getDebt(patient.id);
                  if (debt && !window.confirm(`${patient.firstName} ${patient.lastName} owes the hospital ${fmt(debt.amount)} across ${debt.invoiceCount} unpaid invoice(s).\n\nRefer them to the cashier first. Check in anyway?`)) return;
                  try {
                    await api.post("/visits", { patientId: patient.id, type: "OUTPATIENT" });
                    window.location.href = "/reception";
                  } catch (err: any) {
                    toast.error(err.response?.data?.error || "Failed to check in patient");
                  }
                }}
              >
                ✅ Check In
              </button>
            )}
            <Link href={`/reception/patients/${id}/edit`} className="btn btn-secondary">✏️ Edit</Link>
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
                  ["Beneficiary Type", patient.corporateRelationship ? patient.corporateRelationship.charAt(0) + patient.corporateRelationship.slice(1).toLowerCase() : null],
                  ...(patient.corporateRelationship && patient.corporateRelationship !== "STAFF" ? [["Name of Staff", patient.corporateStaffName]] : []),
                  ["Cost Center", patient.corporateCostCenter],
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

        <LegacyDocumentsSection patientId={id} />
      </div>
    </>
  );
}
