import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatExponents } from '@/lib/labFormat';
import { bloodGroupLabel } from '@/lib/bloodLabels';

// Hospital masthead + document title block, shared between the single-result print
// (PrintableLabReport) and the per-patient category-grouped batch print
// (PrintableLabReportBatch) — this top section is identical either way; each consumer
// still renders its own Patient/Clinical Information panel underneath, since the batch
// view has no single "Clinical Information" (status/performer) the way one result does.
export function ReportHeader({
  documentTitle,
  referenceNo,
  reportDate,
}: {
  documentTitle: string;
  referenceNo: string;
  reportDate: string;
}) {
  const { data: settings } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((res) => res.data),
  });

  const hospitalName = settings?.HOSPITAL_NAME || "Sample Specialist Hospital";
  const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
  const hospitalPhone = settings?.HOSPITAL_PHONE || "+234 800 000 0000";
  const hospitalEmail = settings?.HOSPITAL_EMAIL || "contact@samplespecialisthospital.com";

  return (
    <div className="lab-print-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 30 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <img src="/logo.jpg" alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8 }} />
        <div>
          <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800, color: "#111" }}>{hospitalName}</h1>
          <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "#555" }}>{hospitalTagline}</p>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#555" }}>Email: {hospitalEmail} | Tel: {hospitalPhone}</p>
        </div>
      </div>
      <div style={{ textAlign: "right" }}>
        <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>{documentTitle}</h2>
        <div style={{ fontSize: "1rem", fontWeight: 600, marginTop: 8 }}>#{referenceNo}</div>
        <div style={{ fontSize: "0.85rem", color: "#555", marginTop: 4 }}>Report Date: {reportDate}</div>
      </div>
    </div>
  );
}

// Just the "Patient Information" panel (name/hospital no/gender/DOB), reused inside
// each consumer's own patient-info grid layout.
export function PatientInfoPanel({ patient }: { patient: any }) {
  return (
    <div>
      <h3 style={{ margin: "0 0 8px", fontSize: "1rem", fontWeight: 700, borderBottom: "1px solid #ccc", paddingBottom: 4 }}>Patient Information</h3>
      <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>{patient.firstName} {patient.lastName}</div>
      <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Hospital No: {patient.hospitalNumber}</div>
      <div style={{ fontSize: "0.85rem", marginTop: 4 }}>Gender: {patient.gender || 'N/A'} | DOB: {patient.dob ? new Date(patient.dob).toLocaleDateString() : 'N/A'}</div>
    </div>
  );
}

// Renders one investigation's result — test-name heading + results table (structured
// parameters, MCS, or flat/free-text fallback). Extracted from PrintableLabReport so the
// single-result print flow and the per-patient category-grouped batch print flow render
// results identically with no duplicated logic.
export function LabResultTable({ labResult }: { labResult: any }) {
  return (
    <>
      {/* Test Name */}
      <div className="lab-print-test-title" style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#111", borderBottom: "2px solid #000", paddingBottom: 8, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
          <span>{labResult.service?.name || "Lab Result"}</span>
          {/* Every lab result carries its lab result number on the printout. */}
          {labResult.labResultNo && (
            <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#333", whiteSpace: "nowrap" }}>Lab No: {labResult.labResultNo}</span>
          )}
        </h2>
      </div>

      {/* Test Parameters */}
      {(labResult.resultData || labResult.results) && typeof (labResult.resultData || labResult.results) === "object" ? (
        <table className="lab-print-table" style={{ width: "100%", borderCollapse: "collapse", marginBottom: 40 }}>
          <thead>
            <tr style={{ background: "#f9fafb" }}>
              <th style={{ padding: "10px 12px", textAlign: "left", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 700 }}>Parameter</th>
              <th style={{ padding: "10px 12px", textAlign: "left", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 700 }}>Result</th>
              <th style={{ padding: "10px 12px", textAlign: "left", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 700 }}>Reference Range</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const data = labResult.resultData || labResult.results;

              // If it's the new structured format with a parameters array
              if (data.parameters && Array.isArray(data.parameters)) {
                return data.parameters.map((p: any, i: number) => (
                  <tr key={i}>
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 500 }}>{p.name}</td>
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{formatExponents(p.value)} {p.unit}</td>
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.85rem", color: "#555" }}>
                      {p.referenceRanges && p.referenceRanges.length > 0
                        ? p.referenceRanges.map((r: any, ri: number) => (
                            <div key={ri}><strong>{r.label}:</strong> {formatExponents(r.rangeText)}</div>
                          ))
                        : (p.refRange ? formatExponents(p.refRange) : '--')}
                    </td>
                  </tr>
                ));
              }

              // MCS (Microscopy, Culture & Sensitivity) — handled explicitly since the
              // generic fallback below skips arrays and would silently drop the
              // sensitivity table.
              if (data.mcs) {
                const { specimenType, microscopy, culture, sensitivity } = data.mcs;
                const rows: React.ReactNode[] = [];
                rows.push(
                  <tr key="specimen">
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 500 }}>Specimen Type</td>
                    <td colSpan={2} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{specimenType || "--"}</td>
                  </tr>
                );
                const microscopyEntries = Object.entries(microscopy || {}).filter(([, v]) => v);
                if (microscopyEntries.length > 0) {
                  rows.push(
                    <tr key="microscopy-header">
                      <td colSpan={3} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.95rem", fontWeight: 700, background: "#f3f4f6" }}>Microscopy</td>
                    </tr>
                  );
                  microscopyEntries.forEach(([k, v]) => rows.push(
                    <tr key={`microscopy-${k}`}>
                      <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}</td>
                      <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{String(v)}</td>
                    </tr>
                  ));
                }
                rows.push(
                  <tr key="culture-header">
                    <td colSpan={3} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.95rem", fontWeight: 700, background: "#f3f4f6" }}>Culture</td>
                  </tr>
                );
                if (culture?.organisms && culture.organisms.length > 0) {
                  culture.organisms.forEach((org: any, i: number) => rows.push(
                    <tr key={`culture-organism-${i}`}>
                      <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{i === 0 ? "Organism Isolated" : ""}</td>
                      <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>
                        {org.organism}{org.colonyCount ? ` (${org.colonyCount})` : ""}
                      </td>
                    </tr>
                  ));
                } else {
                  rows.push(
                    <tr key="culture-result">
                      <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>Result</td>
                      <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>
                        {culture?.growth === "No" ? "No growth" : "--"}
                      </td>
                    </tr>
                  );
                }
                if (culture?.cultureNotes) {
                  rows.push(
                    <tr key="culture-notes">
                      <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>Notes</td>
                      <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{culture.cultureNotes}</td>
                    </tr>
                  );
                }
                if (Array.isArray(sensitivity) && sensitivity.length > 0) {
                  rows.push(
                    <tr key="sensitivity-header">
                      <td colSpan={3} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.95rem", fontWeight: 700, background: "#f3f4f6" }}>Antibiotic Sensitivity</td>
                    </tr>
                  );
                  sensitivity.forEach((row: any, i: number) => rows.push(
                    <tr key={`sensitivity-${i}`}>
                      <td colSpan={2} style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{row.antibioticName}</td>
                      <td style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 700 }}>{row.result}</td>
                    </tr>
                  ));
                }
                return rows;
              }

              // Blood Grouping — handled explicitly for the same reason MCS is: the
              // generic fallback below doesn't understand its nested shape.
              if (data.bloodGrouping) {
                const { forwardGrouping, reverseGrouping, interpretedGroup, method, remarks } = data.bloodGrouping;
                const rows: React.ReactNode[] = [];
                rows.push(
                  <tr key="fg-header">
                    <td colSpan={3} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.95rem", fontWeight: 700, background: "#f3f4f6" }}>Forward (Cell) Grouping</td>
                  </tr>
                );
                ([["antiA", "Anti-A"], ["antiB", "Anti-B"], ["antiD", "Anti-D (Rh)"]] as const).forEach(([k, label]) => rows.push(
                  <tr key={`fg-${k}`}>
                    <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{label}</td>
                    <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{forwardGrouping?.[k] || "--"}</td>
                  </tr>
                ));
                rows.push(
                  <tr key="rg-header">
                    <td colSpan={3} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.95rem", fontWeight: 700, background: "#f3f4f6" }}>Reverse (Serum) Grouping</td>
                  </tr>
                );
                ([["aCells", "A-Cells"], ["bCells", "B-Cells"]] as const).forEach(([k, label]) => rows.push(
                  <tr key={`rg-${k}`}>
                    <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{label}</td>
                    <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{reverseGrouping?.[k] || "--"}</td>
                  </tr>
                ));
                rows.push(
                  <tr key="bg-interpretation">
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 500 }}>Interpreted Blood Group</td>
                    <td colSpan={2} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "1rem", fontWeight: 800 }}>{bloodGroupLabel(interpretedGroup)}</td>
                  </tr>
                );
                if (method) {
                  rows.push(
                    <tr key="bg-method">
                      <td style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem" }}>Method</td>
                      <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{method}</td>
                    </tr>
                  );
                }
                if (remarks) {
                  rows.push(
                    <tr key="bg-remarks">
                      <td style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem" }}>Remarks</td>
                      <td colSpan={2} style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{remarks}</td>
                    </tr>
                  );
                }
                return rows;
              }

              // Fallback for flat/old JSON results
              return Object.entries(data).map(([key, value]) => {
                // Ignore internal metadata fields
                if (key.startsWith("_") || key === "schemaVersion" || key === "template" || key === "data") return null;

                // Handle nested complex results (like hematology panels)
                if (typeof value === "object" && value !== null && !Array.isArray(value)) {
                  return (
                    <React.Fragment key={key}>
                      <tr>
                        <td colSpan={3} style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.95rem", fontWeight: 700, background: "#f3f4f6" }}>
                          {key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase())}
                        </td>
                      </tr>
                      {Object.entries(value).map(([subKey, subVal]) => (
                        <tr key={`${key}-${subKey}`}>
                          <td style={{ padding: "8px 12px 8px 24px", border: "1px solid #ddd", fontSize: "0.9rem" }}>{subKey}</td>
                          <td style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{String(subVal)}</td>
                          <td style={{ padding: "8px 12px", border: "1px solid #ddd", fontSize: "0.85rem", color: "#555" }}>--</td>
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                }

                // Ignore arrays that might have slipped through
                if (Array.isArray(value)) return null;

                return (
                  <tr key={key}>
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 500 }}>
                      {key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase())}
                    </td>
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.9rem", fontWeight: 600 }}>{String(value)}</td>
                    <td style={{ padding: "10px 12px", border: "1px solid #ddd", fontSize: "0.85rem", color: "#555" }}>--</td>
                  </tr>
                );
              });
            })()}
          </tbody>
        </table>
      ) : labResult.result || (typeof (labResult.resultData || labResult.results) === "string") ? (
        <div style={{ padding: 20, border: "1px solid #ddd", marginBottom: 40, whiteSpace: "pre-wrap", fontSize: "0.95rem", lineHeight: 1.5 }}>
          {labResult.result || (labResult.resultData || labResult.results)}
        </div>
      ) : (
        <div style={{ padding: 20, border: "1px solid #ddd", marginBottom: 40 }}>
          <p style={{ margin: 0, fontSize: "0.9rem" }}>Results not available.</p>
        </div>
      )}
    </>
  );
}
