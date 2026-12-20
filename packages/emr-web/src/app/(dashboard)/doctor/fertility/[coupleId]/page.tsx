"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { FertilityCouple } from "@/components/fertility/FertilityCouple";

export default function FertilityCouplePage() {
  const { coupleId } = useParams<{ coupleId: string }>();
  return (
    <>
      <TopBar title="Fertility record" subtitle="History, work-up, semen analysis and cycles" />
      <div className="page-content">
        <div style={{ marginBottom: 16 }}><Link className="btn btn-secondary btn-sm" href="/doctor/fertility">← Fertility clinic</Link></div>
        <FertilityCouple coupleId={coupleId} base="/doctor/fertility" canPrescribe={true} />
      </div>
    </>
  );
}
