"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { FertilityCycle } from "@/components/fertility/FertilityCycle";

export default function FertilityCyclePage() {
  const { cycleId } = useParams<{ cycleId: string }>();
  return (
    <>
      <TopBar title="Treatment cycle" subtitle="Follicle tracking, trigger, procedures and outcome" />
      <div className="page-content">
        <div style={{ marginBottom: 16 }}><Link className="btn btn-secondary btn-sm" href="/doctor/fertility">← Fertility clinic</Link></div>
        <FertilityCycle cycleId={cycleId} base="/doctor/fertility" canPrescribe={true} />
      </div>
    </>
  );
}
