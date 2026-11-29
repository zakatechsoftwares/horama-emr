"use client";
import { useState, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";
import toast from "react-hot-toast";

export default function CashierInpatientDetailPage() {
  const { patientId } = useParams<{ patientId: string }>();
  const router = useRouter();
  const goBack = useGoBack();

  const { data: rawAdmissions = [], refetch, isLoading } = useQuery({
    queryKey: ["cashier-inpatients"],
    queryFn: () => api.get("/billing/inpatient-summary").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const selectedPatient = useMemo(() => {
    const records = rawAdmissions.filter((adm: any) => adm.patient.id === patientId);
    if (!records.length) return null;

    const combined = {
      id: patientId,
      patient: records[0].patient,
      ward: records[0].ward,
      bed: records[0].bed,
      admissionDate: records[0].admissionDate,
      cumulativeTotal: 0,
      cumulativePaid: 0,
      cumulativeBalance: 0,
      invoices: [] as any[]
    };

    records.forEach((adm: any) => {
      if (new Date(adm.admissionDate) > new Date(combined.admissionDate)) {
        combined.ward = adm.ward;
        combined.bed = adm.bed;
        combined.admissionDate = adm.admissionDate;
      }
      combined.cumulativeTotal += adm.cumulativeTotal;
      combined.cumulativePaid += adm.cumulativePaid;
      combined.cumulativeBalance += adm.cumulativeBalance;
      combined.invoices.push(...adm.invoices);
    });

    combined.invoices.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return combined;
  }, [rawAdmissions, patientId]);

  useWebSocket({
    [NotificationType.GENERAL]: () => refetch(),
    [NotificationType.INVOICE_GENERATED]: () => refetch(),
  });

  const [requestingClearance, setRequestingClearance] = useState<string | null>(null);
  const [clearanceReason, setClearanceReason] = useState("");

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const handleRequestClearance = async (invoiceId: string) => {
    if (!clearanceReason.trim()) {
      toast.error("Please provide a reason for the clearance request");
      return;
    }
    try {
      await api.post("/billing/ward-clearance-request", { invoiceId, reason: clearanceReason });
      toast("Clearance request sent to Proprietor");
      setRequestingClearance(null);
      setClearanceReason("");
      refetch();
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Failed to send request");
    }
  };

  if (isLoading) {
    return (
      <>
        <TopBar title="Loading Invoices..." subtitle="Please wait..." />
        <div className="page-content">Loading...</div>
      </>
    );
  }

  if (!selectedPatient) {
    return (
      <>
        <TopBar title="Not Found" subtitle="Admission record not found" />
        <div className="page-content">
          <button className="btn btn-secondary" onClick={() => goBack("/cashier/inpatients")}>← Back</button>
          <div style={{ marginTop: 24 }}>No active admission found for this patient.</div>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar title={`Invoices: ${selectedPatient.patient.firstName} ${selectedPatient.patient.lastName}`} subtitle="Manage part payments and clearances" />
      <div className="page-content">
        <button className="btn btn-secondary mb-3" onClick={() => goBack("/cashier/inpatients")}>← Back to List</button>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h3 style={{ margin: 0 }}>Invoices for {selectedPatient.patient.firstName} {selectedPatient.patient.lastName}</h3>
              <div className="section-subtitle">Ward: {selectedPatient.ward?.name || "N/A"} • Total Balance: <span style={{ color: "var(--red-400)", fontWeight: 700 }}>{fmt(selectedPatient.cumulativeBalance)}</span></div>
            </div>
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
                {selectedPatient.invoices.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 20 }}>No invoices generated yet.</td></tr>
                )}
                {selectedPatient.invoices.map((inv: any) => {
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
                            <Link href={`/cashier/invoices/${inv.id}`} className="btn btn-secondary btn-sm">View Bill</Link>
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
      </div>
    </>
  );
}
