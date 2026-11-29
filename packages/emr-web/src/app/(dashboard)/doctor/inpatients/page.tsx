"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { useSessionState } from "@/hooks/useSessionState";

interface Admission {
  id: string;
  admissionDate: string;
  admissionDiagnosis: string | null;
  admissionType: string;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string;
    dob: string | null;
    phone: string | null;
  };
  bed?: {
    bedNo: string;
    ward: { name: string };
  };
  admittedBy: { firstName: string; lastName: string };
  hasDraft: boolean;
}

export default function DoctorInpatientsPage() {
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const { data: admissions = [], isLoading } = useQuery<Admission[]>({
    queryKey: ["doctor-admissions"],
    queryFn: () => api.get(`/admissions?status=ACTIVE`).then((r) => r.data),
    refetchInterval: 30_000,
  });

  const filteredAdmissions = admissions.filter((adm) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const name = `${adm.patient.firstName} ${adm.patient.lastName}`.toLowerCase();
    return name.includes(q) || adm.patient.hospitalNumber.toLowerCase().includes(q) || adm.bed?.ward.name.toLowerCase().includes(q);
  });

  return (
    <>
      <TopBar title="My Inpatients" subtitle="Ward rounds and admissions" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div className="sticky-toolbar" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0" }}>
            <div>
              <div className="section-title">Active Admissions</div>
              <div className="section-subtitle">{admissions.length} patient(s) currently admitted</div>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <input
                type="text"
                className="form-control"
                placeholder="Search by patient name, ID, or ward..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ width: 250 }}
              />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Location</th>
                  <th>Diagnosis / Reason</th>
                  <th>Admitted On</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: "48px 0" }}>Loading inpatients...</td></tr>
                )}
                {!isLoading && filteredAdmissions.length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No active admissions found.</td></tr>
                )}
                {filteredAdmissions.map((adm) => (
                  <tr key={adm.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{adm.patient.firstName} {adm.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", fontWeight: 600 }}>
                        {adm.patient.hospitalNumber}
                      </div>
                    </td>
                    <td>
                      {adm.bed ? (
                        <>
                          <div style={{ fontWeight: 600 }}>{adm.bed.ward.name}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Bed: {adm.bed.bedNo}</div>
                        </>
                      ) : (
                        <span style={{ color: "var(--amber-400)", fontWeight: 600 }}>Unassigned</span>
                      )}
                    </td>
                    <td>
                      <div>{adm.admissionDiagnosis || "No diagnosis provided"}</div>
                      <span style={{ fontSize: "0.75rem", padding: "2px 6px", borderRadius: "var(--radius-sm)", backgroundColor: "rgba(255,255,255,0.05)", border: "1px solid var(--border-color)" }}>
                        {adm.admissionType}
                      </span>
                    </td>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(adm.admissionDate).toLocaleDateString()}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        {adm.hasDraft ? (
                          <Link href={`/doctor/admissions/${adm.id}`} className="btn btn-primary btn-sm" style={{ backgroundColor: "var(--teal-600)", borderColor: "var(--teal-600)" }}>
                            🔄 Continue Consultation
                          </Link>
                        ) : (
                          <Link href={`/doctor/admissions/${adm.id}`} className="btn btn-primary btn-sm">
                            Start Ward Round
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
