"use client";
import { useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { PrintableInvoice } from "@/components/print/PrintableInvoice";
import { UserRole, NotificationType } from "@emr/shared";
import { useWebSocket } from "@/hooks/useWebSocket";
import toast from "react-hot-toast";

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
  patient: { id: string; firstName: string; lastName: string; hospitalNumber: string; paymentType: string; phone?: string; email?: string; familyApprovalStatus?: string; hmoCompany?: { id: string; name: string }; familyProfile?: { id: string; familyName: string; accountBalance: number } };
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

  const [payMethod, setPayMethod] = useState("CASH");
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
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

  // HMO review state: maps authId → { code, status }
  const [hmoReviewCodes, setHmoReviewCodes] = useState<Record<string, { code: string; status: string }>>({});
  const [savingAuth, setSavingAuth] = useState(false);
  const [showHmoAuthModal, setShowHmoAuthModal] = useState(false);
  const [hmoAuthDraft, setHmoAuthDraft] = useState("");
  const [hmoAuthServices, setHmoAuthServices] = useState<any[]>([]);
  const [sendingHmoAuth, setSendingHmoAuth] = useState(false);
  const [hmoAuthFailed, setHmoAuthFailed] = useState(false);

  const { data: inv } = useQuery<Invoice>({
    queryKey: ["invoice", id],
    queryFn: () => api.get(`/billing/invoices/${id}`).then((r) => r.data),
  });

  const fmt = (n: number) =>
    `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payAmount || parseFloat(payAmount) <= 0) {
      setPayError("Enter a valid amount");
      return;
    }
    setProcessing(true);
    setPayError("");
    setTransferData(null);
    try {
      if (payMethod === "POS") {
        await api.post("/payments/moniepoint-pos", { invoiceId: id, amount: parseFloat(payAmount) });
        toast("Payment request pushed to Moniepoint POS Terminal. Waiting for card insert...");
      } else if (payMethod === "BANK_TRANSFER") {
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

  const printRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Invoice-${inv?.invoiceNo || id}`,
  });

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
        caption: `Hello ${inv.patient.firstName}, please find attached your invoice from Horama Specialist Hospital.`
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
        // Payment link generated but WhatsApp delivery failed
        setMoniepointLink(res.data.paymentUrl);
        toast.error(
          `WhatsApp delivery failed: ${res.data.whatsappError}\n\nPayment link generated — copy it below to share manually.`,
          { duration: 8000 }
        );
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

  const handleWhatsAppAuth = () => {
    if (!inv?.patient.hmoCompany?.id || !inv?.patient.hospitalNumber) {
      toast.error("Patient HMO info is missing");
      return;
    }
    const linesToAuth = inv.lines.filter(l =>
      !l.hmoAuthorization || l.hmoAuthorization.status === "PENDING" || !l.hmoAuthorization.verificationCode
    );
    if (linesToAuth.length === 0) {
      toast("All lines are already authorized.");
      return;
    }

    const services = linesToAuth.map(l => ({
      invoiceLineId: l.id,
      description: l.description
    }));

    setHmoAuthServices(services);

    let diagnosisStr = "Not specified";
    if (inv.encounter?.differentialDiagnoses && Array.isArray(inv.encounter.differentialDiagnoses) && inv.encounter.differentialDiagnoses.length > 0) {
      diagnosisStr = inv.encounter.differentialDiagnoses.map((p: any) => p.diagnosis).join(", ");
    }

    const serviceList = services.map((s, i) => `  ${i + 1}. ${s.description}`).join("\n");
    
    const draft = 
      `Hello ${inv.patient.hmoCompany.name}, we are requesting authorization for:\n` +
      `Patient: ${inv.patient.firstName} ${inv.patient.lastName} (ID: ${inv.patient.hospitalNumber})\n` +
      `Diagnosis: ${diagnosisStr}\n\n` +
      `Services requested:\n${serviceList}\n\n` +
      `Please reply with an authorization code for each service, or indicate if any are denied.`;

    setHmoAuthDraft(draft);
    setShowHmoAuthModal(true);
  };

  const submitWhatsAppAuth = async () => {
    setSendingHmoAuth(true);
    setHmoAuthFailed(false);
    try {
      const res = await api.post("/hmo/request-authorization", {
        patientId: inv!.patient.id,
        hmoCompanyId: inv!.patient.hmoCompany!.id,
        membershipNo: inv!.patient.hospitalNumber,
        services: hmoAuthServices,
        message: hmoAuthDraft
      });
      toast(`Authorization requested via WhatsApp for ${hmoAuthServices.length} services! The HMO will reply shortly. This page will automatically refresh when their reply arrives.`);
      setShowHmoAuthModal(false);
      // Poll every 5 seconds to pick up REVIEW_REQUIRED status
      const poll = setInterval(() => {
        qc.invalidateQueries({ queryKey: ["invoice", id] });
      }, 5000);
      setTimeout(() => clearInterval(poll), 60000); // Stop polling after 60s
      qc.invalidateQueries({ queryKey: ["invoice", id] });
    } catch (e: any) {
      toast.error("Failed to request auth: " + (e.response?.data?.error || e.message));
      setHmoAuthFailed(true);
    } finally {
      setSendingHmoAuth(false);
    }
  };

  const handleSaveAuthorizations = async () => {
    const updates = Object.entries(hmoReviewCodes).map(([authId, val]) => ({
      authId,
      verificationCode: val.code,
      status: val.status,
    }));
    if (updates.length === 0) return;
    setSavingAuth(true);
    try {
      await api.patch("/hmo/authorizations/batch-update", { updates });
      qc.invalidateQueries({ queryKey: ["invoice", id] });
      setHmoReviewCodes({});
      toast.success("Authorizations saved successfully!");
    } catch (e: any) {
      toast.error("Failed to save: " + (e.response?.data?.error || e.message));
    } finally {
      setSavingAuth(false);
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

  const isPaid = inv.status === "PAID";
  const isWaived = inv.status === "WAIVED";
  const isHMO = inv.paymentType === "INSURANCE";
  const isDeferred = inv.paymentType === "FAMILY_DEFERRED";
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
        subtitle={`${inv.patient.firstName} {inv.patient.lastName} — ${inv.patient.hospitalNumber}`}
      />
      <div className="page-content">

        <div style={{ display: "none" }}>
          <PrintableInvoice ref={printRef} inv={inv} />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16, gap: 12 }}>
          <button className="btn btn-secondary" onClick={() => handlePrint()} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)" }}>
            🖨️ Print / Save PDF
          </button>
          <button className="btn btn-secondary" onClick={handleShareWhatsappDocument} disabled={sharingDoc} style={{ borderColor: "var(--border-color)", background: "rgba(255,255,255,0.03)", color: "var(--teal-400)" }}>
            {sharingDoc ? "⏳ Sending..." : "📱 Share via WhatsApp"}
          </button>
        </div>

        {/* HMO WhatsApp Draft Panel */}
        {!isProprietor && showHmoAuthModal && (
          <div className="glass animate-fade-up" style={{ padding: 20, marginBottom: 16, borderLeft: "4px solid var(--violet-400)" }}>
            <h3 style={{ marginBottom: 12, fontSize: "1.1rem", color: "var(--violet-400)" }}>📱 Edit WhatsApp Message to HMO</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 12 }}>
              Review and edit the draft below before sending. The doctor's differential diagnosis has been automatically included.
            </p>
            <textarea
              className="form-control"
              style={{ width: "100%", height: "200px", resize: "vertical", fontFamily: "monospace", fontSize: "0.85rem", marginBottom: 16 }}
              value={hmoAuthDraft}
              onChange={(e) => setHmoAuthDraft(e.target.value)}
            />
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowHmoAuthModal(false)} disabled={sendingHmoAuth}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={submitWhatsAppAuth} disabled={sendingHmoAuth}>
                {sendingHmoAuth ? "Sending..." : hmoAuthFailed ? "Resend to WhatsApp" : "Send WhatsApp Request"}
              </button>
            </div>
          </div>
        )}

        {/* Payment Type Banner */}
        <div className="glass animate-fade-up" style={{ padding: "12px 24px", marginBottom: 16, display: "flex", alignItems: "center", gap: 16, borderLeft: `4px solid ${paymentTypeColor[inv.paymentType] || "var(--text-muted)"}` }}>
          <div>
            <span style={{ fontWeight: 700, color: isPendingFamily ? "var(--teal-400)" : paymentTypeColor[inv.paymentType] }}>
              {inv.paymentType === "INSURANCE" ? "🏥 Insurance (HMO)" : (inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "FAMILY_ACCOUNT") && !isPendingFamily ? "📂 Family / Deferred Account" : isPendingFamily ? "💵 Out of Pocket (Pending Family Approval)" : "💵 Out of Pocket"}
            </span>
            {isHMO && inv.patient.hmoCompany && <span style={{ marginLeft: 12, fontSize: "0.8rem", color: "var(--text-muted)" }}>Company: <strong>{inv.patient.hmoCompany.name}</strong></span>}
            {(inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "FAMILY_ACCOUNT") && inv.patient.familyProfile && !isPendingFamily && (
              <span style={{ marginLeft: 12, fontSize: "0.8rem", color: "var(--text-muted)" }}>Family: <strong>{inv.patient.familyProfile.familyName}</strong></span>
            )}
          </div>
          <span className={`badge ${statusColor[inv.status] || "badge-slate"}`} style={{ marginLeft: "auto" }}>{inv.status}</span>
          
          {isHMO && !isPaid && !isWaived && !isProprietor && inv.lines.some((l: any) => !l.hmoAuthorization || l.hmoAuthorization.status === "PENDING") && (
            <button className="btn btn-secondary btn-sm" onClick={handleWhatsAppAuth}>
              📲 Request Auth for All Pending Services
            </button>
          )}
        </div>

        {/* HMO Review Panel */}
        {!isProprietor && inv.lines.some((l: any) => l.hmoAuthorization?.status === "REVIEW_REQUIRED") && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 16, borderLeft: "4px solid var(--amber-400)", background: "rgba(251,191,36,0.05)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
              <div style={{ fontSize: "1.5rem" }}>⚠️</div>
              <div>
                <div style={{ fontWeight: 700, color: "var(--amber-400)" }}>HMO Reply Received — Review Required</div>
                <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>Read the raw message from the HMO below and manually assign the authorization codes.</div>
              </div>
            </div>

            {/* Raw Message Box */}
            <div style={{ padding: 16, background: "rgba(0,0,0,0.2)", borderRadius: "var(--radius-md)", fontFamily: "monospace", fontSize: "0.85rem", whiteSpace: "pre-wrap", color: "var(--text-primary)", marginBottom: 20 }}>
              {inv.lines.find((l: any) => l.hmoAuthorization?.rawMessage)?.hmoAuthorization?.rawMessage || "No message content found."}
            </div>

            {/* Service Assignment Table */}
            <table className="emr-table" style={{ background: "rgba(255,255,255,0.02)", marginBottom: 16 }}>
              <thead>
                <tr>
                  <th>Service Requested</th>
                  <th style={{ width: 150 }}>Status</th>
                  <th style={{ width: 200 }}>Auth Code</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.filter((l: any) => l.hmoAuthorization?.status === "REVIEW_REQUIRED").map((line: any) => {
                  const authId = line.hmoAuthorization.id;
                  const currentReview = hmoReviewCodes[authId] || { status: "AUTHORIZED", code: "" };
                  
                  return (
                    <tr key={authId}>
                      <td style={{ fontWeight: 500 }}>{line.description}</td>
                      <td>
                        <select 
                          className="form-control" 
                          style={{ padding: "4px 8px", fontSize: "0.85rem", height: 32 }}
                          value={currentReview.status}
                          onChange={(e) => setHmoReviewCodes({ ...hmoReviewCodes, [authId]: { ...currentReview, status: e.target.value } })}
                        >
                          <option value="AUTHORIZED">✅ Authorized</option>
                          <option value="DENIED">⛔ Denied</option>
                        </select>
                      </td>
                      <td>
                        <input 
                          type="text" 
                          className="form-control" 
                          style={{ padding: "4px 8px", fontSize: "0.85rem", height: 32 }}
                          placeholder={currentReview.status === "DENIED" ? "N/A" : "Enter Auth Code..."}
                          value={currentReview.status === "DENIED" ? "" : currentReview.code}
                          onChange={(e) => setHmoReviewCodes({ ...hmoReviewCodes, [authId]: { ...currentReview, code: e.target.value } })}
                          disabled={currentReview.status === "DENIED"}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button className="btn btn-primary" onClick={handleSaveAuthorizations} disabled={savingAuth}>
                {savingAuth ? "Saving..." : "💾 Save Authorizations"}
              </button>
            </div>
          </div>
        )}

        {/* Waived Banner */}
        {isWaived && (
          <div className="glass animate-fade-up" style={{ padding: 24, textAlign: "center", marginBottom: 16, borderLeft: "4px solid var(--text-muted)" }}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>🎟️</div>
            <div style={{ fontWeight: 700, color: "var(--text-muted)", fontSize: "1.1rem" }}>Invoice Waived / Exempted</div>
            {inv.exemptionRequest && <div style={{ marginTop: 8, fontSize: "0.85rem", color: "var(--text-secondary)" }}>Reason: {inv.exemptionRequest.reason}</div>}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 360px", gap: 20 }}>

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

              <table className="emr-table">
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
                    const isPatientPays = isHMO && (!line.hmoAuthorization || line.hmoAuthorization.status === "DENIED");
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
              </table>

              {/* Totals */}
              <div style={{ padding: "16px 24px", borderTop: "1px solid var(--border-color)" }}>
                <div style={{ maxWidth: 300, marginLeft: "auto" }}>
                  {(() => {
                    // Always compute netAmount live to avoid stale DB values
                    const liveNetAmount = Number(inv.totalAmount) - Number(inv.discount || 0);

                    // coveredByHMO = sum of AUTHORIZED line totals
                    const coveredByHMO = isHMO
                      ? inv.lines
                          .filter((l: any) => l.hmoAuthorization?.status === "AUTHORIZED")
                          .reduce((s: number, l: any) => s + Number(l.totalPrice), 0)
                      : 0;

                    // Patient out-of-pocket = discounted net minus what HMO covers
                    const patientTotal = Math.max(0, liveNetAmount - coveredByHMO);

                    // Balance still owed by patient (HMO coverage is not "paid" by patient)
                    const displayBalance = Math.max(0, patientTotal - Number(inv.paidAmount));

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
                <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 12 }}>This patient's bill is added to their running account. Collect cash or generate a payment link when they are ready to pay.</div>
                <div style={{ fontWeight: 700, color: "var(--amber-400)", fontSize: "1.1rem" }}>Balance: {fmt(inv.balanceDue)}</div>
              </div>
            )}

            {/* Main payment form */}
            {!isPaid && !isWaived && !isProprietor && (Number(inv.balanceDue) > 0 || !isHMO) ? (
              <div className="glass animate-fade-up" style={{ padding: 24 }}>
                <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 20 }}>
                  {inv.isClearedToQueue || inv.isClearedForInpatient ? "Collect Deferred Balance" : "Process Payment"}
                </div>
                {payError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.8rem" }}>
                    ⚠️ {payError}
                  </div>
                )}
                <form onSubmit={handlePay}>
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
                    <select className="form-control" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      <option value="CASH">Cash</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="POS">POS / ATM Card</option>
                      {inv.patient.familyProfile && !isPendingFamily && (
                        <option value="FAMILY_ACCOUNT">
                          Family Account ({inv.patient.familyProfile.familyName} - Bal: ₦{Number(inv.patient.familyProfile.accountBalance || 0).toLocaleString()})
                        </option>
                      )}
                    </select>
                  </div>
                  {payMethod !== "CASH" && payMethod !== "POS" && payMethod !== "BANK_TRANSFER" && (
                    <div style={{ marginBottom: 14 }}>
                      <label className="form-label">Reference / Transaction ID</label>
                      <input className="form-control" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Transaction reference..." />
                    </div>
                  )}
                  <button type="submit" className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} disabled={processing || (payMethod === "FAMILY_ACCOUNT" && parseFloat(payAmount || "0") > Number(inv.patient.familyProfile?.accountBalance || 0))}>
                    {processing ? "Processing..." : payMethod === "POS" ? "💳 Push to POS Terminal" : payMethod === "BANK_TRANSFER" ? "🏦 Generate Transfer Account" : payMethod === "FAMILY_ACCOUNT" ? "💰 Deduct from Family Account" : "💵 Record Payment"}
                  </button>
                </form>

                {transferData && (
                  <div style={{ marginTop: 16, padding: 16, background: "rgba(26,94,140,0.1)", border: "1px dashed var(--teal-400)", borderRadius: "var(--radius-md)" }}>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: 8 }}>Please transfer exactly <strong>{fmt(parseFloat(payAmount))}</strong> to:</div>
                    <div style={{ fontWeight: 700, fontSize: "1.2rem", letterSpacing: 2 }}>{transferData.accountNumber}</div>
                    <div style={{ fontSize: "0.9rem", marginTop: 4 }}>{transferData.bankName}</div>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: 2 }}>{transferData.accountName}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--green-400)", marginTop: 12, fontWeight: 600 }}>⏳ Awaiting automatic bank confirmation...</div>
                  </div>
                )}
                <hr style={{ border: "none", borderTop: "1px solid var(--border-color)", margin: "16px 0" }} />
                <button type="button" className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 12 }} onClick={handleMoniepointLink}>
                  🔗 Generate Moniepoint Payment Link
                </button>
                <button type="button" className="btn btn-primary" style={{ width: "100%", justifyContent: "center", background: "var(--green-600)", borderColor: "var(--green-500)" }} onClick={handleWhatsAppLink} disabled={sendingWhatsapp}>
                  {sendingWhatsapp ? "Sending..." : "💬 Send Payment Link via WhatsApp"}
                </button>
              </div>
            ) : isPaid ? (
              <div className="glass animate-fade-up" style={{ padding: 24, textAlign: "center" }}>
                <div style={{ fontSize: "2.5rem", marginBottom: 12 }}>✅</div>
                <div style={{ fontWeight: 700, color: "var(--green-400)" }}>Invoice Fully Paid</div>
              </div>
            ) : isWaived ? null : null}

            {/* HMO Instructions Panel */}
            {isHMO && !isPaid && !isWaived && !isProprietor && (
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
            {!isPaid && !isWaived && !isProprietor && (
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

                {/* Queue Clearance Request */}
                {!showClearance ? (
                  <button className="btn btn-secondary" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }} onClick={() => setShowClearance(true)}>
                    🔓 Request Queue Clearance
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

            <button className="btn btn-secondary" onClick={() => router.push(isProprietor ? "/proprietor/payments" : "/cashier")} style={{ justifyContent: "center" }}>
              {isProprietor ? "← Back to Payment Logs" : "← Back to Invoices"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
