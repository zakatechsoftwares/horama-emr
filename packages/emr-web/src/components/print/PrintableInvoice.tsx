import React from 'react';
import { useAuthStore } from '@/store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { VerificationQR } from './VerificationQR';
import { PrintableIcrcInvoice } from './PrintableIcrcInvoice';
import { hospitalName as defaultHospitalName, hospitalLogo, hospitalDetail } from "@/lib/hospital";

interface PrintableInvoiceProps {
  inv: any;
}

// Diagnosis entries have historically been saved as either plain strings or
// { diagnosis } / { problem } objects (see doctor/directory's identical fallback) —
// normalize both shapes rather than assuming the newer plain-string-array format.
function diagnosisLabel(entry: any): string {
  if (typeof entry === "string") return entry;
  return entry?.diagnosis || entry?.problem || entry?.name || "";
}

export const PrintableInvoice = React.forwardRef<HTMLDivElement, PrintableInvoiceProps>(
  ({ inv }, ref) => {
    const { user } = useAuthStore();
    const { data: settings } = useQuery({
      queryKey: ["app-settings"],
      queryFn: () => api.get("/settings").then((res) => res.data),
    });

    const hospitalName = settings?.HOSPITAL_NAME || defaultHospitalName();
    const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
    const hospitalPhone = settings?.HOSPITAL_PHONE || hospitalDetail("phone", "+234 800 000 0000");
    const hospitalEmail = settings?.HOSPITAL_EMAIL || hospitalDetail("email", "contact@horamahospital.com");

    // Corporate organizations need the diagnosis on the invoice for their own
    // reimbursement/records — problemList is the primary diagnosis entered on the
    // encounter, falling back to differentialDiagnoses if no problem list was saved.
    const problemList = Array.isArray(inv.encounter?.problemList) ? inv.encounter.problemList : [];
    const differentials = Array.isArray(inv.encounter?.differentialDiagnoses) ? inv.encounter.differentialDiagnoses : [];
    const diagnosisEntries = (problemList.length > 0 ? problemList : differentials).map(diagnosisLabel).filter(Boolean);

    // Some organizations require their own form instead of the hospital invoice —
    // chosen per organization on Admin → Corporate Organizations.
    if (inv.paymentType === "CORPORATE_DEFERRED" && inv.patient.corporateOrganization?.invoiceFormat === "ICRC") {
      return <PrintableIcrcInvoice ref={ref} inv={inv} hospitalName={hospitalName} diagnosisEntries={diagnosisEntries} />;
    }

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
            <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>Invoice</h2>
            <div style={{ fontSize: "1rem", fontWeight: 600, marginTop: 8 }}>#{inv.invoiceNo}</div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Date: {new Date(inv.issuedAt).toLocaleDateString()}</div>
            <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Status: <span style={{ fontWeight: "bold", color: inv.status === "PAID" ? "#059669" : "#111" }}>{inv.status}</span></div>
          </div>
        </div>

        {/* Patient Details */}
        <div style={{ marginBottom: 30, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Billed To</h3>
            <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{inv.patient.firstName} {inv.patient.lastName}</div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Hospital No: {inv.patient.hospitalNumber}</div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Phone: {inv.patient.phone || "N/A"}</div>
          </div>
          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Payment Information</h3>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Type: {inv.paymentType.replace("_", " ")}</div>
            {inv.paymentType === "INSURANCE" && inv.patient.hmoCompany && (
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>HMO: {inv.patient.hmoCompany.name}</div>
            )}
            {inv.paymentType === "CORPORATE_DEFERRED" && inv.patient.corporateOrganization && (
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Organization: {inv.patient.corporateOrganization.name}</div>
            )}
            {inv.patient.familyProfile && (inv.paymentType === "FAMILY_DEFERRED" || inv.paymentType === "FAMILY_ACCOUNT") && (
              <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Family Account: {inv.patient.familyProfile.familyName}</div>
            )}
          </div>
        </div>

        {/* Diagnosis — required on corporate-billed invoices for the organization's
            own reimbursement/records. */}
        {inv.paymentType === "CORPORATE_DEFERRED" && diagnosisEntries.length > 0 && (
          <div style={{ marginBottom: 30 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Diagnosis</h3>
            <div style={{ fontSize: "0.9rem" }}>{diagnosisEntries.join(", ")}</div>
          </div>
        )}

        {/* Services Table */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 30 }}>
          <thead>
            <tr>
              <th style={{ padding: "10px 8px", textAlign: "left", borderBottom: "2px solid #000", fontSize: "0.9rem" }}>Description</th>
              <th style={{ padding: "10px 8px", textAlign: "center", borderBottom: "2px solid #000", fontSize: "0.9rem" }}>Qty</th>
              <th style={{ padding: "10px 8px", textAlign: "right", borderBottom: "2px solid #000", fontSize: "0.9rem" }}>Unit Price</th>
              <th style={{ padding: "10px 8px", textAlign: "right", borderBottom: "2px solid #000", fontSize: "0.9rem" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l: any) => (
              <tr key={l.id}>
                <td style={{ padding: "10px 8px", borderBottom: "1px solid #eee", fontSize: "0.9rem" }}>{l.description}</td>
                <td style={{ padding: "10px 8px", borderBottom: "1px solid #eee", fontSize: "0.9rem", textAlign: "center" }}>{l.quantity}</td>
                <td style={{ padding: "10px 8px", borderBottom: "1px solid #eee", fontSize: "0.9rem", textAlign: "right" }}>₦{Number(l.unitPrice).toLocaleString()}</td>
                <td style={{ padding: "10px 8px", borderBottom: "1px solid #eee", fontSize: "0.9rem", textAlign: "right", fontWeight: 600 }}>₦{Number(l.totalPrice).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <table style={{ width: "300px", borderCollapse: "collapse" }}>
            <tbody>
              <tr>
                <td style={{ padding: "6px 8px", fontSize: "0.9rem", textAlign: "right" }}>Subtotal:</td>
                <td style={{ padding: "6px 8px", fontSize: "0.9rem", textAlign: "right", fontWeight: 600 }}>₦{Number(inv.totalAmount).toLocaleString()}</td>
              </tr>
              {Number(inv.discount) > 0 && (
                <tr>
                  <td style={{ padding: "6px 8px", fontSize: "0.9rem", textAlign: "right", color: "#e11d48" }}>Discount:</td>
                  <td style={{ padding: "6px 8px", fontSize: "0.9rem", textAlign: "right", fontWeight: 600, color: "#e11d48" }}>- ₦{Number(inv.discount).toLocaleString()}</td>
                </tr>
              )}
              <tr>
                <td style={{ padding: "8px 8px", fontSize: "1.1rem", textAlign: "right", fontWeight: 700, borderTop: "2px solid #000" }}>Total Due:</td>
                <td style={{ padding: "8px 8px", fontSize: "1.1rem", textAlign: "right", fontWeight: 700, borderTop: "2px solid #000" }}>₦{Number(inv.balanceDue).toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        </div>
        
        {/* Signature Block — corporate-billed invoices are typically countersigned as
            proof of service for the organization's own reimbursement/records, the way
            a certificate is countersigned; other payment types don't need this. */}
        {inv.paymentType === "CORPORATE_DEFERRED" && (
          <div style={{ marginTop: 50, display: "flex", justifyContent: "space-between", gap: 40 }}>
            <div style={{ textAlign: "center", flex: 1 }}>
              <div style={{ borderBottom: "1px solid #000", height: 40 }} />
              <div style={{ marginTop: 8, fontSize: "0.85rem", fontWeight: 600 }}>Doctor's Name & Signature</div>
              {inv.encounter?.doctor && (
                <div style={{ fontSize: "0.8rem", color: "#555" }}>Dr. {inv.encounter.doctor.firstName} {inv.encounter.doctor.lastName}</div>
              )}
            </div>
            <div style={{ textAlign: "center", flex: 1 }}>
              <div style={{ borderBottom: "1px solid #000", height: 40 }} />
              <div style={{ marginTop: 8, fontSize: "0.85rem", fontWeight: 600 }}>Client's Name & Signature</div>
              {inv.patient.corporateOrganization && (
                <div style={{ fontSize: "0.8rem", color: "#555" }}>{inv.patient.corporateOrganization.name}</div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div style={{ marginTop: 40, display: "flex", justifyContent: "center", alignItems: "center", gap: 16, borderTop: "1px solid #eee", paddingTop: 20 }}>
          <VerificationQR type="INVOICE" id={inv.id} />
          <div style={{ fontSize: "0.85rem", color: "#555", textAlign: "center" }}>
            <p style={{ margin: 0 }}>Thank you for choosing {defaultHospitalName()}.</p>
            <p style={{ margin: "4px 0 0" }}>Generated by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
          </div>
        </div>
      </div>
    );
  }
);
PrintableInvoice.displayName = 'PrintableInvoice';
