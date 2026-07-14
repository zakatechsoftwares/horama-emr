import React, { forwardRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import LabourCareGuideChart from "./LabourCareGuideChart";

const PrintLabourRecord = forwardRef(({ record }: { record: any }, ref: any) => {
  const { data: settings } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((res) => res.data),
  });

  if (!record) return null;

  const hospitalName = settings?.HOSPITAL_NAME || "Horama Specialist Hospital";
  const hospitalTagline = settings?.HOSPITAL_TAGLINE || "Excellence in Healthcare";
  const hospitalPhone = settings?.HOSPITAL_PHONE || "+234 800 000 0000";
  const hospitalEmail = settings?.HOSPITAL_EMAIL || "contact@horamahospital.com";

  return (
    <div ref={ref} className="p-8 bg-white print:p-0 print:m-0 w-[1000px] mx-auto text-sm">
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #000", paddingBottom: 20, marginBottom: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img src="/logo.jpg" alt="Logo" width={80} height={80} style={{ objectFit: "contain", borderRadius: 8 }} />
          <div>
            <h1 style={{ margin: 0, fontSize: "1.8rem", fontWeight: 800, color: "#111" }}>{hospitalName}</h1>
            <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "#555" }}>{hospitalTagline}</p>
            <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#555" }}>Email: {hospitalEmail} | Tel: {hospitalPhone}</p>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "#333", textTransform: "uppercase", letterSpacing: 1 }}>Labour Record</h2>
        </div>
      </div>

      <div className="text-center mb-6">
        <h2 className="text-xl font-bold uppercase border-b-2 border-black pb-2 mb-4">
          World Health Organization Labour Care Guide
        </h2>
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
