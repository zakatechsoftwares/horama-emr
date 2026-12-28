import { PAYMENT_TEST } from "@/lib/paymentTest";
import React from 'react';
import { useAuthStore } from '@/store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { VerificationQR } from './VerificationQR';
import { hospitalName as defaultHospitalName, hospitalLogo, hospitalDetail } from "@/lib/hospital";

interface PrintableReceiptProps {
  payment: any;
}

export const PrintableReceipt = React.forwardRef<HTMLDivElement, PrintableReceiptProps>(
  ({ payment }, ref) => {
    const { user } = useAuthStore();
    
    const { data: settings } = useQuery({
      queryKey: ["app-settings"],
      queryFn: () => api.get("/settings").then((res) => res.data),
    });

    if (!payment) return null;
    const credit=PAYMENT_TEST && (payment.payment_source==="PROVIDER_RETURN"||(payment.method==="PAYMENT_LINK"&&Number(payment.amount)<0));
    const approver=payment.processedBy;
    const approverName=[approver?.firstName,approver?.lastName].filter(Boolean).join(" ")||"Approver unavailable";

    const hospitalName = settings?.HOSPITAL_NAME || defaultHospitalName();
    const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
    const hospitalPhone = settings?.HOSPITAL_PHONE || hospitalDetail("phone", "+234 800 000 0000");
    const hospitalEmail = settings?.HOSPITAL_EMAIL || hospitalDetail("email", "contact@horamahospital.com");

    return (
      <div ref={ref} style={{ padding: "40px 50px", fontFamily: "'Inter', sans-serif", color: "#000", background: "#fff", minHeight: "100vh" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 30 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <img src={hospitalLogo()} alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8 }} />
            <div>
              <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800, color: "#111" }}>{hospitalName}</h1>
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "#555" }}>{hospitalTagline}</p>
              <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#555" }}>Email: {hospitalEmail} | Tel: {hospitalPhone}</p>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>{PAYMENT_TEST ? (credit?"TEST Credit Receipt":"TEST Payment Receipt") : "Payment Receipt"}</h2>
            <div style={{ fontSize: "1rem", fontWeight: 600, marginTop: 8 }}>#{payment.receiptNo}</div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Date: {new Date(payment.paidAt).toLocaleDateString("en-GB")} {new Date(payment.paidAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Status: <span style={{ fontWeight: "bold", color: credit ? "#9a3412" : "#059669" }}>{credit ? "REVERSED" : "SUCCESSFUL"}</span></div>
          </div>
        </div>

        {/* Customer & Payment Info Details */}
        <div style={{ marginBottom: 30, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 30 }}>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4, textTransform: "uppercase" }}>Patient Details</h3>
            {payment.invoice?.patient ? (
              <>
                <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>{payment.invoice.patient.firstName} {payment.invoice.patient.lastName}</div>
                <div style={{ fontSize: "0.85rem", marginTop: 4, color: "#333" }}>Hospital No: <strong>{payment.invoice.patient.hospitalNumber}</strong></div>
                {payment.invoice.patient.phone && (
                  <div style={{ fontSize: "0.85rem", marginTop: 2, color: "#555" }}>Phone: {payment.invoice.patient.phone}</div>
                )}
              </>
            ) : (
              <div style={{ fontSize: "0.95rem", fontWeight: 600 }}>N/A</div>
            )}
          </div>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4, textTransform: "uppercase" }}>Payment Info</h3>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Payment Method: <strong>{PAYMENT_TEST && payment.method==="PAYSTACK_EXTERNAL" ? "Paystack link (cashier confirmed)" : payment.method.replace(/_/g, " ")}</strong></div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Reference: <strong>{payment.reference || "N/A"}</strong></div>
            {payment.invoice?.invoiceNo && (
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Invoice No: <strong>{payment.invoice.invoiceNo}</strong></div>
            )}
          </div>
        </div>

        {/* Itemized Invoice Breakdown Table */}
        <div style={{ marginBottom: 30 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: "0.95rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, borderBottom: "2px solid #000", paddingBottom: 6 }}>
            Billed Items Breakdown
          </h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr style={{ background: "#f1f5f9", borderBottom: "2px solid #cbd5e1" }}>
                <th style={{ padding: "8px 10px", textAlign: "left" }}>#</th>
                <th style={{ padding: "8px 10px", textAlign: "left" }}>Item Description</th>
                <th style={{ padding: "8px 10px", textAlign: "center", width: 60 }}>Qty</th>
                <th style={{ padding: "8px 10px", textAlign: "right", width: 110 }}>Unit Price (₦)</th>
                <th style={{ padding: "8px 10px", textAlign: "right", width: 120 }}>Total (₦)</th>
              </tr>
            </thead>
            <tbody>
              {payment.invoice?.lines && payment.invoice.lines.length > 0 ? (
                payment.invoice.lines.map((line: any, idx: number) => {
                  const desc = line.description || line.service?.name || line.drugItem?.genericName || `Item #${idx + 1}`;
                  const qty = line.quantity || 1;
                  const price = Number(line.unitPrice || 0);
                  const total = Number(line.totalPrice || line.amount || price * qty);
                  return (
                    <tr key={idx} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "8px 10px", color: "#64748b" }}>{idx + 1}</td>
                      <td style={{ padding: "8px 10px", fontWeight: 600, color: "#1e293b" }}>{desc}</td>
                      <td style={{ padding: "8px 10px", textAlign: "center" }}>{qty}</td>
                      <td style={{ padding: "8px 10px", textAlign: "right" }}>{price.toLocaleString("en-NG", { minimumFractionDigits: 2 })}</td>
                      <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 700 }}>{total.toLocaleString("en-NG", { minimumFractionDigits: 2 })}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} style={{ padding: "16px 10px", textAlign: "center", color: "#64748b", fontStyle: "italic" }}>
                    Payment towards Invoice #{payment.invoice?.invoiceNo || "N/A"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Financial Summary & Amount Paid */}
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 30, marginBottom: 40, alignItems: "start" }}>
          <div style={{ padding: "16px 20px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8 }}>
            <div style={{ fontSize: "0.8rem", color: "#64748b", textTransform: "uppercase", fontWeight: 700, marginBottom: 8 }}>Financial Summary</div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: "0.85rem" }}>
              <span style={{ color: "#475569" }}>Invoice Subtotal:</span>
              <span style={{ fontWeight: 600 }}>₦{Number(payment.invoice?.totalAmount || payment.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}</span>
            </div>
            {Number(payment.invoice?.discount || 0) > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: "0.85rem", color: "#059669" }}>
                <span>Discount Applied:</span>
                <span style={{ fontWeight: 600 }}>- ₦{Number(payment.invoice.discount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: "0.85rem", borderTop: "1px solid #cbd5e1", marginTop: 4, fontWeight: 700 }}>
              <span>Net Payable:</span>
              <span>₦{Number(payment.invoice?.netAmount || payment.invoice?.totalAmount || payment.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}</span>
            </div>
            {payment.invoice?.paidAmount !== undefined && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: "0.85rem", color: "#0284c7" }}>
                <span>Total Paid to Date:</span>
                <span style={{ fontWeight: 700 }}>₦{Number(payment.invoice.paidAmount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            {payment.invoice?.balanceDue !== undefined && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: "0.85rem", color: Number(payment.invoice.balanceDue) > 0 ? "#dc2626" : "#059669", fontWeight: 700 }}>
                <span>Balance Remaining:</span>
                <span>₦{Number(payment.invoice.balanceDue).toLocaleString("en-NG", { minimumFractionDigits: 2 })}</span>
              </div>
            )}
          </div>

          <div style={{ padding: "20px 24px", background: "#f0fdf4", border: "2px solid #16a34a", borderRadius: 8, textAlign: "center" }}>
            <div style={{ fontSize: "0.85rem", color: "#15803d", marginBottom: 6, textTransform: "uppercase", fontWeight: 800, letterSpacing: 1 }}>{credit?"Payment reversed":"Amount Paid (This Receipt)"}</div>
            <div style={{ fontSize: "2.2rem", fontWeight: 900, color: "#166534" }}>
              ₦{Number(payment.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        {/* Signatures */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40, marginTop: 40 }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderBottom: "1px solid #000", width: "80%", margin: "0 auto", height: 40 }}></div>
            <div style={{ marginTop: 8, fontSize: "0.85rem", fontWeight: 600 }}>Customer Signature</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderBottom: "1px solid #000", width: "80%", margin: "0 auto", height: 40 }}></div>
            <div style={{ marginTop: 8, fontSize: "0.85rem", fontWeight: 600 }}>
              {credit?"Approved by":PAYMENT_TEST && payment.method==="PAYSTACK_EXTERNAL"?"Confirmed by":"Authorized Signature"}
              <br />
              <span style={{ fontSize: "0.75rem", color: "#555", fontWeight: 400 }}>
                {credit ? approverName : PAYMENT_TEST && (payment.payment_source || payment.method === "PAYMENT_LINK") ? "Online payment (provider)" : payment.processedBy ? `${payment.processedBy.firstName} ${payment.processedBy.lastName}` : (user ? `${user.firstName} ${user.lastName}` : "System")}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ marginTop: 40, display: "flex", justifyContent: "center", alignItems: "center", gap: 16, borderTop: "1px solid #eee", paddingTop: 16 }}>
          {credit&&<p>{payment.notes}</p>}
          <VerificationQR type="RECEIPT" id={payment.id} />
          <div style={{ fontSize: "0.8rem", color: "#64748b", textAlign: "center" }}>
            <p style={{ margin: 0 }}>Thank you for choosing {defaultHospitalName()}.</p>
            <p style={{ margin: "4px 0 0" }}>Printed by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
          </div>
        </div>
      </div>
    );
  }
);
PrintableReceipt.displayName = 'PrintableReceipt';
