"use client";
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";

export default function SurgeriesArchivePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["archives", "surgeries"],
    queryFn: () => api.get(`/archives/surgeries`).then(r => r.data),
  });

  const surgeries = data || [];

  return (
    <div className="page-container">
      <TopBar title="Surgeries Archive" subtitle="View all historical operation notes" />
      
      <div className="content-area">
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Operation Notes</h2>
            </div>
            <Link href="/reception/archives" className="btn btn-secondary">
              Back to Archives
            </Link>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Patient Name</th>
                  <th>Procedure</th>
                  <th>Surgeon</th>
                  <th>Pre-Op Diagnosis</th>
                  <th>Post-Op Diagnosis</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>Loading surgeries...</td></tr>
                )}
                {!isLoading && surgeries.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>No surgery records found.</td></tr>
                )}
                {surgeries.map((record: any) => (
                  <tr key={record.id}>
                    <td>{new Date(record.createdAt).toLocaleDateString()}</td>
                    <td style={{ fontWeight: 500 }}>
                      {record.patient?.firstName} {record.patient?.lastName}
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        {record.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td>{record.procedure}</td>
                    <td>{record.surgeon}</td>
                    <td>{record.preOpDiagnosis}</td>
                    <td>{record.postOpDiagnosis}</td>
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
