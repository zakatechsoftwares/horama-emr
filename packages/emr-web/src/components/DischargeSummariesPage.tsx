"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { useSessionState } from "@/hooks/useSessionState";

interface DischargedAdmission {
  id: string;
  admissionDate: string;
  dischargeDate: string | null;
  dischargeSummary: string | null;
  admissionDiagnosis: string | null;
  finalDiagnosis: string | null;
  patient: { firstName: string; lastName: string; hospitalNumber: string };
  ward: { name: string } | null;
  bed?: { bedNo: string; ward: { name: string } } | null;
}

// Shared by every role that can locate and print a discharge summary — the
// underlying document (/inpatient/[id]/discharge-summary) already has no role
// gate on the backend (GET /inpatient/admissions/:id is authenticate-only), this
// is just the missing "find it" step: there was no searchable list anywhere,
// only a per-admission button reachable from the ward round chart doctors use.
export function DischargeSummariesPage() {
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");

  const { data: admissions = [], isLoading } = useQuery<DischargedAdmission[]>({
    queryKey: ["discharged-admissions"],
    queryFn: () => api.get("/admissions?status=DISCHARGED").then((r) => r.data),
  });

  const filtered = admissions
    .filter((adm) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const name = `${adm.patient.firstName} ${adm.patient.lastName}`.toLowerCase();
      return name.includes(q) || adm.patient.hospitalNumber.toLowerCase().includes(q);
    })
    .sort((a, b) => new Date(b.dischargeDate || b.admissionDate).getTime() - new Date(a.dischargeDate || a.admissionDate).getTime());

  return (
    <>
      <TopBar title="Discharge Summaries" subtitle="Locate and print a patient's discharge summary" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
          <div style={{ display: "flex", gap: 16, marginBottom: 16 }}>
            <input
              type="text"
              className="form-control"
              placeholder="🔍 Search by patient name or hospital number..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ flex: 1, maxWidth: 400 }}
            />
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <table className="emr-table">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Ward & Bed</th>
                <th>Diagnosis</th>
                <th>Admission Date</th>
                <th>Discharge Date</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>Loading discharge summaries...</td></tr>
              )}
              {!isLoading && filtered.length === 0 && (
                <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                  {searchQuery ? "🔍 No discharged patients match your search." : "No discharged patients yet."}
                </td></tr>
              )}
              {filtered.map((adm) => (
                <tr key={adm.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{adm.patient.firstName} {adm.patient.lastName}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.patient.hospitalNumber}</div>
                  </td>
                  <td>
                    <div>{adm.bed?.ward?.name || adm.ward?.name || "—"}</div>
                    {adm.bed?.bedNo && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Bed {adm.bed.bedNo}</div>}
                  </td>
                  <td>{adm.finalDiagnosis || adm.admissionDiagnosis || "—"}</td>
                  <td>{new Date(adm.admissionDate).toLocaleDateString()}</td>
                  <td>{adm.dischargeDate ? new Date(adm.dischargeDate).toLocaleDateString() : "—"}</td>
                  <td style={{ textAlign: "right" }}>
                    <Link href={`/inpatient/${adm.id}/discharge-summary`} className="btn btn-primary btn-sm">
                      {adm.dischargeSummary ? "📄 View / Print" : "📝 Write Summary"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
