import React from 'react';
import { useAuthStore } from '@/store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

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

    const hospitalName = settings?.HOSPITAL_NAME || "Horama Specialist Hospital";
    const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
    const hospitalPhone = settings?.HOSPITAL_PHONE || "+234 800 000 0000";
    const hospitalEmail = settings?.HOSPITAL_EMAIL || "contact@horamahospital.com";

    return (
      <div ref={ref} style={{ padding: "40px 50px", fontFamily: "'Inter', sans-serif", color: "#000", background: "#fff", minHeight: "100vh" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 30 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <img src="/logo.jpg" alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8 }} />
            <div>
              <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800, color: "#111" }}>{hospitalName}</h1>
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "#555" }}>{hospitalTagline}</p>
              <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#555" }}>Email: {hospitalEmail} | Tel: {hospitalPhone}</p>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>Payment Receipt</h2>
            <div style={{ fontSize: "1rem", fontWeight: 600, marginTop: 8 }}>#{payment.receiptNo}</div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Date: {new Date(payment.paidAt).toLocaleDateString("en-GB")} {new Date(payment.paidAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Status: <span style={{ fontWeight: "bold", color: "#059669" }}>SUCCESSFUL</span></div>
          </div>
        </div>

        {/* Details */}
        <div style={{ marginBottom: 40, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 30 }}>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Received From</h3>
            {payment.invoice?.patient ? (
              <>
                <div style={{ fontSize: "0.95rem", fontWeight: 600 }}>{payment.invoice.patient.firstName} {payment.invoice.patient.lastName}</div>
                <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Hospital No: {payment.invoice.patient.hospitalNumber}</div>
              </>
            ) : (
              <div style={{ fontSize: "0.95rem", fontWeight: 600 }}>N/A</div>
            )}
          </div>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Payment Information</h3>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Method: <strong>{payment.method.replace(/_/g, " ")}</strong></div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Reference: {payment.reference || "N/A"}</div>
            {payment.invoice?.invoiceNo && (
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Invoice No: {payment.invoice.invoiceNo}</div>
            )}
          </div>
        </div>

        {/* Amount */}
        <div style={{ padding: "20px 30px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, textAlign: "center", marginBottom: 40 }}>
          <div style={{ fontSize: "1rem", color: "#64748b", marginBottom: 8, textTransform: "uppercase", letterSpacing: 1 }}>Amount Paid</div>
          <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#0f172a" }}>
            ₦{Number(payment.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}
          </div>
        </div>

        {/* Signatures */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 40, marginTop: 80 }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderBottom: "1px solid #000", width: "80%", margin: "0 auto", height: 40 }}></div>
            <div style={{ marginTop: 8, fontSize: "0.85rem", fontWeight: 600 }}>Customer Signature</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderBottom: "1px solid #000", width: "80%", margin: "0 auto", height: 40 }}></div>
            <div style={{ marginTop: 8, fontSize: "0.85rem", fontWeight: 600 }}>
              Authorized Signature
              <br />
              <span style={{ fontSize: "0.75rem", color: "#555", fontWeight: 400 }}>
                {payment.processedBy ? `${payment.processedBy.firstName} ${payment.processedBy.lastName}` : (user ? `${user.firstName} ${user.lastName}` : "System")}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ marginTop: 80, fontSize: "0.85rem", color: "#555", textAlign: "center", borderTop: "1px solid #eee", paddingTop: 20 }}>
          <p>Thank you for choosing Horama Specialist Hospital.</p>
          <p>Printed by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
        </div>
      </div>
    );
  }
);
PrintableReceipt.displayName = 'PrintableReceipt';
