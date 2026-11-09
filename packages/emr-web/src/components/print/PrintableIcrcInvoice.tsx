import React from 'react';

// The ICRC "Individual Patient Treatment Form" — the layout ICRC requires on the
// invoices of its beneficiaries (staff and their dependants). Rendered by
// PrintableInvoice in place of the standard invoice when the patient's corporate
// organization has invoiceFormat === "ICRC" (set on Admin → Corporate Organizations).

interface PrintableIcrcInvoiceProps {
  inv: any;
  hospitalName: string;
  diagnosisEntries: string[];
}

const SECTIONS: { no: number; label: React.ReactNode }[] = [
  { no: 1, label: <>Consultation:<br /><small>exact type (general, follow up or which specialization)</small></> },
  { no: 2, label: <>Drugs/ Infusion/ Blood Transfusion<br /><small>(one drug per line)</small></> },
  { no: 3, label: <>Laboratory Investigation<br /><small>(one investigation per line)</small></> },
  { no: 4, label: <>Imaging and Radiological Investigation<br /><small>(specify)</small></> },
  { no: 5, label: <>Surgeries/ Anaesthesia/ Theatre<br /><small>(specify)</small></> },
  { no: 6, label: <>Antenatal</> },
  { no: 7, label: <>Delivery:<br /><small>(SVD/ Assisted VD/CS)</small></> },
  { no: 8, label: <>Physiotherapy<br /><small>(No sessions)</small></> },
  { no: 9, label: <>Admission<br /><small>(General or Amenity ward, No sessions)</small></> },
  { no: 10, label: <>Others<br /><small>(specify)</small></> },
];

// Maps an invoice line to its form section, primarily by the billed service's
// category. Lines with no service (free-text charges) fall back to their description.
function sectionFor(line: any): number {
  if (line.drugItemId || line.drugItem) return 2;
  const text = `${line.service?.name || ""} ${line.description || ""}`.toLowerCase();
  if (/physio/.test(text)) return 8;
  switch (line.service?.category) {
    case "CONSULTATION": return 1;
    case "BLOOD_BANK": return 2;
    case "LABORATORY":
    case "INVESTIGATION": return 3;
    case "RADIOLOGY":
    case "ULTRASOUND": return 4;
    case "SURGICAL_PROCEDURE": return 5;
    case "ANC": return 6;
    case "LABOUR": return 7;
    case "WARD":
    case "AMENITY_WARD": return 9;
  }
  if (!line.service) {
    if (/consult/.test(text)) return 1;
    if (/surg|theat|anaes/.test(text)) return 5;
    if (/admission|ward|bed/.test(text)) return 9;
  }
  return 10;
}

// Presenting complaints are saved as [{ complaint, duration }] by the consultation
// note, but inpatient admissions may store free text — accept both.
function complaintsText(enc: any): string {
  const pc = enc?.presentingComplaints;
  const parts: string[] = [];
  if (Array.isArray(pc)) {
    for (const c of pc) {
      if (typeof c === "string") { if (c.trim()) parts.push(c.trim()); continue; }
      if (c?.complaint) parts.push(c.duration ? `${c.complaint} (${c.duration})` : c.complaint);
    }
  } else if (typeof pc === "string" && pc.trim()) {
    parts.push(pc.trim());
  }
  return parts.join("; ") || enc?.historyOfPresentingComplaint || "";
}

function ageInYears(dob?: string | null): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age--;
  return age;
}

const naira = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

const cell: React.CSSProperties = { border: "1px solid #000", padding: "5px 7px", fontSize: "0.8rem", verticalAlign: "top" };
const labelCell: React.CSSProperties = { ...cell, fontWeight: 600, whiteSpace: "nowrap" };
const rowHeight = 24;

export const PrintableIcrcInvoice = React.forwardRef<HTMLDivElement, PrintableIcrcInvoiceProps>(
  ({ inv, hospitalName, diagnosisEntries }, ref) => {
    const patient = inv.patient || {};
    const patientName = `${patient.firstName || ""} ${patient.lastName || ""}`.trim();
    const relationship: string | null = patient.corporateRelationship || null;
    const isDependant = relationship === "SPOUSE" || relationship === "CHILD";
    const staffName = isDependant ? patient.corporateStaffName || "" : relationship === "STAFF" ? patientName : "";
    const age = ageInYears(patient.dob);
    const relationshipLabel = relationship ? relationship.charAt(0) + relationship.slice(1).toLowerCase() : "";
    const relationshipAge = [relationshipLabel, age !== null ? `(${age} yrs)` : ""].filter(Boolean).join(" ");
    const invoiceDate = inv.issuedAt || inv.createdAt;

    // Rejected lines were moved to an out-of-pocket invoice by the corporate desk
    // review (POST /hmo/invoices/:id/approve), so they aren't charged to ICRC.
    const lines = (inv.lines || []).filter((l: any) => l.approvalStatus !== "REJECTED");
    const bySection = new Map<number, any[]>();
    for (const l of lines) {
      const no = sectionFor(l);
      bySection.set(no, [...(bySection.get(no) || []), l]);
    }
    const subtotal = lines.reduce((sum: number, l: any) => sum + Number(l.totalPrice || 0), 0);
    const discount = Number(inv.discount || 0);
    const total = Math.max(0, subtotal - discount);

    const doctor = inv.encounter?.doctor;
    const complaints = complaintsText(inv.encounter);

    return (
      <div ref={ref} style={{ padding: "24px 28px", fontFamily: "'Inter', Arial, sans-serif", color: "#000", background: "#fff" }}>
        <style>{`@page { size: A4; margin: 10mm; } tr { page-break-inside: avoid; }`}</style>

        {/* Header block */}
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            <tr>
              <td rowSpan={6} style={{ ...cell, width: "13%", textAlign: "center", verticalAlign: "middle", fontSize: "1.6rem", fontWeight: 300, letterSpacing: 1 }}>ICRC</td>
              <td colSpan={4} style={{ ...cell, textAlign: "center", fontWeight: 700, fontSize: "0.85rem" }}>
                INTERNATIONAL COMMITTEE OF THE RED CROSS (ICRC) - INDIVIDUAL PATIENT TREATMENT FORM
              </td>
            </tr>
            <tr>
              <td style={labelCell}>Name of Hospital:</td>
              <td colSpan={3} style={cell}>{hospitalName}</td>
            </tr>
            <tr>
              <td style={labelCell}>Name of Staff:</td>
              <td style={cell}>{staffName}</td>
              <td style={labelCell}>Staff ID NO:</td>
              <td style={cell}>{patient.corporateIdNumber || ""}</td>
            </tr>
            <tr>
              <td style={labelCell}>Phone number:</td>
              <td style={cell}>{patient.phone || ""}</td>
              <td style={labelCell}>Cost Center:</td>
              <td style={cell}>{patient.corporateCostCenter || ""}</td>
            </tr>
            <tr>
              <td style={labelCell}>Name of Patient:</td>
              <td style={cell}>{patientName}</td>
              <td style={labelCell}>Staff/Spouse/Child(Age):</td>
              <td style={cell}>{relationshipAge}</td>
            </tr>
            <tr>
              <td style={labelCell}>Date:</td>
              <td style={cell}>{invoiceDate ? new Date(invoiceDate).toLocaleDateString("en-GB") : ""}</td>
              <td style={labelCell}>Staff Health Signature:</td>
              <td style={cell}></td>
            </tr>
          </tbody>
        </table>

        {/* Services table */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: -1 }}>
          <colgroup>
            <col style={{ width: "5%" }} />
            <col style={{ width: "18%" }} />
            <col style={{ width: "55%" }} />
            <col style={{ width: "22%" }} />
          </colgroup>
          <thead>
            <tr>
              <th style={{ ...cell, textAlign: "left" }}>No</th>
              <th style={cell}>Services Render</th>
              <th style={cell}>Details of Service Rendered</th>
              <th style={cell}>Charges per Services</th>
            </tr>
          </thead>
          <tbody>
            {SECTIONS.map(({ no, label }) => {
              const sectionLines = bySection.get(no) || [];
              const rows = sectionLines.length > 0 ? sectionLines : [null];
              return rows.map((l: any, i: number) => (
                <tr key={`${no}-${l?.id ?? i}`} style={{ height: rowHeight }}>
                  {i === 0 && (
                    <>
                      <td rowSpan={rows.length} style={{ ...cell, textAlign: "center", verticalAlign: "middle" }}>{no}</td>
                      <td rowSpan={rows.length} style={{ ...cell, textAlign: "center", verticalAlign: "middle" }}>{label}</td>
                    </>
                  )}
                  <td style={cell}>
                    {l && (
                      <>
                        {l.description}
                        {Number(l.quantity) > 1 && <span style={{ color: "#333" }}> — {l.quantity} × {naira(Number(l.unitPrice))}</span>}
                      </>
                    )}
                  </td>
                  <td style={{ ...cell, textAlign: "right" }}>{l ? naira(Number(l.totalPrice)) : ""}</td>
                </tr>
              ));
            })}
            {discount > 0 && (
              <tr>
                <td colSpan={2} style={cell}></td>
                <td style={{ ...cell, textAlign: "right" }}>Less discount</td>
                <td style={{ ...cell, textAlign: "right" }}>- {naira(discount)}</td>
              </tr>
            )}
            <tr>
              <td colSpan={2} style={cell}></td>
              <td style={{ ...cell, textAlign: "center", fontWeight: 700 }}>TOTAL Charges (NGN)</td>
              <td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{naira(total)}</td>
            </tr>
          </tbody>
        </table>

        {/* Clinical summary and signatures */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: -1 }}>
          <colgroup>
            <col style={{ width: "14%" }} />
            <col style={{ width: "66%" }} />
            <col style={{ width: "6%" }} />
            <col style={{ width: "14%" }} />
          </colgroup>
          <tbody>
            <tr style={{ height: 70 }}>
              <td style={{ ...cell, textAlign: "center", verticalAlign: "middle" }}>Presenting Complain</td>
              <td colSpan={3} style={cell}>{complaints}</td>
            </tr>
            <tr style={{ height: 70 }}>
              <td style={{ ...cell, textAlign: "center", verticalAlign: "middle" }}>DIAGNOSIS<br /><small>(appropriate)</small></td>
              <td colSpan={3} style={cell}>{diagnosisEntries.join("; ")}</td>
            </tr>
            <tr style={{ height: 40 }}>
              <td style={labelCell}>Doctor&apos;s Signature:</td>
              <td colSpan={3} style={{ ...cell, verticalAlign: "bottom", fontSize: "0.75rem", color: "#333" }}>
                {doctor ? `Dr. ${doctor.firstName} ${doctor.lastName}` : ""}
              </td>
            </tr>
            <tr style={{ height: 40 }}>
              <td style={labelCell}>Patients Signature:</td>
              <td style={cell}></td>
              <td style={{ ...labelCell, verticalAlign: "middle" }}>DATE</td>
              <td style={cell}></td>
            </tr>
          </tbody>
        </table>

        <div style={{ marginTop: 10, fontSize: "0.7rem", color: "#444", display: "flex", justifyContent: "space-between" }}>
          <span>Hospital Invoice No: {inv.invoiceNo} | Hospital No: {patient.hospitalNumber}</span>
          <span>{hospitalName}</span>
        </div>
      </div>
    );
  }
);
PrintableIcrcInvoice.displayName = 'PrintableIcrcInvoice';
