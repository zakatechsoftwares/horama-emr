"use client";
import { formatAge } from "@emr/shared";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { DirectLabOrderModal } from "./DirectLabOrderModal";
import { ApplyMedicalReportModal } from "@/components/ApplyMedicalReportModal";
import toast from "react-hot-toast";
import { useDebtors } from "@/hooks/useDebtors";
import { useSessionState } from "@/hooks/useSessionState";

interface Patient { id: string; hospitalNumber: string; firstName: string; lastName: string;
  dob: string | null; dobEstimated?: boolean;
  gender: string | null;
  phone: string | null;
  paymentType: string;
  familyApprovalStatus?: string | null;
  outstandingBalance: number;
  familyProfile?: { accountBalance: number } | null;
  corporateOrganization?: { accountBalance: number } | null;
  createdAt: string;
  visits?: { id: string }[];
}

// FAMILY_DEFERRED/CORPORATE_DEFERRED patients have no personal balance — their
// spending pools onto the family/org's shared accountBalance instead (see
// chargeDeferredAccount on the backend). On top of that, any patient can owe unpaid
// out-of-pocket invoices (from /patients/debtors), which is the only debt every other
// payment type has — Patient.outstandingBalance is never written to, so it's not used.
function amountOwed(p: Patient, ownDebt: number): number {
  let pooled = 0;
  if (p.paymentType === "FAMILY_DEFERRED" && p.familyProfile && Number(p.familyProfile.accountBalance) < 0) {
    pooled = Math.abs(Number(p.familyProfile.accountBalance));
  } else if (p.paymentType === "CORPORATE_DEFERRED" && p.corporateOrganization && Number(p.corporateOrganization.accountBalance) < 0) {
    pooled = Math.abs(Number(p.corporateOrganization.accountBalance));
  }
  return pooled + ownDebt;
}

export default function PatientSearchPage() {
  const { getDebt } = useDebtors();
  const [q, setQ] = useSessionState("q", "");
  const [search, setSearch] = useSessionState("search", "");
  const [labOrderPatient, setLabOrderPatient] = useState<{ id: string; firstName: string; lastName: string } | null>(null);
  const [reportPatient, setReportPatient] = useState<{ id: string; firstName: string; lastName: string; hospitalNumber?: string } | null>(null);

  const { data, isFetching } = useQuery({
    queryKey: ["patients", search],
    queryFn: () => api.get(`/patients?q=${search}&limit=30`).then((r) => r.data),
    enabled: true,
  });

  const patients: Patient[] = data?.data || [];
  const total: number = data?.total || 0;

  const calcAge = (dob: string | null, estimated?: boolean) => formatAge(dob, { estimated });

  const payBadge: Record<string, string> = {
    OUT_OF_POCKET: "badge-slate",
    INSURANCE: "badge-teal",
    FAMILY_DEFERRED: "badge-amber", CORPORATE_DEFERRED: "badge-amber",
  };

  return (
    <>
      <TopBar title="Patient Search" subtitle="Find and manage patient records" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        {/* Search */}
        <div className="glass animate-fade-up" style={{ padding: 20, marginBottom: 16 }}>
          <form
            onSubmit={(e) => { e.preventDefault(); setSearch(q); }}
            style={{ display: "flex", gap: 12 }}
          >
            <input
              className="form-control"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name, hospital number, or phone..."
              style={{ flex: 1 }}
              autoFocus
            />
            <button type="submit" className="btn btn-primary">
              🔍 Search
            </button>
            {search && (
              <button type="button" className="btn btn-secondary" onClick={() => { setQ(""); setSearch(""); }}>
                ✕ Clear
              </button>
            )}
          </form>
        </div>

        </div>

        {/* Results */}
        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">
                {search ? `Results for "${search}"` : "All Patients"}
              </div>
              <div className="section-subtitle">
                {isFetching ? "Searching..." : `${total} patient${total !== 1 ? "s" : ""} found`}
              </div>
            </div>
            <Link href="/reception/register" className="btn btn-primary btn-sm">
              ➕ New Patient
            </Link>
          </div>

            <table className="emr-table">
              <thead>
                <tr>
                  <th>Hospital No.</th>
                  <th>Name</th>
                  <th>Age</th>
                  <th>Gender</th>
                  <th>Phone</th>
                  <th>Payment</th>
                  <th>Amount Owed</th>
                  <th>Registered</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {patients.length === 0 && !isFetching && (
                  <tr>
                    <td colSpan={9} style={{ textAlign: "center", color: "var(--text-muted)", padding: "60px 0" }}>
                      {search ? "No patients found matching your search" : "No patients registered yet"}
                    </td>
                  </tr>
                )}
                {patients.map((p) => {
                  const owed = amountOwed(p, getDebt(p.id)?.amount ?? 0);
                  return (
                  <tr key={p.id}>
                    <td style={{ fontFamily: "monospace", fontSize: "0.85rem", color: "var(--teal-400)", fontWeight: 700 }}>
                      {p.hospitalNumber}
                    </td>
                    <td>
                      {p.firstName} {p.lastName}
                      {owed > 0 && (
                        <span style={{ marginLeft: 8, padding: "2px 6px", fontSize: "0.65rem", background: "rgba(225, 29, 72, 0.15)", color: "var(--red-400)", borderRadius: 4, fontWeight: 700 }}>
                          DEBTOR
                        </span>
                      )}
                    </td>
                    <td>{calcAge(p.dob, p.dobEstimated)}</td>
                    <td style={{ color: "var(--text-muted)" }}>{p.gender || "—"}</td>
                    <td style={{ color: "var(--text-muted)" }}>{p.phone || "—"}</td>
                    <td>
                      <span className={`badge ${p.familyApprovalStatus === "PENDING" ? "badge-slate" : p.paymentType === "FAMILY_ACCOUNT" ? "badge-teal" : payBadge[p.paymentType] || "badge-slate"}`}>
                        {p.familyApprovalStatus === "PENDING" ? "OUT OF POCKET (PENDING FAMILY APPROVAL)" : p.paymentType.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td>
                      {owed > 0 ? (
                        <span style={{ color: "var(--red-400)", fontWeight: 600 }}>
                          ₦{owed.toLocaleString()}
                        </span>
                      ) : (
                        <span style={{ color: "var(--green-400)" }}>—</span>
                      )}
                    </td>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
                      {new Date(p.createdAt).toLocaleDateString("en-GB")}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Link href={`/reception/patients/${p.id}`} className="btn btn-secondary btn-sm">
                          View
                        </Link>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ borderColor: "var(--teal-500)", color: "var(--teal-400)" }}
                          onClick={() => setReportPatient(p)}
                        >
                          📄 Apply Medical Report
                        </button>
                        {(!p.visits || p.visits.length === 0) ? (
                          <>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={async () => {
                                const debt = getDebt(p.id);
                                if (debt && !window.confirm(`${p.firstName} ${p.lastName} owes the hospital ₦${debt.amount.toLocaleString()} across ${debt.invoiceCount} unpaid invoice(s).

Refer them to the cashier first. Check in anyway?`)) return;
                                try {
                                  await api.post("/visits", { patientId: p.id, type: "OUTPATIENT", doctorId: null });
                                  window.location.href = "/reception";
                                } catch (err: any) {
                                  toast.error(err.response?.data?.error || "Failed to check in patient");
                                }
                              }}
                            >
                              Check In
                            </button>
                            <button 
                              className="btn btn-secondary btn-sm"
                              style={{ borderColor: "var(--teal-500)", color: "var(--teal-400)" }}
                              onClick={() => setLabOrderPatient(p)}
                            >
                              🧪 Investigation Order
                            </button>
                          </>
                        ) : (
                          <button
                            className="btn btn-secondary btn-sm"
                            disabled
                            style={{ opacity: 0.5, cursor: "not-allowed" }}
                            title="Patient is already in queue"
                          >
                            Check In (In Queue)
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
        </div>
      </div>
      
      {labOrderPatient && (
        <DirectLabOrderModal
          patient={labOrderPatient}
          onClose={() => setLabOrderPatient(null)}
          onSuccess={() => {
            setLabOrderPatient(null);
            window.location.href = "/reception"; // Redirect to main reception dashboard to see queue
          }}
        />
      )}

      {reportPatient && (
        <ApplyMedicalReportModal
          patient={reportPatient}
          onClose={() => setReportPatient(null)}
        />
      )}
    </>
  );
}
