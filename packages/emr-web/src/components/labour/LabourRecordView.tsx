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

  if (loading) return <div className="p-8 animate-pulse text-gray-500">Loading record...</div>;
  if (!record) return <div className="p-8 text-red-500">Record not found.</div>;

  const unacknowledgedAlerts = record.alertLogs?.filter((a: any) => !a.acknowledgedAt) || [];

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100 flex justify-between items-start">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">{record.name}</h1>
          <div className="flex gap-4 mt-2 text-sm text-gray-600">
            <span><strong>Hospital No:</strong> {record.patient?.hospitalNumber}</span>
            <span><strong>Parity:</strong> {record.parity}</span>
            <span><strong>Status:</strong> {record.status}</span>
            <span><strong>Guide #:</strong> {record.guideNumber}</span>
          </div>
          <div className="flex gap-4 mt-1 text-sm text-gray-600">
            <span><strong>Active Labour Diagnosis:</strong> {new Date(record.activeLabourDiagnosisTime).toLocaleString()}</span>
            <span><strong>ROM:</strong> {record.romType} {record.romDate ? new Date(record.romDate).toLocaleDateString() : ""}</span>
          </div>
          {record.riskFactors && (
            <div className="mt-2 text-sm text-red-600 font-medium">
              Risk Factors: {record.riskFactors}
            </div>
          )}
        </div>
        
        {record.status === "ACTIVE" && (
          <div className="flex gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 bg-gray-600 text-white px-4 py-2 rounded-md hover:bg-gray-700 transition"
            >
              <Printer size={16} /> Print
            </button>
            <button
              onClick={() => setIsObsModalOpen(true)}
              className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"
            >
              <Plus size={16} /> Add Observation
            </button>
            <button
              onClick={() => setIsDeliveryModalOpen(true)}
              className="flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 transition"
            >
              <Baby size={16} /> Record Delivery
            </button>
            <button
              onClick={handleStartNewGuide}
              className="flex items-center gap-2 border border-gray-300 text-gray-700 px-4 py-2 rounded-md hover:bg-gray-50 transition"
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
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100">
        <h2 className="text-xl font-bold text-gray-800 mb-4">Labour Care Guide Chart</h2>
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
      <div className="hidden">
        <PrintLabourRecord ref={printRef} record={record} />
      </div>
    </div>
  );
}
