"use client";
import { useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { ArrowLeft, Check, X } from "lucide-react";
import toast from "react-hot-toast";
import { useReactToPrint } from "react-to-print";
import { PrintableInvoice } from "@/components/print/PrintableInvoice";

interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  approvalStatus: string;
  authCode?: string;
}

interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  totalAmount: number;
  paymentType: string;
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    hospitalNumber: string;
    corporateOrganization?: { id: string; name: string };
  };
  lines: InvoiceLine[];
}

export default function CorporateInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack();
  const qc = useQueryClient();

  // Reuses the generic billing detail endpoint — same one the HMO desk's invoice
  // page reads from, since invoices aren't payment-type-specific at this layer.
  const { data: inv } = useQuery<Invoice>({
    queryKey: ["corporate-invoice", id],
    queryFn: () => api.get(`/billing/invoices/${id}`).then((r) => r.data),
  });

  const [reviewState, setReviewState] = useState<Record<string, "APPROVED" | "REJECTED" | null>>({});
  const [refState, setRefState] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Same print mechanism as cashier/accountant's invoice pages — react-to-print
  // against a hidden PrintableInvoice, which already renders the corporate
  // organization name and doctor/client signature block for CORPORATE_DEFERRED
  // invoices. This page's own Invoice type above is a narrower view of the same
  // GET /billing/invoices/:id response; the extra fields PrintableInvoice reads
  // (discount, balanceDue, encounter, etc.) are present on `inv` at runtime.
  const [isPrinting, setIsPrinting] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const handlePrintFn = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Invoice-${inv?.invoiceNo || id}`,
  });
  const handlePrint = () => {
    setIsPrinting(true);
    setTimeout(() => {
      handlePrintFn();
      setIsPrinting(false);
    }, 500);
  };

  if (!inv) return <div style={{ padding: 40 }}>Loading...</div>;

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const toggleLine = (lineId: string, status: "APPROVED" | "REJECTED") => {
    setReviewState(prev => ({
      ...prev,
      [lineId]: prev[lineId] === status ? null : status
    }));
  };

  const handleSubmitReview = async () => {
    const approvedLines = Object.keys(reviewState)
      .filter(k => reviewState[k] === "APPROVED")
      .map(id => ({
        id,
        authCode: refState[id] || undefined,
      }));
    const rejectedLineIds = Object.keys(reviewState).filter(k => reviewState[k] === "REJECTED");

    if (approvedLines.length === 0 && rejectedLineIds.length === 0) {
      toast.error("Please mark at least one line as Approved or Rejected.");
      return;
    }

    if (!confirm(`Are you sure? You are approving ${approvedLines.length} items and rejecting ${rejectedLineIds.length} items.`)) return;

    setSubmitting(true);
    try {
      // Reuses the generic /hmo/invoices/:id/approve endpoint — it never touches
      // HMO-specific fields (no hmoCompany lookup, no WhatsApp/email), so it applies
      // equally to Corporate Deferred invoices.
      await api.post(`/hmo/invoices/${id}/approve`, { approvedLines, rejectedLineIds });
      toast.success("Invoice review submitted successfully.");
      qc.invalidateQueries({ queryKey: ["corporate-invoices"] });
      qc.invalidateQueries({ queryKey: ["corporate-invoice", id] });
      router.push("/reception/corporate");
    } catch (e: any) {
      toast.error("Failed to submit review: " + (e.response?.data?.error || e.message));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <TopBar title="Review Corporate Invoice" subtitle={`Invoice #${inv.invoiceNo} - ${inv.patient.firstName} ${inv.patient.lastName}`} />

      <div className="page-content" style={{ maxWidth: 1000, margin: "0 auto" }}>
        <div style={{ display: "none" }}>
          <PrintableInvoice ref={printRef} inv={inv} />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <button onClick={() => goBack("/reception/corporate")} className="btn btn-secondary btn-sm">
            <ArrowLeft size={16} /> Back to Corporate Desk
          </button>
          <button className="btn btn-secondary" onClick={handlePrint} disabled={isPrinting} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)" }}>
            {isPrinting ? <span style={{ display: "inline-block", animation: "spin 1s linear infinite" }}>⏳</span> : "🖨️ Print / Save PDF"}
          </button>
        </div>

        <div className="glass animate-fade-up" style={{ padding: 32, display: "flex", flexDirection: "column", gap: 24 }}>

          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--border-color)", paddingBottom: 20 }}>
            <div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700 }}>Corporate Invoice Details</div>
              <div style={{ color: "var(--text-muted)" }}>Patient: {inv.patient.firstName} {inv.patient.lastName} ({inv.patient.hospitalNumber})</div>
              <div style={{ color: "var(--text-muted)", marginTop: 4 }}>Organization: <strong>{inv.patient.corporateOrganization?.name || "N/A"}</strong></div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "2rem", fontWeight: 800, color: "var(--teal-400)" }}>{fmt(inv.totalAmount)}</div>
              <span className="badge badge-amber">{inv.status}</span>
            </div>
          </div>

          <div className="overflow-x-auto"><table className="emr-table">
            <thead>
              <tr>
                <th>Service / Item</th>
                <th>Quantity</th>
                <th>Total Price</th>
                <th>Current Status</th>
                <th style={{ textAlign: "right" }}>Review Decision</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 600 }}>{l.description}</td>
                  <td>{l.quantity}</td>
                  <td style={{ fontWeight: 600 }}>{fmt(l.totalPrice)}</td>
                  <td>
                    <span className={`badge ${l.approvalStatus === "APPROVED" ? "badge-green" : l.approvalStatus === "REJECTED" ? "badge-red" : "badge-amber"}`}>
                      {l.approvalStatus}
                    </span>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {l.approvalStatus === "PENDING" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            className={`btn ${reviewState[l.id] === "APPROVED" ? "btn-primary" : "btn-secondary"} btn-sm`}
                            onClick={() => toggleLine(l.id, "APPROVED")}
                          >
                            <Check size={14} /> {reviewState[l.id] === "APPROVED" ? "Approved" : "Approve"}
                          </button>
                          <button
                            className={`btn ${reviewState[l.id] === "REJECTED" ? "btn-danger" : "btn-secondary"} btn-sm`}
                            onClick={() => toggleLine(l.id, "REJECTED")}
                          >
                            <X size={14} /> {reviewState[l.id] === "REJECTED" ? "Rejected" : "Reject"}
                          </button>
                        </div>
                        {reviewState[l.id] === "APPROVED" && (
                          <input
                            type="text"
                            className="form-control"
                            placeholder="Reference / PO No. (Optional)"
                            style={{ width: 180, fontSize: "0.8rem", padding: "4px 8px" }}
                            value={refState[l.id] || ""}
                            onChange={e => setRefState(prev => ({ ...prev, [l.id]: e.target.value }))}
                          />
                        )}
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                        <span style={{ color: "var(--text-muted)", fontSize: "0.85rem", fontStyle: "italic" }}>Reviewed</span>
                        {l.authCode && <span className="badge badge-teal">Ref: {l.authCode}</span>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
            <button
              className="btn btn-primary"
              onClick={handleSubmitReview}
              disabled={submitting || Object.keys(reviewState).length === 0}
            >
              {submitting ? "Submitting..." : "Submit Invoice Review"}
            </button>
          </div>

        </div>
      </div>
    </>
  );
}
