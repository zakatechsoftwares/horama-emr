"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { EntPatient } from "@/components/ent/EntPatient";

export default function EntPatientPage() {
  const { patientId } = useParams<{ patientId: string }>();
  return (
    <>
      <TopBar title="ENT record" subtitle="Examination, audiograms and procedures" />
      <div className="page-content">
        <div style={{ marginBottom: 16 }}><Link className="btn btn-secondary btn-sm" href="/doctor/ent">← ENT clinic</Link></div>
        <EntPatient patientId={patientId} canPrescribe={true} />
      </div>
    </>
  );
}
