"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";

export default function CashierInpatientsPage() {
  const { data: admissions = [], refetch, isLoading } = useQuery({
    queryKey: ["cashier-inpatients"],
    queryFn: () => api.get("/billing/inpatient-summary").then((r) => r.data),
    refetchInterval: 30_000,
  });

  useWebSocket({
    [NotificationType.GENERAL]: () => refetch(),
    [NotificationType.INVOICE_GENERATED]: () => refetch(),
  });

  const [selectedAdmission, setSelectedAdmission] = useState<any>(null);
  const [requestingClearance, setRequestingClearance] = useState<string | null>(null);
  const [clearanceReason, setClearanceReason] = useState("");

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const handleRequestClearance = async (invoiceId: string) => {
    if (!clearanceReason.trim()) {
      alert("Please provide a reason for the clearance request");
      return;
    }
    try {
      await api.post("/billing/ward-clearance-request", { invoiceId, reason: clearanceReason });
      alert("Clearance request sent to Proprietor");
      setRequestingClearance(null);
      setClearanceReason("");
      refetch();
    } catch (e: any) {
      alert(e.response?.data?.error || "Failed to send request");
    }
  };

  return (
    <>
      <TopBar title="Inpatient Bills" subtitle="Cumulative bills and delayed payments for admitted patients" />
      <div className="page-content">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
          <div className="glass stat-card animate-fade-up">
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontSize: "1.5rem" }}>🛏️</span>
              <span style={{ fontSize: "2rem", fontWeight: 800, color: "var(--teal-400)" }}>{admissions.length}</span>
            </div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Active Admissions</div>
          </div>
          <div className="glass stat-card animate-fade-up">
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontSize: "1.5rem" }}>💰</span>
              <span style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--red-400)" }}>
                {fmt(admissions.reduce((sum: number, adm: any) => sum + adm.cumulativeBalance, 0))}
              </span>
            </div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Total Inpatient Debt</div>
          </div>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Inpatient Billing Accounts</div>
              <div className="section-subtitle">Select an admission to manage its invoices and clearances</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Ward / Bed</th>
                  <th>Admitted</th>
                  <th>Total Billed</th>
                  <th>Total Paid</th>
                  <th>Cumulative Balance</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={7} style={{ textAlign: "center", padding: 20 }}>Loading...</td></tr>}
                {!isLoading && admissions.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No active admissions found.</td></tr>
                )}
                {admissions.map((adm: any) => (
                  <tr key={adm.id} style={{ background: selectedAdmission?.id === adm.id ? "rgba(255,255,255,0.03)" : undefined }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{adm.patient.firstName} {adm.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.patient.hospitalNumber}</div>
                    </td>
                    <td>
                      <div>{adm.ward?.name || "Unassigned"}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.bed?.bedNo || "No bed"}</div>
                    </td>
                    <td style={{ color: "var(--text-secondary)" }}>{new Date(adm.admissionDate).toLocaleDateString()}</td>
                    <td style={{ color: "var(--text-secondary)" }}>{fmt(adm.cumulativeTotal)}</td>
                    <td style={{ color: "var(--green-400)" }}>{fmt(adm.cumulativePaid)}</td>
                    <td style={{ color: adm.cumulativeBalance > 0 ? "var(--red-400)" : "var(--green-400)", fontWeight: 700 }}>{fmt(adm.cumulativeBalance)}</td>
                    <td>
                      <button className="btn btn-primary btn-sm" onClick={() => setSelectedAdmission(adm)}>
                        {selectedAdmission?.id === adm.id ? "Selected" : "View Invoices"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {selectedAdmission && (
          <div className="glass animate-fade-up" style={{ marginTop: 24 }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ margin: 0 }}>Invoices for {selectedAdmission.patient.firstName} {selectedAdmission.patient.lastName}</h3>
                <div className="section-subtitle">Manage part payments and clearances</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedAdmission(null)}>✕ Close</button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Invoice No.</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th>Balance Due</th>
                    <th>Clearance Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedAdmission.invoices.length === 0 && (
                    <tr><td colSpan={6} style={{ textAlign: "center", padding: 20 }}>No invoices generated yet.</td></tr>
                  )}
                  {selectedAdmission.invoices.map((inv: any) => {
                    const isPendingClearance = inv.wardClearanceRequest?.status === "PENDING";
                    const isCleared = inv.isClearedForInpatient;
                    return (
                      <tr key={inv.id}>
                        <td style={{ fontFamily: "monospace", fontWeight: 700, color: "var(--teal-400)" }}>{inv.invoiceNo}</td>
                        <td>{inv.encounterType === "EMERGENCY" ? "Emergency / Admission" : "Ward Round"}</td>
                        <td>{new Date(inv.createdAt).toLocaleString()}</td>
                        <td style={{ color: Number(inv.balanceDue) > 0 ? "var(--red-400)" : "var(--green-400)", fontWeight: 700 }}>{fmt(inv.balanceDue)}</td>
                        <td>
                          {isCleared ? (
                            <span className="badge badge-green">Cleared for Ward</span>
                          ) : isPendingClearance ? (
                            <span className="badge badge-amber">Proprietor Reviewing</span>
                          ) : Number(inv.balanceDue) <= 0 ? (
                            <span className="badge badge-green">Paid</span>
                          ) : (
                            <span className="badge badge-red">Un-cleared</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            {Number(inv.balanceDue) > 0 && (
                              <Link href={`/cashier/invoices/${inv.id}`} className="btn btn-secondary btn-sm">Pay Bill</Link>
                            )}
                            {Number(inv.balanceDue) > 0 && !isCleared && !isPendingClearance && (
                              <button className="btn btn-primary btn-sm" onClick={() => setRequestingClearance(inv.id)}>Request Clearance</button>
                            )}
                          </div>
                          {requestingClearance === inv.id && (
                            <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
                              <input 
                                type="text" 
                                className="form-control" 
                                placeholder="Reason for delayed payment..." 
                                style={{ padding: "4px 8px", fontSize: "0.8rem", width: 200 }}
                                value={clearanceReason}
                                onChange={e => setClearanceReason(e.target.value)}
                              />
                              <button className="btn btn-primary btn-sm" onClick={() => handleRequestClearance(inv.id)}>Send</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setRequestingClearance(null); setClearanceReason(""); }}>Cancel</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
