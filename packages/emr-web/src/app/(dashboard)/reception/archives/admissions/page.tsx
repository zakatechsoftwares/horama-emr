"use client";
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";

export default function AdmissionsArchivePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["archives", "admissions"],
    queryFn: () => api.get(`/archives/admissions`).then(r => r.data),
  });

  const admissions = data || [];

  return (
    <div className="page-container">
      <TopBar title="Admissions & Discharges" subtitle="Historical record of inpatient admissions" />
      
      <div className="content-area">
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Discharged Admissions</h2>
            </div>
            <Link href="/reception/archives" className="btn btn-secondary">
              Back to Archives
            </Link>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient Name</th>
                  <th>Admission Date</th>
                  <th>Discharge Date</th>
                  <th>Admission Diagnosis</th>
                  <th>Final Diagnosis</th>
                  <th>Ward/Bed</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>Loading admissions...</td></tr>
                )}
                {!isLoading && admissions.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>No discharged admissions found.</td></tr>
                )}
                {admissions.map((record: any) => (
                  <tr key={record.id}>
                    <td style={{ fontWeight: 500 }}>
                      {record.patient?.firstName} {record.patient?.lastName}
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        {record.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td>{new Date(record.admissionDate).toLocaleDateString()}</td>
                    <td>{record.dischargeDate ? new Date(record.dischargeDate).toLocaleDateString() : "—"}</td>
                    <td>{record.admissionDiagnosis || "—"}</td>
                    <td>{record.finalDiagnosis || "—"}</td>
                    <td>
                      {record.ward?.name || "—"} / {record.bed?.bedNo || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
