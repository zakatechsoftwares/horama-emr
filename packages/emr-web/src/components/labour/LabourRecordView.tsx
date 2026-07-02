"use client";

import React, { useEffect, useState, useRef } from "react";
import { getLabourRecordById, startNewGuide } from "@/lib/api/labour";
import { AlertCircle, Plus, Activity, Baby, Printer } from "lucide-react";
import { useReactToPrint } from "react-to-print";
import LabourObservationModal from "./LabourObservationModal";
import LabourDeliveryModal from "./LabourDeliveryModal";
import LabourAlertsPanel from "./LabourAlertsPanel";
import LabourCareGuideChart from "./LabourCareGuideChart";
import PrintLabourRecord from "./PrintLabourRecord";

export default function LabourRecordView({ labourId }: { labourId: string }) {
  const [record, setRecord] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isObsModalOpen, setIsObsModalOpen] = useState(false);
  const [isDeliveryModalOpen, setIsDeliveryModalOpen] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
  });

  const fetchRecord = async () => {
    try {
      const data = await getLabourRecordById(labourId);
      setRecord(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecord();
  }, [labourId]);

  const handleStartNewGuide = async () => {
    if (!confirm("Are you sure you want to start a new Labour Care Guide for this patient?")) return;
    try {
      await startNewGuide(labourId);
      // Ideally redirect to the new guide ID, but since it requires fetching, we'll just reload the page or alert
      alert("New guide started. Please return to dashboard to select it.");
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) return <div style={{ padding: "32px", animation: "pulse 2s infinite", color: "var(--text-muted)", textAlign: "center" }}>Loading record...</div>;
  if (!record) return <div style={{ padding: "32px", color: "var(--red-500)", textAlign: "center" }}>Record not found.</div>;

  const unacknowledgedAlerts = record.alertLogs?.filter((a: any) => !a.acknowledgedAt) || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "8px" }}>
        <button onClick={() => window.history.back()} className="btn btn-secondary" style={{ padding: "8px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
        </button>
        <h1 className="page-header" style={{ margin: 0 }}>Labour Record</h1>
      </div>

      {/* Header Summary */}
      <div className="glass" style={{ padding: "24px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-header" style={{ margin: 0, fontSize: "1.5rem" }}>{record.name}</h1>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", marginTop: "8px", fontSize: "0.875rem", color: "var(--text-muted)" }}>
            <span><strong style={{ color: "var(--text-color)" }}>Hospital No:</strong> {record.patient?.hospitalNumber}</span>
            <span><strong style={{ color: "var(--text-color)" }}>Parity:</strong> {record.parity}</span>
            <span><strong style={{ color: "var(--text-color)" }}>Status:</strong> {record.status}</span>
            <span><strong style={{ color: "var(--text-color)" }}>Guide #:</strong> {record.guideNumber}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", marginTop: "4px", fontSize: "0.875rem", color: "var(--text-muted)" }}>
            <span><strong style={{ color: "var(--text-color)" }}>Active Labour Diagnosis:</strong> {new Date(record.activeLabourDiagnosisTime).toLocaleString()}</span>
            <span><strong style={{ color: "var(--text-color)" }}>ROM:</strong> {record.romType} {record.romDate ? new Date(record.romDate).toLocaleDateString() : ""}</span>
          </div>
          {record.riskFactors && (
            <div style={{ marginTop: "8px", fontSize: "0.875rem", color: "var(--red-400)", fontWeight: 600, background: "rgba(255, 71, 87, 0.1)", padding: "4px 8px", borderRadius: "4px", width: "fit-content" }}>
              Risk Factors: {record.riskFactors}
            </div>
          )}
        </div>
        
        {record.status === "ACTIVE" && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              onClick={handlePrint}
              className="btn btn-secondary"
              style={{ display: "flex", alignItems: "center", gap: "8px" }}
            >
              <Printer size={16} /> Print
            </button>
            <button
              onClick={() => setIsObsModalOpen(true)}
              className="btn btn-primary"
              style={{ display: "flex", alignItems: "center", gap: "8px" }}
            >
              <Plus size={16} /> Add Observation
            </button>
            <button
              onClick={() => setIsDeliveryModalOpen(true)}
              className="btn btn-success"
              style={{ display: "flex", alignItems: "center", gap: "8px" }}
            >
              <Baby size={16} /> Record Delivery
            </button>
            <button
              onClick={handleStartNewGuide}
              className="btn btn-secondary"
              style={{ display: "flex", alignItems: "center", gap: "8px" }}
            >
              <Activity size={16} /> New Guide
            </button>
          </div>
        )}
      </div>

      {/* Alerts Panel */}
      {unacknowledgedAlerts.length > 0 && (
        <LabourAlertsPanel alerts={unacknowledgedAlerts} onActioned={fetchRecord} />
      )}

      {/* Chart Section */}
      <div className="glass" style={{ padding: "24px" }}>
        <h2 className="section-title" style={{ marginBottom: "16px" }}>Labour Care Guide Chart</h2>
        <LabourCareGuideChart observations={record.observations || []} activeTime={record.activeLabourDiagnosisTime} />
      </div>

      {/* Modals */}
      {isObsModalOpen && (
        <LabourObservationModal 
          labourId={labourId} 
          latestObs={record.observations?.[record.observations.length - 1]}
          onClose={() => setIsObsModalOpen(false)} 
          onSuccess={() => {
            setIsObsModalOpen(false);
            fetchRecord();
          }} 
        />
      )}

      {isDeliveryModalOpen && (
        <LabourDeliveryModal 
          labourId={labourId} 
          patientId={record.patientId}
          motherLastName={record.patient?.lastName}
          onClose={() => setIsDeliveryModalOpen(false)} 
          onSuccess={() => {
            setIsDeliveryModalOpen(false);
            fetchRecord();
          }} 
        />
      )}

      {/* Hidden Print Content */}
      <div style={{ display: "none" }}>
        <PrintLabourRecord ref={printRef} record={record} />
      </div>
    </div>
  );
}
