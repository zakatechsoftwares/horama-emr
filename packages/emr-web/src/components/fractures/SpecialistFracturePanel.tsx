"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPatientFractures } from "@/lib/api/fractures";
import { FractureChartForm } from "./FractureChartForm";
import { FractureFollowUp } from "./FractureFollowUp";

export function SpecialistFracturePanel({ patientId, encounterId, admissionId, canChart = false, showPrior = true }: {
  patientId: string; encounterId?: string; admissionId?: string; canChart?: boolean; showPrior?: boolean;
}) {
  const [showForm, setShowForm] = useState(false);
  const { data: records = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["patient-fractures", patientId],
    queryFn: () => getPatientFractures(patientId),
    enabled: !!patientId,
  });
  const current = records.filter(r => encounterId ? r.encounterId === encounterId : admissionId ? r.admissionId === admissionId : true);
  const prior = records.filter(r => !current.some(c => c.id === r.id));
  const editable = canChart && !!(encounterId || admissionId);
  if (isLoading) return <p>Loading fracture history…</p>;
  if (isError) return <p role="alert">Unable to load fracture records. <button type="button" onClick={() => void refetch()}>Retry</button></p>;
  return <div>
    {current.length === 0 && <p>No fracture records in this context.</p>}
    {current.map(record => <FractureFollowUp key={record.id} record={record} canEdit={editable} onUpdated={() => void refetch()} />)}
    {editable && !showForm && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowForm(true)}>+ Chart fracture</button>}
    {editable && showForm && <FractureChartForm patientId={patientId} encounterId={encounterId} admissionId={admissionId}
      onSaved={() => { setShowForm(false); void refetch(); }} onCancel={() => setShowForm(false)} />}
    {showPrior && prior.length > 0 && <div style={{ marginTop: 16 }}><strong>Prior fractures</strong>
      {prior.map(record => <FractureFollowUp key={record.id} record={record} canEdit={false} onUpdated={() => void refetch()} />)}
    </div>}
  </div>;
}
