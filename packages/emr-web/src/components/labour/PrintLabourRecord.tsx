import React, { forwardRef } from "react";
import LabourCareGuideChart from "./LabourCareGuideChart";

const PrintLabourRecord = forwardRef(({ record }: { record: any }, ref: any) => {
  if (!record) return null;

  return (
    <div ref={ref} className="p-8 bg-white print:p-0 print:m-0 w-[1000px] mx-auto text-sm">
      <div className="text-center mb-6">
        <h1 className="text-2xl font-bold uppercase border-b-2 border-black pb-2 mb-4">
          World Health Organization Labour Care Guide
        </h1>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6 border border-black p-4 text-xs font-semibold">
        <div>Name: {record.name}</div>
        <div>Parity: {record.parity}</div>
        <div>Hospital No: {record.patient?.hospitalNumber}</div>
        <div>Date of admission: {new Date(record.createdAt).toLocaleDateString()}</div>
        <div>Time of admission: {new Date(record.createdAt).toLocaleTimeString()}</div>
        <div>Active Labour Time: {new Date(record.activeLabourDiagnosisTime).toLocaleString()}</div>
        <div>Ruptured Membranes: {record.romType} {record.romDate ? new Date(record.romDate).toLocaleDateString() : ""}</div>
        <div>Risk Factors: {record.riskFactors || "None"}</div>
      </div>

      <div className="mb-6 border-2 border-black overflow-hidden scale-[0.9] origin-top-left w-[110%]">
        <LabourCareGuideChart observations={record.observations || []} activeTime={record.activeLabourDiagnosisTime} />
      </div>

      {record.deliveryOutcome && (
        <div className="border border-black p-4 text-xs">
          <h2 className="font-bold text-sm mb-2 border-b border-black pb-1">Delivery Outcome</h2>
          <div className="grid grid-cols-2 gap-x-8 gap-y-2">
            <div><strong>Time:</strong> {new Date(record.deliveryOutcome.deliveryDatetime).toLocaleString()}</div>
            <div><strong>Mode:</strong> {record.deliveryOutcome.modeOfDelivery}</div>
            <div><strong>Blood Loss:</strong> {record.deliveryOutcome.bloodLossMl ? `${record.deliveryOutcome.bloodLossMl} mL` : "-"}</div>
            <div><strong>Baby Sex:</strong> {record.deliveryOutcome.babySex}</div>
            <div><strong>Baby Weight:</strong> {record.deliveryOutcome.babyBirthWeightG} g</div>
            <div><strong>APGAR:</strong> {record.deliveryOutcome.babyApgar1Min} / {record.deliveryOutcome.babyApgar5Min} / {record.deliveryOutcome.babyApgar10Min}</div>
            <div><strong>Baby Outcome:</strong> {record.deliveryOutcome.babyOutcome}</div>
            <div><strong>Delivered By:</strong> {record.deliveryOutcome.deliveredBy?.firstName} {record.deliveryOutcome.deliveredBy?.lastName}</div>
          </div>
        </div>
      )}
    </div>
  );
});

PrintLabourRecord.displayName = "PrintLabourRecord";

export default PrintLabourRecord;
