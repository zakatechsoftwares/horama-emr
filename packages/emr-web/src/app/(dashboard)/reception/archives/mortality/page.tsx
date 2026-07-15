"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { RecordMortalityModal } from "./RecordMortalityModal";

export default function MortalityArchivePage() {
  const [showModal, setShowModal] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["archives", "mortality"],
    queryFn: () => api.get(`/archives/mortality`).then(r => r.data),
  });

  const mortalities = data || [];

  return (
    <div className="page-container">
      <TopBar title="Mortality Records" subtitle="Registry of patient mortalities" />
      
      <div className="content-area">
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Mortality Registry</h2>
              <button className="btn btn-primary btn-sm" style={{ background: "var(--red-500)", border: "none" }} onClick={() => setShowModal(true)}>
                + Record Death
              </button>
            </div>
            <Link href="/reception/archives" className="btn btn-secondary">
              Back to Archives
            </Link>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date & Time of Death</th>
                  <th>Patient Name</th>
                  <th>Primary Cause</th>
                  <th>Secondary Cause</th>
                  <th>Recorded By</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: 24 }}>Loading records...</td></tr>
                )}
                {!isLoading && mortalities.length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: 24 }}>No mortality records found.</td></tr>
                )}
                {mortalities.map((record: any) => (
                  <tr key={record.id}>
                    <td>
                      {new Date(record.dateOfDeath).toLocaleDateString()}
                      {record.timeOfDeath && <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>{record.timeOfDeath}</span>}
                    </td>
                    <td style={{ fontWeight: 500 }}>
                      {record.patient?.firstName} {record.patient?.lastName}
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        {record.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td>{record.primaryCause}</td>
                    <td>{record.secondaryCause || "—"}</td>
                    <td>{record.recordedBy?.firstName} {record.recordedBy?.lastName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      
      {showModal && <RecordMortalityModal onClose={() => setShowModal(false)} onSuccess={() => refetch()} />}
    </div>
  );
}
