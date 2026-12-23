import React from 'react';
import { LetterheadFooter } from "@/components/print/HoramaLetterhead";
import { useAuthStore } from '@/store/authStore';
import { LabResultTable, ReportHeader, PatientInfoPanel, CriticalBanner, authorisedBy } from './PrintableLabReportSection';
import { VerificationQR } from './VerificationQR';

const LAB_DISCIPLINE_LABELS: Record<string, string> = {
  HAEMATOLOGY: "Haematology",
  IMMUNOLOGY: "Immunology",
  CHEMICAL_PATHOLOGY: "Chemical Pathology",
  MICROBIOLOGY: "Microbiology",
  HISTOPATHOLOGY: "Histopathology",
};
const UNCLASSIFIED_LABEL = "Unclassified";

interface PrintableLabReportBatchProps {
  patient: any;
  investigations: any[]; // completed investigations for this patient, each shaped like PrintableLabReport's labResult
  /**
   * Compact layout for the selectable multi-result print (useLabResultsPrint), which
   * must fit on at most two pages: no forced page break per discipline, tighter
   * spacing (see .lab-print-compact in globals.css). The print hook scales the whole
   * report down further if it still doesn't fit.
   */
  compact?: boolean;
  /** Id of the recorded printout (POST /investigations/report-prints); its QR code
   *  links to /verify/LAB_REPORT/<id> so the paper can be checked for authenticity. */
  reportId?: string | null;
}

// One PDF for a patient's completed results, grouped by lab discipline — each discipline
// group starts on a fresh page (`pageBreakBefore`), reusing the exact same per-investigation
// rendering as the single-result print (LabResultTable) so results look identical either way.
export const PrintableLabReportBatch = React.forwardRef<HTMLDivElement, PrintableLabReportBatchProps>(
  ({ patient, investigations, compact = false, reportId }, ref) => {
    const { user } = useAuthStore();
    if (!patient) return null;

    const groups = new Map<string, any[]>();
    for (const inv of investigations) {
      const key = inv.service?.labDiscipline || UNCLASSIFIED_LABEL;
      const label = LAB_DISCIPLINE_LABELS[key] || key;
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(inv);
    }
    // Stable, clinically conventional ordering, with Unclassified last.
    const labelOrder = ["Haematology", "Immunology", "Chemical Pathology", "Microbiology", "Histopathology", UNCLASSIFIED_LABEL];
    const sortedGroups = labelOrder
      .filter((label) => groups.has(label))
      .map((label) => [label, groups.get(label)!] as const);

    const latestResultedAt = investigations.reduce<string | null>((latest, inv) => {
      const d = inv.resultedAt || inv.createdAt;
      return !latest || new Date(d) > new Date(latest) ? d : latest;
    }, null);

    return (
      <div
        ref={ref}
        className={compact ? "lab-print-compact" : undefined}
        style={compact
          ? { padding: 0, fontFamily: "'Inter', sans-serif", color: "#000", background: "#fff" }
          : { padding: "40px 50px", fontFamily: "'Inter', sans-serif", color: "#000", background: "#fff", minHeight: "100vh" }}
      >
        <div className="print-block">
        <ReportHeader
          documentTitle="Lab Report"
          // One result: its own lab number. Several: the hospital number, with each
          // test's lab number printed beside its name below.
          referenceNo={investigations.length === 1 && investigations[0].labResultNo ? investigations[0].labResultNo : patient.hospitalNumber}
          reportDate={latestResultedAt ? new Date(latestResultedAt).toLocaleDateString() : new Date().toLocaleDateString()}
        />

        <div className="lab-print-patient" style={{ marginBottom: compact ? 10 : 30 }}>
          <PatientInfoPanel patient={patient} />
        </div>
        {investigations.some((inv) => inv.hasCriticalResult) && <CriticalBanner />}
        </div>

        {sortedGroups.map(([label, groupInvestigations], groupIndex) => (
          <div key={label} style={groupIndex > 0 && !compact ? { pageBreakBefore: "always" as const, paddingTop: 20 } : undefined}>
            <div className="lab-print-discipline print-block" data-keep-with-next="" style={{ marginBottom: 16, padding: "8px 12px", background: "#111", color: "#fff", fontSize: "1rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>
              {label}
            </div>
            {groupInvestigations.map((inv) => (
              <div key={inv.id} className="lab-print-test print-block" style={{ marginBottom: 24 }}>
                <LabResultTable labResult={inv} />
                <div className="lab-print-authorized" style={{ fontSize: "0.8rem", color: "#555", marginTop: -20, marginBottom: 20 }}>
                  Authorised by: {authorisedBy(inv)}
                </div>
              </div>
            ))}
          </div>
        ))}

        {/* Sized by layoutForPrint so the closing block below ends at the foot of the last page. */}
        <div className="print-spacer" aria-hidden />

        {/* Closing block, pinned to the bottom of the last page: signature, then the
            instructions as a small footnote. */}
        <div className="print-bottom">
          <div className="lab-print-signature" style={{ display: "flex", justifyContent: "flex-end", marginTop: compact ? 0 : 40 }}>
            <div style={{ textAlign: "center", width: "250px" }}>
              <div style={{ borderBottom: "1px solid #000", height: 40, marginBottom: 8 }}></div>
              <div style={{ fontSize: "0.8rem", color: "#555" }}>Pathologist / Lab Scientist</div>
            </div>
          </div>

          <div className="lab-print-footer" style={{ marginTop: compact ? 0 : 40, display: "flex", justifyContent: "center", alignItems: "center", gap: 12, borderTop: "1px solid #ccc", paddingTop: 8 }}>
            {reportId && (
              <div className="print-qr">
                <VerificationQR type="LAB_REPORT" id={reportId} />
              </div>
            )}
            <div style={{ fontSize: "0.75rem", color: "#555", textAlign: "center" }}>
              <p style={{ margin: 0 }}>Please consult your physician for interpretation of these results.</p>
              {reportId && <p style={{ margin: "2px 0 0" }}>Scan the QR code to verify this report is authentic.</p>}
              <p style={{ margin: "2px 0 0" }}>Generated by {user ? `${user.firstName} ${user.lastName}` : 'System'} on {new Date().toLocaleString()}</p>
            </div>
          </div>
        </div>
        <LetterheadFooter />
      </div>
    );
  }
);
PrintableLabReportBatch.displayName = 'PrintableLabReportBatch';
