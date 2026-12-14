import React from 'react';
import { useAuthStore } from '@/store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { hospitalName as defaultHospitalName, hospitalLogo, hospitalDetail } from "@/lib/hospital";

interface PrintableFamilyReceiptProps {
  transaction: any;
  family: any;
}

// A family DEPOSIT is a FamilyTransaction row, not a Payment — it has no receiptNo
// and no invoice, so PrintableReceipt (which expects a Payment) doesn't fit here.
// Deliberately has no VerificationQR: /api/verify's RECEIPT type looks up
// prisma.payment.findUnique, which a FamilyTransaction id would never match.
export const PrintableFamilyReceipt = React.forwardRef<HTMLDivElement, PrintableFamilyReceiptProps>(
  ({ transaction, family }, ref) => {
    const { user } = useAuthStore();

    const { data: settings } = useQuery({
      queryKey: ["app-settings"],
      queryFn: () => api.get("/settings").then((res) => res.data),
    });

    if (!transaction || !family) return null;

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
            <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>Family Account Deposit Receipt</h2>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 8 }}>
              Date: {new Date(transaction.createdAt).toLocaleDateString("en-GB")} {new Date(transaction.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
            </div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Status: <span style={{ fontWeight: "bold", color: "#059669" }}>SUCCESSFUL</span></div>
          </div>
        </div>

        {/* Family & Deposit Info */}
        <div style={{ marginBottom: 30, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 30 }}>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4, textTransform: "uppercase" }}>Family Account</h3>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>{family.familyName}</div>
            {family.contactPhone && <div style={{ fontSize: "0.85rem", marginTop: 2, color: "#555" }}>Phone: {family.contactPhone}</div>}
            {family.contactEmail && <div style={{ fontSize: "0.85rem", marginTop: 2, color: "#555" }}>Email: {family.contactEmail}</div>}
          </div>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "0.95rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4, textTransform: "uppercase" }}>Deposit Info</h3>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Reference: <strong>{transaction.reference || "N/A"}</strong></div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Notes: <strong>{transaction.notes || "N/A"}</strong></div>
          </div>
        </div>

        {/* Amount */}
        <div style={{ padding: "20px 24px", background: "#f0fdf4", border: "2px solid #16a34a", borderRadius: 8, textAlign: "center", marginBottom: 40 }}>
          <div style={{ fontSize: "0.85rem", color: "#15803d", marginBottom: 6, textTransform: "uppercase", fontWeight: 800, letterSpacing: 1 }}>Amount Deposited</div>
          <div style={{ fontSize: "2.2rem", fontWeight: 900, color: "#166534" }}>
            ₦{Number(transaction.amount).toLocaleString("en-NG", { minimumFractionDigits: 2 })}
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
              Authorized Signature
              <br />
              <span style={{ fontSize: "0.75rem", color: "#555", fontWeight: 400 }}>
                {transaction.processedBy ? `${transaction.processedBy.firstName} ${transaction.processedBy.lastName}` : (user ? `${user.firstName} ${user.lastName}` : "System")}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ marginTop: 80, textAlign: "center", borderTop: "1px solid #eee", paddingTop: 20 }}>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "#555" }}>Thank you for choosing {hospitalName}.</p>
          <p style={{ margin: "4px 0 0", fontSize: "0.85rem", color: "#555" }}>Printed by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
        </div>
      </div>
    );
  }
);
PrintableFamilyReceipt.displayName = 'PrintableFamilyReceipt';
