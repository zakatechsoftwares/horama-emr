"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { DialysisPatient } from "@/components/dialysis/DialysisPatient";

export default function DialysisPatientPage() {
  const { patientId } = useParams<{ patientId: string }>();
  return (
    <>
      <TopBar title="Dialysis — patient" subtitle="Profile, start a session, and session history" />
      <div className="page-content">
        <div style={{ marginBottom: 16 }}><Link className="btn btn-secondary btn-sm" href="/doctor/dialysis">← Dialysis unit</Link></div>
        <DialysisPatient patientId={patientId} base="/doctor/dialysis" canPrescribe={true} />
      </div>
    </>
  );
}
