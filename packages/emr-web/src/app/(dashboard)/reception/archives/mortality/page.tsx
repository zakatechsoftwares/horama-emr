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
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  const filtered = mortalities.filter((record: any) => {
    const q = searchQuery.toLowerCase();
    const name = `${record.patient?.firstName || ""} ${record.patient?.lastName || ""}`.toLowerCase();
    const hn = (record.patient?.hospitalNumber || "").toLowerCase();
    const cause = (record.primaryCause || "").toLowerCase();
    return !q || name.includes(q) || hn.includes(q) || cause.includes(q);
  });

  const handleApplyDeathCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;
    setSubmitting(true);
    try {
      await api.post("/certificates/apply-death-cert", {
        patientId: selectedRecord.patientId || selectedRecord.patient?.id,
        dateOfDeath: selectedRecord.dateOfDeath,
        timeOfDeath: selectedRecord.timeOfDeath,
        immediateCause: selectedRecord.primaryCause,
      });
      alert("Death Certificate application submitted successfully!");
      setSelectedRecord(null);
    } catch (err: any) {
      alert(err.response?.data?.error || "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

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
          <div className="sticky-toolbar" style={{ marginBottom: 20, padding: "12px 4px" }}>
            <input type="text" className="form-control" placeholder="Search by patient name, hospital number, or cause of death..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} style={{ maxWidth: 500 }} />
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
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>Loading records...</td></tr>
                )}
                {!isLoading && filtered.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>No records match your criteria.</td></tr>
                )}
                {filtered.map((record: any) => (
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
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        style={{ color: "var(--red-400)", borderColor: "rgba(239,68,68,0.4)" }}
                        onClick={() => setSelectedRecord(record)}
                      >
                        📜 Apply Death Cert
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      
      {showModal && <RecordMortalityModal onClose={() => setShowModal(false)} onSuccess={() => refetch()} />}

      {selectedRecord && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 450, padding: 28 }}>
            <h3 style={{ margin: "0 0 16px", fontSize: "1.15rem", color: "var(--red-400)" }}>Apply for Death Certificate</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 20 }}>
              Deceased Patient: <strong>{selectedRecord.patient?.firstName} {selectedRecord.patient?.lastName}</strong> ({selectedRecord.patient?.hospitalNumber})
            </p>
            <form onSubmit={handleApplyDeathCert}>
              <div style={{ background: "rgba(255,255,255,0.03)", padding: 14, borderRadius: 8, marginBottom: 20, fontSize: "0.85rem" }}>
                <div style={{ marginBottom: 6 }}><strong>Date of Death:</strong> {new Date(selectedRecord.dateOfDeath).toLocaleDateString()} {selectedRecord.timeOfDeath || ""}</div>
                <div><strong>Primary Cause:</strong> {selectedRecord.primaryCause}</div>
              </div>
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setSelectedRecord(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ background: "var(--red-500)", border: "none" }} disabled={submitting}>
                  {submitting ? "Submitting..." : "Submit Application"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
