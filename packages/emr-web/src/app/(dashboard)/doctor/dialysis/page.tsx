"use client";
import { TopBar } from "@/components/TopBar";
import { DialysisUnit } from "@/components/dialysis/DialysisUnit";

export default function DialysisPage() {
  return (
    <>
      <TopBar title="Dialysis Unit" subtitle="Today's sessions, the unit's patients and machines" />
      <div className="page-content"><DialysisUnit base="/doctor/dialysis" /></div>
    </>
  );
}
