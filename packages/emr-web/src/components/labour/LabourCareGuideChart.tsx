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

  const renderRow = (label: string, field: keyof LabourObservationDto | ((obs: LabourObservationDto) => React.ReactNode), className = "") => (
    <tr className={`border-b border-gray-200 hover:bg-gray-50 ${className}`}>
      <td className="p-2 text-xs font-semibold text-gray-700 bg-gray-100 border-r border-gray-200 sticky left-0 z-10 w-48 shadow-[1px_0_0_0_#e5e7eb]">
        {label}
      </td>
      {columns.map((obs, idx) => (
        <td key={idx} className="p-2 text-center text-sm border-r border-gray-100 min-w-[80px]">
          {obs ? (typeof field === 'function' ? field(obs) : (obs[field as keyof LabourObservationDto] ?? "-")) : "-"}
        </td>
      ))}
    </tr>
  );

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 shadow-sm relative">
      <table className="w-full text-left border-collapse">
        <thead className="bg-gray-100 sticky top-0 z-20 shadow-sm">
          <tr>
            <th className="p-2 text-xs font-semibold text-gray-700 border-r border-gray-200 sticky left-0 bg-gray-100 shadow-[1px_0_0_0_#e5e7eb] z-30">
              Observation
            </th>
            {columns.map((obs, idx) => (
              <th key={idx} className="p-2 text-center text-xs font-medium text-gray-600 border-r border-gray-200 min-w-[80px]">
                {obs ? `Hour ${obs.hourNumber}` : `Hour ${idx + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="bg-white">
          {renderRow("Time", (obs) => new Date(obs.observationTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}), "bg-gray-50")}
          
          {/* Labour Progress */}
          <tr><td colSpan={columns.length + 1} className="bg-blue-50/50 p-1 text-xs font-bold text-blue-800 uppercase tracking-wider text-center border-b">Labour Progress</td></tr>
          {renderRow("Cervical Dilatation (cm)", "cervicalDilatationCm")}
          {renderRow("Fetal Descent (5ths)", "fetalDescent")}
          {renderRow("Pushing Begun", (obs) => obs.pushingBegun ? "✔" : "")}

          {/* Fetal Wellbeing */}
          <tr><td colSpan={columns.length + 1} className="bg-green-50/50 p-1 text-xs font-bold text-green-800 uppercase tracking-wider text-center border-b">Fetal Wellbeing</td></tr>
          {renderRow("FHR Baseline", "fhrBaseline")}
          {renderRow("FHR Deceleration", "fhrDeceleration")}
          {renderRow("Amniotic Fluid", "amnioticFluid")}
          {renderRow("Fetal Position", "fetalPosition")}
          {renderRow("Caput", "caput")}
          {renderRow("Moulding", "moulding")}

          {/* Contractions */}
          <tr><td colSpan={columns.length + 1} className="bg-purple-50/50 p-1 text-xs font-bold text-purple-800 uppercase tracking-wider text-center border-b">Contractions</td></tr>
          {renderRow("Freq / 10 mins", "contractionsPer10Min")}
          {renderRow("Duration (secs)", "contractionDurationSec")}

          {/* Maternal Vitals */}
          <tr><td colSpan={columns.length + 1} className="bg-orange-50/50 p-1 text-xs font-bold text-orange-800 uppercase tracking-wider text-center border-b">Maternal Vitals</td></tr>
          {renderRow("Pulse (bpm)", "pulseBpm")}
          {renderRow("BP (mmHg)", (obs) => obs.systolicBp && obs.diastolicBp ? `${obs.systolicBp}/${obs.diastolicBp}` : "-")}
          {renderRow("Temperature (°C)", "temperatureC")}
          {renderRow("Urine Protein", "urineProtein")}
          {renderRow("Urine Acetone", "urineAcetone")}

          {/* SDM & Meds */}
          <tr><td colSpan={columns.length + 1} className="bg-gray-100 p-1 text-xs font-bold text-gray-800 uppercase tracking-wider text-center border-b">Care & Meds</td></tr>
          {renderRow("Birth Companion", "birthCompanion")}
          {renderRow("Pain Relief", "painRelief")}
          {renderRow("Oral Fluids", "oralFluids")}
          {renderRow("Posture", "posture")}
          {renderRow("Oxytocin (U/L)", "oxytocinUnitsPerLitre")}
          {renderRow("Oxytocin (drops/min)", "oxytocinDropsPerMin")}
          {renderRow("Medicine", "medicine")}
          {renderRow("IV Fluids", "ivFluids")}
          
          {/* Signatures */}
          {renderRow("Initials", "initials", "bg-gray-50")}
        </tbody>
      </table>
    </div>
  );
}
