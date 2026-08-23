"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { Eye, X, Baby, User, Activity } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";

export default function DeliveriesArchivePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["archives", "deliveries"],
    queryFn: () => api.get(`/archives/deliveries`).then(r => r.data),
  });

  const deliveries = data || [];
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [birthCertRecord, setBirthCertRecord] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState("");
  const [filterOutcome, setFilterOutcome] = useState("");

  const MODES = Array.from(new Set(deliveries.map((d: any) => d.modeOfDelivery))).filter(Boolean) as string[];
  const OUTCOMES = Array.from(new Set(deliveries.map((d: any) => d.babyOutcome))).filter(Boolean) as string[];

  const filtered = deliveries.filter((record: any) => {
    const q = searchQuery.toLowerCase();
    const name = `${record.labourRecord?.patient?.firstName || ""} ${record.labourRecord?.patient?.lastName || ""}`.toLowerCase();
    const hn = (record.labourRecord?.patient?.hospitalNumber || "").toLowerCase();
    const matchSearch = !q || name.includes(q) || hn.includes(q);
    const matchMode = !filterMode || record.modeOfDelivery === filterMode;
    const matchOutcome = !filterOutcome || record.babyOutcome === filterOutcome;
    return matchSearch && matchMode && matchOutcome;
  });

  return (
    <div className="page-container">
      <TopBar title="Deliveries Archive" subtitle="View all historical delivery records" />
      
      <div className="content-area">
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Delivery Outcomes</h2>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 4 }}>{filtered.length} records</div>
            </div>
            <Link href="/reception/archives" className="btn btn-secondary">
              Back to Archives
            </Link>
          </div>
          <div className="sticky-toolbar" style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20, padding: "12px 4px" }}>
            <input type="text" className="form-control" placeholder="Search by patient name or hospital number..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
            <SearchableSelect className="form-control" value={filterMode} onChange={e => setFilterMode(e.target.value)} style={{ width: 220 }}>
              <option value="">All Modes of Delivery</option>
              {MODES.map(m => <option key={m} value={m}>{m}</option>)}
            </SearchableSelect>
            <SearchableSelect className="form-control" value={filterOutcome} onChange={e => setFilterOutcome(e.target.value)} style={{ width: 200 }}>
              <option value="">All Baby Outcomes</option>
              {OUTCOMES.map(o => <option key={o} value={o}>{o}</option>)}
            </SearchableSelect>
            {(searchQuery || filterMode || filterOutcome) && (
              <button className="btn btn-secondary" onClick={() => { setSearchQuery(""); setFilterMode(""); setFilterOutcome(""); }}>Clear Filters</button>
            )}
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Patient Name</th>
                  <th>Mode of Delivery</th>
                  <th>Baby Outcome</th>
                  <th>Birth Weight (g)</th>
                  <th>Attended By</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: 24 }}>Loading deliveries...</td></tr>
                )}
                {!isLoading && filtered.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: 24 }}>No records match your criteria.</td></tr>
                )}
                {filtered.map((record: any) => (
                  <tr key={record.id}>
                    <td>{new Date(record.deliveryDatetime).toLocaleString()}</td>
                    <td style={{ fontWeight: 500 }}>
                      {record.labourRecord?.patient?.firstName} {record.labourRecord?.patient?.lastName}
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        {record.labourRecord?.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td>{record.modeOfDelivery}</td>
                    <td>{record.babyOutcome}</td>
                    <td>{record.babyBirthWeightG || "—"}</td>
                    <td>{record.deliveredBy?.firstName} {record.deliveredBy?.lastName}</td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                        <button 
                          className="btn btn-secondary" 
                          style={{ padding: "6px 12px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                          onClick={() => setSelectedRecord(record)}
                        >
                          <Eye size={16} /> Details
                        </button>
                        <button 
                          className="btn btn-secondary" 
                          style={{ padding: "6px 12px", color: "var(--teal-400)", borderColor: "var(--teal-500)", display: "inline-flex", alignItems: "center", gap: "6px" }}
                          onClick={() => setBirthCertRecord(record)}
                        >
                          👶 Apply Birth Cert
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {birthCertRecord && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 480, padding: 28 }}>
            <h3 style={{ margin: "0 0 16px", fontSize: "1.15rem" }}>Apply for Birth Certificate</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 20 }}>
              Mother: <strong>{birthCertRecord.labourRecord?.patient?.firstName} {birthCertRecord.labourRecord?.patient?.lastName}</strong> ({birthCertRecord.labourRecord?.patient?.hospitalNumber})
            </p>
            <form onSubmit={async (e) => {
              e.preventDefault();
              try {
                const mother = birthCertRecord.labourRecord?.patient;
                await api.post("/certificates/apply-birth-cert", {
                  motherPatientId: mother?.id,
                  childName: (e.target as any).childName.value || `Baby of ${mother?.lastName || 'Mother'}`,
                  dateOfBirth: birthCertRecord.deliveryDatetime,
                  sex: birthCertRecord.babyGender || "UNKNOWN",
                  motherName: `${mother?.firstName || ''} ${mother?.lastName || ''}`,
                  fatherName: (e.target as any).fatherName.value || null,
                  deliveryMode: birthCertRecord.modeOfDelivery,
                });
                alert("Birth Certificate application submitted successfully!");
                setBirthCertRecord(null);
              } catch (err: any) {
                alert(err.response?.data?.error || "Failed to submit application");
              }
            }}>
              <div style={{ marginBottom: 14 }}>
                <label className="form-label">Child Name / Label</label>
                <input name="childName" className="form-control" defaultValue={`Baby of ${birthCertRecord.labourRecord?.patient?.lastName || 'Mother'}`} required />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label className="form-label">Father's Name (Optional)</label>
                <input name="fatherName" className="form-control" placeholder="Full name of father" />
              </div>
              <div style={{ background: "rgba(255,255,255,0.03)", padding: 14, borderRadius: 8, marginBottom: 20, fontSize: "0.85rem" }}>
                <div style={{ marginBottom: 6 }}><strong>Date of Birth:</strong> {new Date(birthCertRecord.deliveryDatetime).toLocaleString()}</div>
                <div style={{ marginBottom: 6 }}><strong>Gender:</strong> {birthCertRecord.babyGender || "Not recorded"}</div>
                <div><strong>Mode of Delivery:</strong> {birthCertRecord.modeOfDelivery}</div>
              </div>
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setBirthCertRecord(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Application</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedRecord && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: "800px", padding: 0, display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="section-title" style={{ margin: 0 }}>Delivery Record Details</h2>
              <button onClick={() => setSelectedRecord(null)} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>
                <X size={24} />
              </button>
            </div>
            
            <div style={{ padding: "24px", overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: "24px" }}>
              {/* Maternal Details */}
              <div style={{ background: "rgba(59, 130, 246, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(59, 130, 246, 0.2)" }}>
                <h3 style={{ margin: "0 0 16px 0", color: "var(--primary-color)", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <User size={18} /> Maternal & Delivery Information
                </h3>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", fontSize: "0.9rem" }}>
                  <div><strong style={{ color: "var(--text-muted)" }}>Patient Name:</strong><br/>{selectedRecord.labourRecord?.patient?.firstName} {selectedRecord.labourRecord?.patient?.lastName} ({selectedRecord.labourRecord?.patient?.hospitalNumber})</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Date & Time:</strong><br/>{new Date(selectedRecord.deliveryDatetime).toLocaleString()}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Mode of Delivery:</strong><br/>{selectedRecord.modeOfDelivery}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Indication:</strong><br/>{selectedRecord.indication || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>2nd Stage Duration (min):</strong><br/>{selectedRecord.secondStageDurationMin || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Est. Blood Loss (mL):</strong><br/>{selectedRecord.bloodLossMl || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Perineum:</strong><br/>{selectedRecord.perineum || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>3rd Stage Management:</strong><br/>{selectedRecord.thirdStageManagement || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Placenta Delivery Time:</strong><br/>{selectedRecord.placentaDeliveryTime ? new Date(selectedRecord.placentaDeliveryTime).toLocaleString() : "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Attended By:</strong><br/>{selectedRecord.deliveredBy?.firstName} {selectedRecord.deliveredBy?.lastName}</div>
                </div>
              </div>

              {/* Baby Details */}
              <div style={{ background: "rgba(16, 185, 129, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(16, 185, 129, 0.2)" }}>
                <h3 style={{ margin: "0 0 16px 0", color: "var(--green-500)", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <Baby size={18} /> Baby Information
                </h3>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", fontSize: "0.9rem" }}>
                  <div><strong style={{ color: "var(--text-muted)" }}>Sex:</strong><br/>{selectedRecord.babySex || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Birth Weight (g):</strong><br/>{selectedRecord.babyBirthWeightG || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>APGAR Score (1m / 5m / 10m):</strong><br/>{selectedRecord.babyApgar1Min || "-"}/{selectedRecord.babyApgar5Min || "-"}/{selectedRecord.babyApgar10Min || "-"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Resuscitation Performed:</strong><br/>{selectedRecord.babyResuscitation ? "Yes" : "No"}</div>
                  <div style={{ gridColumn: "1 / -1" }}><strong style={{ color: "var(--text-muted)" }}>Baby Outcome:</strong><br/>{selectedRecord.babyOutcome}</div>
                </div>
              </div>

              {/* Postnatal Details */}
              <div style={{ background: "rgba(245, 158, 11, 0.05)", padding: "20px", borderRadius: "12px", border: "1px solid rgba(245, 158, 11, 0.2)" }}>
                <h3 style={{ margin: "0 0 16px 0", color: "var(--yellow-500)", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                  <Activity size={18} /> Immediate Postnatal Check
                </h3>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", fontSize: "0.9rem" }}>
                  <div><strong style={{ color: "var(--text-muted)" }}>Blood Pressure:</strong><br/>{selectedRecord.immediatePostnatalBp || "N/A"}</div>
                  <div><strong style={{ color: "var(--text-muted)" }}>Pulse (bpm):</strong><br/>{selectedRecord.immediatePostnatalPulse || "N/A"}</div>
                  {(selectedRecord.complications || selectedRecord.notes) && (
                    <div style={{ gridColumn: "1 / -1", marginTop: "8px", paddingTop: "16px", borderTop: "1px solid var(--border-color)" }}>
                      {selectedRecord.complications && (
                        <div style={{ marginBottom: "12px" }}>
                          <strong style={{ color: "var(--red-400)" }}>Complications:</strong>
                          <p style={{ margin: "4px 0 0 0", color: "var(--text-color)" }}>{selectedRecord.complications}</p>
                        </div>
                      )}
                      {selectedRecord.notes && (
                        <div>
                          <strong style={{ color: "var(--text-muted)" }}>Additional Notes:</strong>
                          <p style={{ margin: "4px 0 0 0", color: "var(--text-color)" }}>{selectedRecord.notes}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
