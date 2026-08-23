"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { SearchableSelect } from "@/components/SearchableSelect";

export default function AdmissionsArchivePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["archives", "admissions"],
    queryFn: () => api.get(`/archives/admissions`).then(r => r.data),
  });

  const admissions = data || [];
  const [searchQuery, setSearchQuery] = useState("");
  const [filterWard, setFilterWard] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [reportType, setReportType] = useState("GENERAL");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const WARDS = Array.from(new Set(admissions.map((a: any) => a.ward?.name).filter(Boolean))) as string[];

  const filtered = admissions.filter((record: any) => {
    const q = searchQuery.toLowerCase();
    const name = `${record.patient?.firstName || ""} ${record.patient?.lastName || ""}`.toLowerCase();
    const hn = (record.patient?.hospitalNumber || "").toLowerCase();
    const matchSearch = !q || name.includes(q) || hn.includes(q);
    const matchWard = !filterWard || record.ward?.name === filterWard;
    return matchSearch && matchWard;
  });

  const handleApplyReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) return;
    setSubmitting(true);
    try {
      await api.post("/certificates/apply-report", {
        patientId: selectedPatient.patientId || selectedPatient.patient?.id,
        reportType,
        notes,
      });
      alert("Medical Report application submitted successfully!");
      setSelectedPatient(null);
      setNotes("");
    } catch (err: any) {
      alert(err.response?.data?.error || "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-container">
      <TopBar title="Admissions & Discharges" subtitle="Historical record of inpatient admissions" />
      
      <div className="content-area">
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Discharged Admissions</h2>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 4 }}>{filtered.length} records</div>
            </div>
            <Link href="/reception/archives" className="btn btn-secondary">
              Back to Archives
            </Link>
          </div>
          <div className="sticky-toolbar" style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20, padding: "12px 4px" }}>
            <input type="text" className="form-control" placeholder="Search by patient name or hospital number..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
            <SearchableSelect className="form-control" value={filterWard} onChange={e => setFilterWard(e.target.value)} style={{ width: 200 }}>
              <option value="">All Wards</option>
              {WARDS.map(w => <option key={w} value={w}>{w}</option>)}
            </SearchableSelect>
            {(searchQuery || filterWard) && (
              <button className="btn btn-secondary" onClick={() => { setSearchQuery(""); setFilterWard(""); }}>Clear Filters</button>
            )}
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
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: 24 }}>Loading admissions...</td></tr>
                )}
                {!isLoading && filtered.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: 24 }}>No records match your criteria.</td></tr>
                )}
                {filtered.map((record: any) => (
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
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        style={{ color: "var(--teal-400)", borderColor: "var(--teal-500)" }}
                        onClick={() => setSelectedPatient(record)}
                      >
                        📄 Apply Medical Report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {selectedPatient && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 450, padding: 28 }}>
            <h3 style={{ margin: "0 0 16px", fontSize: "1.15rem" }}>Apply for Medical Report</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 20 }}>
              Patient: <strong>{selectedPatient.patient?.firstName} {selectedPatient.patient?.lastName}</strong> ({selectedPatient.patient?.hospitalNumber})
            </p>
            <form onSubmit={handleApplyReport}>
              <div style={{ marginBottom: 16 }}>
                <label className="form-label">Report Type</label>
                <SearchableSelect className="form-control" value={reportType} onChange={e => setReportType(e.target.value)}>
                  <option value="GENERAL">General Medical Report</option>
                  <option value="FITNESS">Medical Fitness Certificate</option>
                  <option value="SICK_LEAVE">Sick Leave Report</option>
                  <option value="INSURANCE">Insurance Medical Report</option>
                  <option value="MEDICO_LEGAL">Medico-Legal Report</option>
                </SearchableSelect>
              </div>
              <div style={{ marginBottom: 20 }}>
                <label className="form-label">Notes / Purpose of Request</label>
                <textarea
                  className="form-control"
                  rows={3}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="e.g. Requested by employer for sick leave validation..."
                />
              </div>
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setSelectedPatient(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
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
