"use client";

import React from "react";
import { LabourObservationDto } from "@emr/shared";

interface Props {
  observations: LabourObservationDto[];
  activeTime: string;
}

export default function LabourCareGuideChart({ observations, activeTime }: Props) {
  // Sort observations by time just in case
  const sortedObs = [...observations].sort((a, b) => new Date(a.observationTime).getTime() - new Date(b.observationTime).getTime());

  // Fill up to 12 columns for the WHO guide standard view
  const columns = Array.from({ length: Math.max(12, sortedObs.length) }, (_, i) => {
    return sortedObs[i] || null;
  });

  const renderRow = (label: string, field: keyof LabourObservationDto | ((obs: LabourObservationDto) => React.ReactNode), bgColor?: string) => (
    <tr style={{ borderBottom: "1px solid var(--border-color)", background: bgColor || "transparent", transition: "background-color 0.2s ease" }} onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(0,0,0,0.02)")} onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = bgColor || "transparent")}>
      <td style={{ padding: "8px 12px", fontSize: "0.75rem", fontWeight: 600, color: "var(--text-color)", background: "rgba(0,0,0,0.05)", borderRight: "1px solid var(--border-color)", position: "sticky", left: 0, zIndex: 10, width: "192px", boxShadow: "1px 0 0 0 var(--border-color)" }}>
        {label}
      </td>
      {columns.map((obs, idx) => (
        <td key={idx} style={{ padding: "8px", textAlign: "center", fontSize: "0.875rem", borderRight: "1px solid rgba(0,0,0,0.05)", minWidth: "80px", color: "var(--text-color)" }}>
          {obs ? (typeof field === 'function' ? field(obs) : (obs[field as keyof LabourObservationDto] ?? "-")) : "-"}
        </td>
      ))}
    </tr>
  );

  return (
    <div style={{ overflowX: "auto", borderRadius: "12px", border: "1px solid var(--border-color)", boxShadow: "var(--shadow-sm)", position: "relative", background: "var(--bg-card)" }}>
      <div className="overflow-x-auto"><table style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
        <thead style={{ background: "rgba(0,0,0,0.05)", position: "sticky", top: 0, zIndex: 20, boxShadow: "var(--shadow-sm)" }}>
          <tr>
            <th style={{ padding: "8px 12px", fontSize: "0.75rem", fontWeight: 600, color: "var(--text-color)", borderRight: "1px solid var(--border-color)", position: "sticky", left: 0, background: "var(--bg-card)", boxShadow: "1px 0 0 0 var(--border-color)", zIndex: 30 }}>
              Observation
            </th>
            {columns.map((obs, idx) => (
              <th key={idx} style={{ padding: "8px", textAlign: "center", fontSize: "0.75rem", fontWeight: 500, color: "var(--text-muted)", borderRight: "1px solid var(--border-color)", minWidth: "80px" }}>
                {obs ? `Hour ${obs.hourNumber}` : `Hour ${idx + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody style={{ background: "var(--bg-card)" }}>
          {renderRow("Time", (obs) => new Date(obs.observationTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}), "rgba(0,0,0,0.02)")}
          
          {/* Labour Progress */}
          <tr><td colSpan={columns.length + 1} style={{ background: "rgba(59, 130, 246, 0.05)", padding: "4px", fontSize: "0.75rem", fontWeight: 700, color: "var(--primary-color)", textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "center", borderBottom: "1px solid var(--border-color)" }}>Labour Progress</td></tr>
          {renderRow("Cervical Dilatation (cm)", "cervicalDilatationCm")}
          {renderRow("Fetal Descent (5ths)", "fetalDescent")}
          {renderRow("Pushing Begun", (obs) => obs.pushingBegun ? "✔" : "")}

          {/* Fetal Wellbeing */}
          <tr><td colSpan={columns.length + 1} style={{ background: "rgba(16, 185, 129, 0.05)", padding: "4px", fontSize: "0.75rem", fontWeight: 700, color: "var(--green-500)", textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "center", borderBottom: "1px solid var(--border-color)" }}>Fetal Wellbeing</td></tr>
          {renderRow("FHR Baseline", "fhrBaseline")}
          {renderRow("FHR Deceleration", "fhrDeceleration")}
          {renderRow("Amniotic Fluid", "amnioticFluid")}
          {renderRow("Fetal Position", "fetalPosition")}
          {renderRow("Caput", "caput")}
          {renderRow("Moulding", "moulding")}

          {/* Contractions */}
          <tr><td colSpan={columns.length + 1} style={{ background: "rgba(139, 92, 246, 0.05)", padding: "4px", fontSize: "0.75rem", fontWeight: 700, color: "var(--primary-color)", textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "center", borderBottom: "1px solid var(--border-color)" }}>Contractions</td></tr>
          {renderRow("Freq / 10 mins", "contractionsPer10Min")}
          {renderRow("Duration (secs)", "contractionDurationSec")}

          {/* Maternal Vitals */}
          <tr><td colSpan={columns.length + 1} style={{ background: "rgba(249, 115, 22, 0.05)", padding: "4px", fontSize: "0.75rem", fontWeight: 700, color: "var(--red-400)", textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "center", borderBottom: "1px solid var(--border-color)" }}>Maternal Vitals</td></tr>
          {renderRow("Pulse (bpm)", "pulseBpm")}
          {renderRow("BP (mmHg)", (obs) => obs.systolicBp && obs.diastolicBp ? `${obs.systolicBp}/${obs.diastolicBp}` : "-")}
          {renderRow("Temperature (°C)", "temperatureC")}
          {renderRow("Urine Protein", "urineProtein")}
          {renderRow("Urine Acetone", "urineAcetone")}

          {/* SDM & Meds */}
          <tr><td colSpan={columns.length + 1} style={{ background: "rgba(0,0,0,0.05)", padding: "4px", fontSize: "0.75rem", fontWeight: 700, color: "var(--text-color)", textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "center", borderBottom: "1px solid var(--border-color)" }}>Care & Meds</td></tr>
          {renderRow("Birth Companion", "birthCompanion")}
          {renderRow("Pain Relief", "painRelief")}
          {renderRow("Oral Fluids", "oralFluids")}
          {renderRow("Posture", "posture")}
          {renderRow("Oxytocin (U/L)", "oxytocinUnitsPerLitre")}
          {renderRow("Oxytocin (drops/min)", "oxytocinDropsPerMin")}
          {renderRow("Medicine", "medicine")}
          {renderRow("IV Fluids", "ivFluids")}
          
          {/* Signatures */}
          {renderRow("Initials", "initials", "rgba(0,0,0,0.02)")}
        </tbody>
      </table></div>
    </div>
  );
}
