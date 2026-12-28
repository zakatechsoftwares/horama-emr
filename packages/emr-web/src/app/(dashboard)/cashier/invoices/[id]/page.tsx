"use client";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBanner } from "@/components/DebtBadge";
import { useAuthStore } from "@/store/authStore";
import { useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { PrintableInvoice } from "@/components/print/PrintableInvoice";
import { UserRole, NotificationType } from "@emr/shared";
import { useWebSocket } from "@/hooks/useWebSocket";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { CLOUD, hospitalName } from "@/lib/hospital";

interface HmoAuth {
  id: string;
  status: string; // PENDING | REVIEW_REQUIRED | AUTHORIZED | DENIED
  verificationCode: string | null;
  rawMessage: string | null;
  serviceId: string | null;
}

interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  service?: { name: string };
  drugItem?: { genericName: string; strength: string };
  hmoAuthorization?: HmoAuth;
}

interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  paymentType: string;
  totalAmount: number;
  netAmount: number;
  paidAmount: number;
  balanceDue: number;
  discount: number;
  createdAt: string;
  patient: { id: string; firstName: string; lastName: string; hospitalNumber: string; paymentType: string; walletBalance?: number; phone?: string; email?: string; familyApprovalStatus?: string; hmoCompany?: { id: string; name: string }; familyProfile?: { id: string; familyName: string; accountBalance: number }; corporateOrganization?: { id: string; name: string } };
  encounter?: { 
    doctor?: { firstName: string; lastName: string };
    problemList?: any;
    differentialDiagnoses?: any;
  };
  lines: InvoiceLine[];
  payments: { id: string; amount: number; method: string; receiptNo: string; paidAt: string }[];
  discountRequest?: { status: string; amount: number; reason: string };
  partPaymentRequest?: { status: string; amountNow: number };
  exemptionRequest?: { status: string; reason: string };
  wardClearanceRequest?: { status: string; reason: string };
  isClearedForInpatient?: boolean;
  isClearedToQueue?: boolean;
  moniepointTransactions?: { paymentUrl: string; status: string }[];
}

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack();
  const qc = useQueryClient();
  const { user } = useAuthStore();

  useWebSocket({
    [NotificationType.GENERAL]: (payload: any) => {
      if (payload?.invoiceId === id) {
        qc.invalidateQueries({ queryKey: ["invoice", id] });
        qc.invalidateQueries({ queryKey: ["cashier-invoices"] });
      }
    }
  });
  const isProprietor = user?.role === UserRole.PROPRIETOR;
  const isAccountant = user?.role === UserRole.ACCOUNTANT;
  const isAdmin = user?.role === UserRole.ADMIN;
  // Only the Cashier receives payment — Admin can view/manage the invoice here but not
  // process payment, same restriction as Proprietor/Accountant.
  const isReadOnlyRole = isProprietor || isAccountant || isAdmin;

  const [payMethod, setPayMethod] = useState("CASH");
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const manual = CLOUD && process.env.NEXT_PUBLIC_CLOUD_PAYMENT_PILOT === "manual";
  const external = CLOUD && (["POS","BANK_TRANSFER"].includes(payMethod) || (manual && payMethod === "PAYSTACK_EXTERNAL"));
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => setConfirmed(false), [id, payAmount, payMethod, payRef]);
  const [processing, setProcessing] = useState(false);
  const [payError, setPayError] = useState("");
  
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountAmt, setDiscountAmt] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  
  const [showPartPay, setShowPartPay] = useState(false);
  const [partPayAmt, setPartPayAmt] = useState("");
  const [partPayReason, setPartPayReason] = useState("");

  const [showExemption, setShowExemption] = useState(false);
  const [exemptionReason, setExemptionReason] = useState("");

  const [showClearance, setShowClearance] = useState(false);
  const [clearanceReason, setClearanceReason] = useState("");
  
  const [moniepointLink, setMoniepointLink] = useState("");
  const [transferData, setTransferData] = useState<{bankName: string, accountName: string, accountNumber: string, transactionRef?: string} | null>(null);

  const { data: inv, refetch: refreshInvoice } = useQuery<Invoice>({
    queryKey: ["invoice", id],
    queryFn: () => api.get(`/billing/invoices/${id}`).then((r) => r.data),
  });

  const fmt = (n: number) =>
    `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  // Set synchronously, so a double click can't send the payment twice before
  // `processing` re-renders the button as disabled.
  const payingRef = useRef(false);
  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payAmount || parseFloat(payAmount) <= 0) {
      setPayError("Enter a valid amount");
      return;
    }
    if (external && (!payRef.trim() || (manual && !confirmed))) {
      setPayError("Enter the reference from a payment already verified outside the EMR.");
      return;
    }
    if (payingRef.current) return;
    payingRef.current = true;
    setProcessing(true);
    setPayError("");
    setTransferData(null);
    try {
      if (!CLOUD && payMethod === "POS") {
        await api.post("/payments/moniepoint-pos", { invoiceId: id, amount: parseFloat(payAmount) });
        toast("Payment request pushed to Moniepoint POS Terminal. Waiting for card insert...");
      } else if (!CLOUD && payMethod === "BANK_TRANSFER") {
        const res = await api.post("/payments/moniepoint-transfer", { invoiceId: id, amount: parseFloat(payAmount) });
        setTransferData({
          bankName: res.data.bankName,
          accountName: res.data.accountName,
          accountNumber: res.data.accountNumber,
          transactionRef: res.data.transactionRef
        });
      } else {
        await api.post("/payments", {
          invoiceId: id,
          amount: parseFloat(payAmount),
          method: payMethod,
          confirmedReceived: manual && external && confirmed,
          reference: payRef || null,
        });
        setPayAmount("");
        setPayRef("");
      }
      qc.invalidateQueries({ queryKey: ["invoice", id] });
      qc.invalidateQueries({ queryKey: ["cashier-invoices"] });
    } catch (err: any) {
      setPayError(err.response?.data?.error || "Payment failed");
    } finally {
      payingRef.current = false;
      setProcessing(false);
    }
  };

  const handleDiscountRequest = async () => {
    if (!discountAmt || !discountReason) return;
    await api.post("/billing/discount-request", {
      invoiceId: id,
      amount: parseFloat(discountAmt),
      reason: discountReason,
    });
    qc.invalidateQueries({ queryKey: ["invoice", id] });
    setShowDiscount(false);
    setDiscountAmt("");
    setDiscountReason("");
  };

  const handlePartPayRequest = async () => {
    if (!partPayAmt || !partPayReason) return;
    await api.post("/billing/part-payment-request", {
      invoiceId: id,
      amountNow: parseFloat(partPayAmt),
      reason: partPayReason,
    });
    qc.invalidateQueries({ queryKey: ["invoice", id] });
    setShowPartPay(false);
  };

  const handleExemptionRequest = async () => {
    if (!exemptionReason) return;
    await api.post("/billing/exemption-request", {
      invoiceId: id,
      reason: exemptionReason,
    });
    qc.invalidateQueries({ queryKey: ["invoice", id] });
    setShowExemption(false);
  };

  const handleClearanceRequest = async () => {
    if (!clearanceReason) return;
    await api.post("/billing/ward-clearance-request", {
      invoiceId: id,
      reason: clearanceReason,
    });
    qc.invalidateQueries({ queryKey: ["invoice", id] });
    setShowClearance(false);
    setClearanceReason("");
  };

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

  const [sharingDoc, setSharingDoc] = useState(false);
  const handleShareWhatsappDocument = async () => {
    if (!inv?.patient?.phone) {
      toast("Patient does not have a phone number registered.");
      return;
    }
    
    try {
      setSharingDoc(true);
      const html2pdf = (await import("html2pdf.js")).default;
      const element = printRef.current;
      if (!element) throw new Error("Document not ready");
  
      // Clone so html2pdf can render it (it struggles with display: none)
      const clone = element.cloneNode(true) as HTMLElement;
      clone.style.display = "block";
      clone.style.position = "absolute";
      clone.style.left = "-9999px";
      document.body.appendChild(clone);
  
      const opt = {
        margin:       10,
        filename:     `Invoice-${inv.invoiceNo}.pdf`,
        image:        { type: 'jpeg' as const, quality: 0.98 },
        html2canvas:  { scale: 2, useCORS: true },
        jsPDF:        { unit: 'mm' as const, format: 'a4' as const, orientation: 'portrait' as const }
      };
  
      const pdfBase64 = await html2pdf().set(opt).from(clone).outputPdf('datauristring');
      document.body.removeChild(clone);
  
      await api.post("/whatsapp/send-document", {
        phone: inv.patient.phone,
        base64: pdfBase64,
        filename: `Invoice-${inv.invoiceNo}.pdf`,
        caption: `Hello ${inv.patient.firstName}, please find attached your invoice from ${hospitalName()}.`
      });
  
      toast.success("Invoice PDF sent successfully via WhatsApp!");
    } catch (error: any) {
      toast.error("Failed to send document: " + (error.response?.data?.error || error.message));
    } finally {
      setSharingDoc(false);
    }
  };

  const [sendingWhatsapp, setSendingWhatsapp] = useState(false);

  const handleWhatsAppLink = async () => {
    if (!inv?.patient.phone) {
      toast("Patient does not have a phone number registered.");
      return;
    }
    
    setSendingWhatsapp(true);
    try {
      const amountToPay = payAmount ? parseFloat(payAmount) : inv?.balanceDue;
      const res = await api.post("/payments/send-whatsapp-link", { 
        invoiceId: id, 
        amount: amountToPay,
        phone: inv.patient.phone
      });
      
      if (res.data.whatsappError) {
        // Payment link was generated but WhatsApp delivery failed
        setMoniepointLink(res.data.paymentUrl);
        toast.error(res.data.whatsappError, { duration: 10000 });
      } else {
        toast.success("Payment link sent successfully via WhatsApp!");
      }
    } catch (e: any) {
      toast.error("Failed to send WhatsApp link: " + (e.response?.data?.error || e.message));
    } finally {
      setSendingWhatsapp(false);
    }
  };

  const handleMoniepointLink = async () => {
    try {
      const amountToPay = payAmount ? parseFloat(payAmount) : inv?.balanceDue;
      const res = await api.post("/payments/moniepoint-link", { invoiceId: id, amount: amountToPay });
      setMoniepointLink(res.data.paymentUrl);
      window.open(res.data.paymentUrl, "_blank");
    } catch (e: any) {
      toast.error("Failed to generate link: " + (e.response?.data?.error || e.message));
    }
  };



  if (!inv) {
    return (
      <>
        <TopBar title="Invoice" />
        <div className="page-content" style={{ textAlign: "center", color: "var(--text-muted)", padding: "80px 0" }}>
          Loading invoice...
        </div>
      </>
    );
  }

  const isWaived = inv.status === "WAIVED";
  const isHMO = inv.paymentType === "INSURANCE";
  const isDeferred = (inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "CORPORATE_DEFERRED");

  const liveNetAmount = Number(inv.totalAmount) - Number(inv.discount || 0);
  const coveredByHMO = isHMO ? inv.lines.filter((l: any) => l.hmoAuthorization?.status === "AUTHORIZED").reduce((s: number, l: any) => s + Number(l.totalPrice), 0) : 0;
  const patientTotal = Math.max(0, liveNetAmount - coveredByHMO);
  const displayBalance = Math.max(0, patientTotal - Number(inv.paidAmount));
  // No payment above what's owed, by any method (the server refuses it too) — money
  // paid in advance goes into the patient's wallet / family account instead.
  const overpay = !isHMO && parseFloat(payAmount || "0") > displayBalance + 0.005;
  const isOutOfPocket = inv.patient.paymentType === "OUT_OF_POCKET";
  const walletHref = `/cashier/patient-wallets?q=${encodeURIComponent(inv.patient.hospitalNumber)}`;
  const isPaid = inv.status === "PAID" && displayBalance <= 0;
  const statusColor: Record<string, string> = {
    ISSUED: "badge-amber", PARTIAL: "badge-teal", PAID: "badge-green", WAIVED: "badge-slate",
  };

  const isPendingFamily = inv.patient.familyApprovalStatus === "PENDING";

  const paymentTypeColor: Record<string, string> = {
    OUT_OF_POCKET: "var(--teal-400)", INSURANCE: "var(--violet-400)", FAMILY_DEFERRED: "var(--amber-400)", FAMILY_ACCOUNT: "var(--teal-400)",
  };

  return (
    <>
      <TopBar
        title={`Invoice ${inv.invoiceNo}`}
        subtitle={`${inv.patient.firstName} ${inv.patient.lastName} — ${inv.patient.hospitalNumber}`}
      />
      <div className="page-content">
        <DebtBanner patientId={inv.patient.id} />

        <div style={{ display: "none" }}>
          <PrintableInvoice ref={printRef} inv={inv} />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16, gap: 12 }}>
          <button className="btn btn-secondary" onClick={() => handlePrint()} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)" }} disabled={isPrinting}>
            {isPrinting ? <span style={{ display: "inline-block", animation: "spin 1s linear infinite" }}>⏳</span> : "🖨️ Print / Save PDF"}
          </button>
          <button className="btn btn-secondary" onClick={handleShareWhatsappDocument} disabled={sharingDoc} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)", color: "var(--teal-400)" }}>
            {sharingDoc ? "⏳ Sending..." : "📱 Share via WhatsApp"}
          </button>
        </div>

        {/* Payment Type Banner */}
        <div className="glass animate-fade-up" style={{ padding: "12px 24px", marginBottom: 16, display: "flex", alignItems: "center", gap: 16, borderLeft: `4px solid ${paymentTypeColor[inv.paymentType] || "var(--text-muted)"}` }}>
          <div>
            <span style={{ fontWeight: 700, color: isPendingFamily ? "var(--teal-400)" : paymentTypeColor[inv.paymentType] }}>
              {inv.paymentType === "INSURANCE" ? "🏥 Insurance (HMO)" : inv.paymentType === "CORPORATE_DEFERRED" ? "🏢 Corporate Deferred" : (inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "FAMILY_ACCOUNT") && !isPendingFamily ? "📂 Family Deferred" : isPendingFamily ? "💵 Out of Pocket (Pending Family Approval)" : "💵 Out of Pocket"}
            </span>
            {isHMO && inv.patient.hmoCompany && <span style={{ marginLeft: 12, fontSize: "0.8rem", color: "var(--text-muted)" }}>Company: <strong>{inv.patient.hmoCompany.name}</strong></span>}
            {inv.paymentType === "CORPORATE_DEFERRED" && inv.patient.corporateOrganization && (
              <span style={{ marginLeft: 12, fontSize: "0.8rem", color: "var(--text-muted)" }}>Organization: <strong>{inv.patient.corporateOrganization.name}</strong></span>
            )}
            {(inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "FAMILY_ACCOUNT") && inv.patient.familyProfile && !isPendingFamily && (
              <span style={{ marginLeft: 12, fontSize: "0.8rem", color: "var(--text-muted)" }}>Family: <strong>{inv.patient.familyProfile.familyName}</strong></span>
            )}
          </div>
          <span className={`badge ${statusColor[inv.status] || "badge-slate"}`} style={{ marginLeft: "auto" }}>{inv.status}</span>
        </div>

        {/* Waived Banner */}
        {isWaived && (
          <div className="glass animate-fade-up" style={{ padding: 24, textAlign: "center", marginBottom: 16, borderLeft: "4px solid var(--text-muted)" }}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>🎟️</div>
            <div style={{ fontWeight: 700, color: "var(--text-muted)", fontSize: "1.1rem" }}>Invoice Waived / Exempted</div>
            {inv.exemptionRequest && <div style={{ marginTop: 8, fontSize: "0.85rem", color: "var(--text-secondary)" }}>Reason: {inv.exemptionRequest.reason}</div>}
          </div>
        )}

        <div className="max-lg:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 360px", gap: 20 }}>

          {/* Invoice Details */}
          <div>
            <div className="glass animate-fade-up" style={{ overflow: "hidden", marginBottom: 16 }}>
              <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{inv.invoiceNo}</div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    {new Date(inv.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
                    {inv.encounter?.doctor && <> · Dr. {inv.encounter.doctor.firstName + ' ' + inv.encounter.doctor.lastName}</>}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto"><table className="emr-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th style={{ textAlign: "right" }}>Qty</th>
                    <th style={{ textAlign: "right" }}>Unit Price</th>
                    <th style={{ textAlign: "right" }}>Total</th>
                    {isHMO && <th style={{ textAlign: "center" }}>HMO Auth</th>}
                  </tr>
                </thead>
                <tbody>
                  {inv.lines.map((line) => {
                    const isPatientPays = isHMO && (line.hmoAuthorization?.status === "DENIED");
                    const isHMOPays = isHMO && line.hmoAuthorization?.status === "AUTHORIZED";
                    return (
                      <tr key={line.id} style={{ background: isPatientPays ? "rgba(239,68,68,0.03)" : "transparent" }}>
                        <td>
                          {line.description}
                          {isPatientPays && <span style={{ marginLeft: 8, fontSize: "0.7rem", color: "var(--red-400)", fontWeight: 700, padding: "2px 6px", border: "1px solid var(--red-400)", borderRadius: 4 }}>PATIENT PAYS</span>}
                        </td>
                        <td style={{ textAlign: "right" }}>{line.quantity}</td>
                        <td style={{ textAlign: "right", color: isHMOPays ? "var(--text-muted)" : "inherit", textDecoration: isHMOPays ? "line-through" : "none" }}>{fmt(line.unitPrice)}</td>
                        <td style={{ textAlign: "right", fontWeight: 600, color: isHMOPays ? "var(--text-muted)" : "inherit", textDecoration: isHMOPays ? "line-through" : "none" }}>{fmt(line.totalPrice)}</td>
                      {isHMO && (
                        <td style={{ textAlign: "center" }}>
                          {line.hmoAuthorization?.status === "AUTHORIZED" ? (
                            <span className="badge badge-green" title="Authorized">{line.hmoAuthorization.verificationCode}</span>
                          ) : line.hmoAuthorization?.status === "REVIEW_REQUIRED" ? (
                            <span className="badge badge-amber" title="Action Needed">⚠️ Review Required</span>
                          ) : line.hmoAuthorization?.status === "DENIED" ? (
                            <span className="badge badge-slate" style={{ color: "var(--red-400)", background: "rgba(239,68,68,0.1)" }} title="Denied">⛔ Denied</span>
                          ) : line.hmoAuthorization?.status === "PENDING" ? (
                            <span className="badge badge-amber" title="Pending">⏳ Pending</span>
                          ) : (
                            <span className="badge badge-slate" title="Unrequested">Unrequested</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                </tbody>
              </table></div>

              {/* Totals */}
              <div style={{ padding: "16px 24px", borderTop: "1px solid var(--border-color)" }}>
                <div style={{ maxWidth: 300, marginLeft: "auto" }}>
                  {(() => {
                    return [
                      { label: "Invoice Subtotal", value: fmt(inv.totalAmount) },
                      Number(inv.discount) > 0 && { label: "Discount", value: `−${fmt(inv.discount)}`, color: "var(--green-400)" },
                      isHMO && coveredByHMO > 0 && { label: "Covered by HMO", value: `−${fmt(coveredByHMO)}`, color: "var(--violet-400)" },
                      { label: isHMO ? "Patient Out-of-Pocket" : "Net Amount", value: fmt(patientTotal), bold: true },
                      { label: "Amount Paid", value: fmt(inv.paidAmount), color: "var(--green-400)" },
                      { label: "Balance Due", value: fmt(displayBalance), color: displayBalance > 0 ? "var(--red-400)" : "var(--green-400)", bold: true },
                    ].filter(Boolean).map((row: any) => (
                      <div key={row.label} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: row.bold ? "1px solid var(--border-color)" : "none" }}>
                        <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{row.label}</span>
                        <span style={{ fontWeight: row.bold ? 700 : 400, color: row.color || "var(--text-primary)" }}>{row.value}</span>
                      </div>
                    ));
                  })()}

                </div>
              </div>
            </div>

            {/* Payment history */}
            {inv.payments.length > 0 && (
              <div className="glass animate-fade-up" style={{ padding: 20 }}>
                <div style={{ fontWeight: 700, marginBottom: 12 }}>Payment History</div>
                {inv.payments.map((p) => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", fontSize: "0.85rem" }}>
                    <div>
                      <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.receiptNo}</span>
                      <span style={{ marginLeft: 12, color: "var(--text-muted)" }}>{p.method.replace(/_/g, " ")}</span>
                    </div>
                    <div>
                      <span style={{ color: "var(--green-400)", fontWeight: 600 }}>{fmt(p.amount)}</span>
                      <span style={{ marginLeft: 12, color: "var(--text-muted)", fontSize: "0.75rem" }}>
                        {new Date(p.paidAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Active Moniepoint Link */}
            {moniepointLink && (
              <div className="glass animate-fade-up" style={{ padding: 16, marginTop: 12, borderLeft: "3px solid var(--violet-400)" }}>
                <div style={{ fontWeight: 600, marginBottom: 8, fontSize: "0.85rem" }}>💳 Moniepoint Payment Link Generated</div>
                <a href={moniepointLink} target="_blank" rel="noreferrer" style={{ color: "var(--violet-400)", fontSize: "0.8rem", wordBreak: "break-all" }}>{moniepointLink}</a>
              </div>
            )}
          </div>

          {/* Payment Panel */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>

            {/* Deferred Account Panel */}
            {isDeferred && !isPaid && !isWaived && !isPendingFamily && (
              <div className="glass animate-fade-up" style={{ padding: 20, borderLeft: "3px solid var(--amber-400)" }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>📂 Deferred Account</div>
                <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 12 }}>This patient's bill is added to their running account. {CLOUD ? "Collect and record verified payments when they are ready to pay." : "Collect cash or generate a payment link when they are ready to pay."}</div>
                <div style={{ fontWeight: 700, color: "var(--amber-400)", fontSize: "1.1rem" }}>Balance: {fmt(inv.balanceDue)}</div>
              </div>
            )}

            {/* Main payment form */}
            {!isPaid && !isWaived && !isReadOnlyRole && (isHMO ? Number(inv.balanceDue) > 0 : displayBalance > 0) ? (
              <div className="glass animate-fade-up" style={{ padding: 24 }}>
                <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 20 }}>
                  {inv.isClearedToQueue || inv.isClearedForInpatient ? "Collect Deferred Balance" : "Process Payment"}
                </div>
                {manual && <p>TEST only. Use fictional payments. No keys or payment setup needed.</p>}
                {CLOUD && process.env.NEXT_PUBLIC_CLOUD_PAYMENT_PILOT==="on" && inv.invoiceNo.startsWith("CI-") &&
                  inv.patient.hospitalNumber.startsWith("CI-") && inv.paymentType==="OUT_OF_POCKET" && !inv.encounter &&
                  <PilotCheckout key={inv.id+"-"+inv.balanceDue} invoiceId={inv.id} balance={fmt(inv.balanceDue)} refresh={refreshInvoice}/>}
                {payError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.8rem" }}>
                    ⚠️ {payError}
                  </div>
                )}
                {process.env.NEXT_PUBLIC_CLOUD_PAYMENT_PILOT!=="on" && <form onSubmit={handlePay}>
                  <div style={{ marginBottom: 14 }}>
                    <label className="form-label">Amount (₦)</label>
                    <input
                      type="number" step="0.01" className="form-control" value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder={`Balance: ${fmt(inv.balanceDue)}`} required
                    />
                    <div style={{ display: "flex", gap: 16, marginTop: 4 }}>
                      <button type="button" onClick={() => setPayAmount(String(inv.balanceDue))}
                        style={{ background: "none", border: "none", color: "var(--teal-400)", cursor: "pointer", fontSize: "0.75rem", padding: 0, fontWeight: 600 }}>
                        Fill full balance →
                      </button>
                      {inv.partPaymentRequest?.status === "APPROVED" && (
                        <button type="button" onClick={() => setPayAmount(String(inv.partPaymentRequest!.amountNow))}
                          style={{ background: "none", border: "none", color: "var(--amber-400)", cursor: "pointer", fontSize: "0.75rem", padding: 0, fontWeight: 600 }}>
                          Fill approved part-payment (₦{Number(inv.partPaymentRequest.amountNow).toLocaleString()}) →
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ marginBottom: 14 }}>
                    <label className="form-label">Payment Method</label>
                    <SearchableSelect className="form-control" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      <option value="CASH">Cash</option>
                      <option value="BANK_TRANSFER">{CLOUD ? "Bank transfer (received)" : "Bank Transfer"}</option>
                      {manual && <option value="PAYSTACK_EXTERNAL">Paystack link (received)</option>}
                      <option value="POS">{CLOUD ? "External POS (received)" : "POS / ATM Card"}</option>
                      {inv.patient.familyProfile && !isPendingFamily && (
                        <option value="FAMILY_ACCOUNT">
                          Family Account ({inv.patient.familyProfile.familyName} - Bal: ₦{Number(inv.patient.familyProfile.accountBalance || 0).toLocaleString()})
                        </option>
                      )}
                      {inv.patient.paymentType === "OUT_OF_POCKET" && (
                        <option value="PATIENT_WALLET">
                          Patient Wallet (Bal: ₦{Number(inv.patient.walletBalance || 0).toLocaleString()})
                        </option>
                      )}
                    </SearchableSelect>
                  </div>
                  {(CLOUD ? external : payMethod !== "CASH" && payMethod !== "POS" && payMethod !== "BANK_TRANSFER") && (
                    <div style={{ marginBottom: 14 }}>
                      <label className="form-label">Reference / Transaction ID</label>
                      <input className="form-control" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Transaction reference..." required={external} />
                      {manual && <label style={{display:"block",marginTop:12}}>
                        <input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} /> I checked the amount, reference and successful status in the hospital’s TEST records. A patient screenshot alone is insufficient.
                      </label>}
                    </div>
                  )}
                  {overpay && (
                    <div style={{ marginBottom: 10, fontSize: "0.78rem", color: "var(--red-400)", lineHeight: 1.5 }}>
                      ⚠️ More than the balance due ({fmt(displayBalance)}). Record only{" "}
                      <button type="button" onClick={() => setPayAmount(String(Math.round(displayBalance * 100) / 100))} style={{ background: "none", border: "none", padding: 0, color: "var(--teal-400)", cursor: "pointer", fontSize: "0.78rem", fontWeight: 600 }}>
                        {fmt(displayBalance)}
                      </button>{" "}
                      on this invoice.{" "}
                      {isOutOfPocket ? (
                        <>{CLOUD ? <>If one verified payment includes an advance, use <a href={walletHref} style={{ color: "var(--teal-400)", fontWeight: 600 }}>Deposit to wallet</a> to record the full amount once, then return here and select Patient Wallet for the invoice balance. Do not reuse the external reference.</> : <>If the patient is paying extra in advance, put it in their wallet with <a href={walletHref} style={{ color: "var(--teal-400)", fontWeight: 600 }}>Deposit to wallet</a>.</>}</>
                      ) : inv.patient.familyProfile ? (
                        <>If the patient is paying extra in advance, deposit it into their family account.</>
                      ) : null}
                    </div>
                  )}
                  <button type="submit" className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} disabled={processing || (manual && external && !confirmed) || overpay || (payMethod === "FAMILY_ACCOUNT" && parseFloat(payAmount || "0") > Number(inv.patient.familyProfile?.accountBalance || 0)) || (payMethod === "PATIENT_WALLET" && parseFloat(payAmount || "0") > Number(inv.patient.walletBalance || 0))}>
                    {processing ? "Processing..." : external ? "Record verified payment" : payMethod === "POS" ? "💳 Push to POS Terminal" : payMethod === "BANK_TRANSFER" ? "🏦 Generate Transfer Account" : payMethod === "FAMILY_ACCOUNT" ? "💰 Deduct from Family Account" : payMethod === "PATIENT_WALLET" ? "💳 Deduct from Patient Wallet" : "💵 Record Payment"}
                  </button>
                </form>}

                {transferData && (
                  <div style={{ marginTop: 16, padding: 16, background: "rgba(26,94,140,0.1)", border: "1px dashed var(--teal-400)", borderRadius: "var(--radius-md)" }}>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: 8 }}>Please transfer exactly <strong>{fmt(parseFloat(payAmount))}</strong> to:</div>
                    <div style={{ fontWeight: 700, fontSize: "1.2rem", letterSpacing: 2 }}>{transferData.accountNumber}</div>
                    <div style={{ fontSize: "0.9rem", marginTop: 4 }}>{transferData.bankName}</div>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 2 }}>{transferData.accountName}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--green-400)", marginTop: 12, fontWeight: 600 }}>⏳ Awaiting automatic bank confirmation...</div>
                  </div>
                )}
                {!CLOUD && <>
                <hr style={{ border: "none", borderTop: "1px solid var(--border-color)", margin: "16px 0" }} />
                <button type="button" className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 12 }} onClick={handleMoniepointLink}>
                  🔗 Generate Moniepoint Payment Link
                </button>
                <button type="button" className="btn btn-primary" style={{ width: "100%", justifyContent: "center", background: "var(--green-600)", borderColor: "var(--green-500)" }} onClick={handleWhatsAppLink} disabled={sendingWhatsapp}>
                  {sendingWhatsapp ? "Sending..." : "💬 Send Payment Link via WhatsApp"}
                </button></>}
              </div>
            ) : isPaid ? (
              <div className="glass animate-fade-up" style={{ padding: 24, textAlign: "center" }}>
                <div style={{ fontSize: "2.5rem", marginBottom: 12 }}>✅</div>
                <div style={{ fontWeight: 700, color: "var(--green-400)" }}>Invoice Fully Paid</div>
              </div>
            ) : !isWaived && !isHMO && displayBalance <= 0 ? (
              // Nothing owed (e.g. a ₦0 invoice): no payment can be recorded here.
              <div className="glass animate-fade-up" style={{ padding: 24, textAlign: "center" }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Nothing to pay on this invoice</div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                  The balance due is {fmt(0)}. To take money in advance, use{" "}
                  {isOutOfPocket ? <a href={walletHref} style={{ color: "var(--teal-400)", fontWeight: 600 }}>Deposit to wallet</a> : "the patient's wallet / family account"}.
                </div>
              </div>
            ) : isWaived ? (
              <div className="glass animate-fade-up" style={{ padding: 24, textAlign: "center" }}>
                <div style={{ fontSize: "2.5rem", marginBottom: 12 }}>🛡️</div>
                <div style={{ fontWeight: 700, color: "var(--slate-400)" }}>Invoice Waived / Exempted</div>
              </div>
            ) : null}

            {/* HMO Instructions Panel */}
            {isHMO && !isPaid && !isWaived && !isReadOnlyRole && (
              <div className="glass animate-fade-up" style={{ padding: 20, borderLeft: "3px solid var(--violet-400)" }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>🏥 HMO Billing Instructions</div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  1. Click <strong>"Request Auth for All Pending Services"</strong> in the banner above to send a WhatsApp authorization request to the HMO.<br />
                  2. You will be notified when the HMO replies. The raw message will appear in the <strong>HMO Review Panel</strong>.<br />
                  3. Manually review the HMO's message, assign "Authorized" or "Denied" to each service, and enter the provided Auth Codes.<br />
                  4. At month-end, generate the <strong>Monthly Claim</strong> from the Claims centre.
                </div>
                {inv.patient.hmoCompany && (
                  <div style={{ marginTop: 12, fontSize: "0.8rem", padding: "8px 12px", background: "rgba(139,92,246,0.08)", borderRadius: "var(--radius-sm)", color: "var(--violet-400)" }}>
                    HMO: <strong>{inv.patient.hmoCompany.name}</strong>
                  </div>
                )}
              </div>
            )}

            {/* Request Approvals Panel */}
            {!isPaid && !isWaived && !isReadOnlyRole && (
              <div className="glass animate-fade-up" style={{ padding: 20 }}>
                <div style={{ fontWeight: 700, marginBottom: 12, fontSize: "0.875rem" }}>Request Approvals</div>

                {/* Discount Request */}
                {!showDiscount ? (
                  <button className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }} onClick={() => setShowDiscount(true)}>
                    🏷️ Request Discount
                  </button>
                ) : (
                  <div style={{ marginBottom: 12 }}>
                    <input type="number" className="form-control" value={discountAmt} onChange={(e) => setDiscountAmt(e.target.value)} placeholder="Discount amount (₦)" style={{ marginBottom: 8 }} />
                    <input className="form-control" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Reason for discount" style={{ marginBottom: 8 }} />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn btn-primary btn-sm" onClick={handleDiscountRequest}>Send Request</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setShowDiscount(false)}>Cancel</button>
                    </div>
                  </div>
                )}

                {/* Part Payment */}
                {!showPartPay ? (
                  <button className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }} onClick={() => setShowPartPay(true)}>
                    💳 Request Part-Payment
                  </button>
                ) : (
                  <div style={{ marginBottom: 12 }}>
                    <input type="number" className="form-control" value={partPayAmt} onChange={(e) => setPartPayAmt(e.target.value)} placeholder="Amount to pay now (₦)" style={{ marginBottom: 8 }} />
                    <input className="form-control" value={partPayReason} onChange={(e) => setPartPayReason(e.target.value)} placeholder="Reason" style={{ marginBottom: 8 }} />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn btn-primary btn-sm" onClick={handlePartPayRequest}>Send Request</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setShowPartPay(false)}>Cancel</button>
                    </div>
                  </div>
                )}

                {/* Exemption Request */}
                {!showExemption ? (
                  <button className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }} onClick={() => setShowExemption(true)}>
                    🎟️ Request Exemption
                  </button>
                ) : (
                  <div style={{ marginBottom: 12 }}>
                    <input className="form-control" value={exemptionReason} onChange={(e) => setExemptionReason(e.target.value)} placeholder="Reason for exemption (e.g. Staff, VIP, indigent)" style={{ marginBottom: 8 }} />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn btn-primary btn-sm" onClick={handleExemptionRequest}>Send to Proprietor</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setShowExemption(false)}>Cancel</button>
                    </div>
                  </div>
                )}

                {/* Ward Clearance Request */}
                {!showClearance ? (
                  <button className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }} onClick={() => setShowClearance(true)}>
                    🔓 Request Ward Clearance
                  </button>
                ) : (
                  <div style={{ marginBottom: 12 }}>
                    <input className="form-control" value={clearanceReason} onChange={(e) => setClearanceReason(e.target.value)} placeholder="Reason (e.g. emergency, deferred payment)" style={{ marginBottom: 8 }} />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn btn-primary btn-sm" onClick={handleClearanceRequest}>Send to Proprietor</button>
                      <button className="btn btn-secondary btn-sm" onClick={() => setShowClearance(false)}>Cancel</button>
                    </div>
                  </div>
                )}

                {/* Status indicators */}
                {(inv.discountRequest || inv.partPaymentRequest || inv.exemptionRequest || inv.wardClearanceRequest || inv.isClearedForInpatient || inv.isClearedToQueue) && (
                  <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: "var(--radius-sm)", background: "rgba(26,94,140,0.07)", border: "1px solid rgba(26,94,140,0.15)", fontSize: "0.8rem" }}>
                    {inv.isClearedForInpatient && (
                      <div style={{ marginBottom: 6 }}>🔓 Status: <strong style={{ color: "var(--green-400)" }}>Cleared to Proceed (Inpatient)</strong></div>
                    )}
                    {inv.isClearedToQueue && (
                      <div style={{ marginBottom: 6 }}>🔓 Status: <strong style={{ color: "var(--green-400)" }}>Cleared to Proceed (Queue)</strong></div>
                    )}
                    {inv.wardClearanceRequest && !inv.isClearedForInpatient && (
                      <div>🔓 Clearance: <strong style={{ color: inv.wardClearanceRequest.status === "APPROVED" ? "var(--green-400)" : inv.wardClearanceRequest.status === "REJECTED" ? "var(--red-400)" : "var(--amber-400)" }}>{inv.wardClearanceRequest.status}</strong></div>
                    )}
                    {inv.discountRequest && (
                      <div>🏷️ Discount: <strong style={{ color: inv.discountRequest.status === "APPROVED" ? "var(--green-400)" : inv.discountRequest.status === "REJECTED" ? "var(--red-400)" : "var(--amber-400)" }}>{inv.discountRequest.status}</strong></div>
                    )}
                    {inv.partPaymentRequest && (
                      <div>
                        💳 Part-pay: <strong style={{ color: inv.partPaymentRequest.status === "APPROVED" ? "var(--green-400)" : inv.partPaymentRequest.status === "REJECTED" ? "var(--red-400)" : "var(--amber-400)" }}>{inv.partPaymentRequest.status}</strong>
                        {inv.partPaymentRequest.status === "APPROVED" && (
                          <span style={{ marginLeft: 6, fontWeight: 700, color: "var(--teal-400)" }}>(Approved Amount: ₦{Number(inv.partPaymentRequest.amountNow).toLocaleString()})</span>
                        )}
                      </div>
                    )}
                    {inv.exemptionRequest && (
                      <div>🎟️ Exemption: <strong style={{ color: inv.exemptionRequest.status === "APPROVED" ? "var(--green-400)" : inv.exemptionRequest.status === "REJECTED" ? "var(--red-400)" : "var(--amber-400)" }}>{inv.exemptionRequest.status}</strong></div>
                    )}
                  </div>
                )}
              </div>
            )}

            <button className="btn btn-secondary" onClick={() => goBack(isProprietor ? "/proprietor/payments" : isAccountant ? "/accountant/invoices" : "/cashier")} style={{ justifyContent: "center" }}>
              {isProprietor ? "← Back to Payment Logs" : isAccountant ? "← Back to Invoices" : "← Back to Invoices"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}


function PilotCheckout({invoiceId,balance,refresh}:{invoiceId:string;balance:string;refresh:()=>void}){
  const provider="PAYSTACK";
  const [url,setUrl]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [qr,setQr]=useState("");
  useEffect(()=>{
    if(!url)return;
    let stopped=false;
    void import("qrcode").then(q=>q.toDataURL(url,{width:220})).then(data=>{if(!stopped)setQr(data)}).catch(()=>{});
    const timer=setInterval(refresh,5000);
    return ()=>{stopped=true;clearInterval(timer)};
  },[url,refresh]);
  async function prepare(){
    setBusy(true);setError("");
    try{
      const {data}=await api.post("/payments/pilot-checkout",{invoiceId,provider,sandboxOnly:true});
      const link=new URL(data.url);
      const host="checkout.paystack.com";
      if(data.environment!=="SANDBOX"||link.origin!=="https://"+host||link.username||link.password)throw new Error();
      setUrl(link.href);
    }catch(err:any){setError(err?.response?.data?.error||"Check the test payment history before retrying.");}
    finally{setBusy(false);}
  }
  return <section style={{padding:16,border:"1px solid var(--border-color)",borderRadius:12,marginBottom:20}}>
    <strong>Fictional checkout · {balance}</strong>
    <p>Test only. Do not record this payment manually.</p>
    {!url?<><p>Paystack sandbox only</p>
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={prepare}>{busy?"Preparing…":"Create test link"}</button></>:
    <>{qr&&<div><img alt="Scan to open Paystack TEST checkout" src={qr}/></div>}<a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer">Open test checkout</a>
    <button className="btn btn-secondary" type="button" onClick={refresh}>Refresh bill</button>
    <p>Waiting for Paystack. This bill refreshes automatically. Do not collect again.</p></>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
