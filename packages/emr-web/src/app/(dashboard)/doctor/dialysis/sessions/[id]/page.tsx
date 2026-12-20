"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { DialysisSession } from "@/components/dialysis/DialysisSession";

export default function DialysisSessionPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <TopBar title="Dialysis session" subtitle="Checks during dialysis and end-of-session adequacy" />
      <div className="page-content">
        <div style={{ marginBottom: 16 }}><Link className="btn btn-secondary btn-sm" href="/doctor/dialysis">← Dialysis unit</Link></div>
        <DialysisSession sessionId={id} base="/doctor/dialysis" />
      </div>
    </>
  );
}
