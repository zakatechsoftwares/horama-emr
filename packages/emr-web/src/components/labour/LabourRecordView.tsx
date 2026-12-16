"use client";

import { MotherActions } from "./PostnatalCare";
import React, { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { getLabourRecordById, startNewGuide } from "@/lib/api/labour";
import { getTheaterCases } from "@/lib/api/theater";
import { TheaterCaseModal } from "@/components/theater/TheaterCaseModal";
import { AlertCircle, Plus, Activity, Baby, Printer } from "lucide-react";
import { useReactToPrint } from "react-to-print";
import LabourObservationModal from "./LabourObservationModal";
import LabourDeliveryModal from "./LabourDeliveryModal";
import LabourAlertsPanel from "./LabourAlertsPanel";
import LabourCareGuideChart from "./LabourCareGuideChart";
import PrintLabourRecord from "./PrintLabourRecord";
import { useAuthStore } from "@/store/authStore";

export default function LabourRecordView({ labourId }: { labourId: string }) {
  const { user } = useAuthStore();
  const [record, setRecord] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isObsModalOpen, setIsObsModalOpen] = useState(false);
  const [isDeliveryModalOpen, setIsDeliveryModalOpen] = useState(false);
  const [isTheaterModalOpen, setIsTheaterModalOpen] = useState(false);
  const { data: theaterCases = [], refetch: refetchTheaterCases } = useQuery({
    queryKey: ["theater-cases-labour", labourId],
    queryFn: () => getTheaterCases({ labourRecordId: labourId }),
  });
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



  if (loading) return <div style={{ padding: "32px", animation: "pulse 2s infinite", color: "var(--text-muted)", textAlign: "center" }}>Loading record...</div>;
  if (!record) return <div style={{ padding: "32px", color: "var(--red-500)", textAlign: "center" }}>Record not found.</div>;

  const unacknowledgedAlerts = record.alertLogs?.filter((a: any) => !a.acknowledgedAt) || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "8px" }}>
        <button onClick={() => window.history.back()} className="btn btn-secondary" style={{ padding: "8px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
        </button>
      </div>

      {record.status==="DELIVERED" && <section className="glass" style={{padding:20}}>
        <h2 className="section-title">Postnatal care</h2>
        <p style={{marginBlock:10}}>Delivery recorded. Review the mother’s medicines and confirm her destination ward before discharge.</p>
        <MotherActions record={record}/>
      </section>}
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
            style={{ display: "flex", alignItems: "center", gap: "8px", opacity: record.status !== "ACTIVE" ? 0.5 : 1, cursor: record.status !== "ACTIVE" ? "not-allowed" : "pointer" }}
            disabled={record.status !== "ACTIVE"}
          >
            <Plus size={16} /> Add Observation
          </button>
          {(user?.role === "DOCTOR" || user?.role === "NURSE") && (
            <button
              onClick={() => setIsDeliveryModalOpen(true)}
              className="btn btn-success"
              style={{ display: "flex", alignItems: "center", gap: "8px", opacity: record.status !== "ACTIVE" ? 0.5 : 1, cursor: record.status !== "ACTIVE" ? "not-allowed" : "pointer" }}
              disabled={record.status !== "ACTIVE"}
            >
              <Baby size={16} /> Record Delivery
            </button>
          )}
          {user?.role === "DOCTOR" && (
            <button
              onClick={() => setIsTheaterModalOpen(true)}
              className="btn btn-secondary"
              style={{ display: "flex", alignItems: "center", gap: "8px", opacity: record.status === "TRANSFERRED" || record.status === "ABANDONED" ? 0.5 : 1 }}
              disabled={record.status === "TRANSFERRED" || record.status === "ABANDONED"}
            >
              🔪 Take to Theatre
            </button>
          )}
        </div>
      </div>

      {/* Alerts Panel */}
      {unacknowledgedAlerts.length > 0 && (
        <LabourAlertsPanel alerts={unacknowledgedAlerts} onActioned={fetchRecord} />
      )}

      {/* Delivery Outcome Section */}
      {record.deliveryOutcomes && record.deliveryOutcomes.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {record.deliveryOutcomes.map((outcome: any, index: number) => (
            <div key={outcome.id || index} className="glass" style={{ padding: "24px", borderLeft: "4px solid var(--green-500)" }}>
              <h2 className="section-title" style={{ marginBottom: "16px", display: "flex", alignItems: "center", gap: "8px" }}>
                <Baby size={20} color="var(--green-500)" /> Delivery Outcome {record.deliveryOutcomes.length > 1 ? `(Baby ${index + 1})` : ""}
              </h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "16px", fontSize: "0.875rem" }}>
                <div><strong style={{ color: "var(--text-muted)" }}>Time of Delivery:</strong><br />{new Date(outcome.deliveryDatetime).toLocaleString()}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>Mode:</strong><br />{outcome.modeOfDelivery}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>Blood Loss (ml):</strong><br />{outcome.bloodLossMl || "N/A"}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>Baby Sex:</strong><br />{outcome.babySex || "N/A"}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>Birth Weight (g):</strong><br />{outcome.babyBirthWeightG || "N/A"}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>APGAR (1/5/10 min):</strong><br />{outcome.babyApgar1Min || "-"}/{outcome.babyApgar5Min || "-"}/{outcome.babyApgar10Min || "-"}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>Baby Outcome:</strong><br />{outcome.babyOutcome}</div>
                <div><strong style={{ color: "var(--text-muted)" }}>Perineum:</strong><br />{outcome.perineum || "N/A"}</div>
              </div>
              {outcome.babyPatientId && (
                <div style={{ marginTop: "12px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: "0.8rem" }}>
                  {user?.role === "DOCTOR" && (
                    <a className="btn btn-secondary btn-sm" href={`/doctor/encounter/new?patientId=${outcome.babyPatientId}`}>
                      👶 Assess baby / admit to SCBU
                    </a>
                  )}
                  <span style={{ color: "var(--text-muted)" }}>The baby has their own record — a newborn consultation can admit them to the SCBU ward, where the newborn chart is kept.</span>
                </div>
              )}
              {(outcome.complications || outcome.notes) && (
                <div style={{ marginTop: "16px", paddingTop: "16px", borderTop: "1px solid var(--border-color)", fontSize: "0.875rem" }}>
                  {outcome.complications && <div style={{ marginBottom: "8px" }}><strong style={{ color: "var(--red-400)" }}>Complications:</strong> {outcome.complications}</div>}
                  {outcome.notes && <div><strong style={{ color: "var(--text-muted)" }}>Notes:</strong> {outcome.notes}</div>}
                </div>
              )}
            </div>
          ))}
        </div>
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
          firstObs={record.observations?.[0]}
          onClose={() => setIsObsModalOpen(false)} 
          onSuccess={() => {
            setIsObsModalOpen(false);
            fetchRecord();
          }} 
        />
      )}

      {theaterCases.length > 0 && (
        <div className="glass" style={{ padding: 16, marginBottom: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Theatre</div>
          {theaterCases.map((tc) => (
            <div key={tc.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: "0.85rem", padding: "6px 0", borderTop: "1px solid var(--border-color)" }}>
              <span>{tc.procedureName}</span>
              <span style={{ color: "var(--text-muted)" }}>
                {new Date(tc.scheduledStart).toLocaleString()} · {tc.status.replace(/_/g, " ")}
              </span>
            </div>
          ))}
        </div>
      )}

      {isTheaterModalOpen && record.patient && (
        <TheaterCaseModal
          labour={{
            patient: { id: record.patientId, firstName: record.patient.firstName, lastName: record.patient.lastName, hospitalNumber: record.patient.hospitalNumber },
            labourRecordId: labourId,
          }}
          onClose={() => setIsTheaterModalOpen(false)}
          onSuccess={() => refetchTheaterCases()}
        />
      )}

      {isDeliveryModalOpen && (
        <LabourDeliveryModal 
          labourId={labourId} 
          patientId={record.patientId}
          motherLastName={record.patient?.lastName}
          hasTheaterCase={theaterCases.some((tc) => tc.status !== "CANCELLED")}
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
