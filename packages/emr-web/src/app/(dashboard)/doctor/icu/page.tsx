"use client";
import { TopBar } from "@/components/TopBar";
import { IcuBoard } from "@/components/IcuBoard";

export default function IcuBoardPage() {
  return (
    <>
      <TopBar title="ICU / HDU" subtitle="Patients in critical care: latest vitals, support, fluid balance, SOFA and alerts" />
      <div className="page-content">
        <IcuBoard chartBase="/doctor/icu" />
      </div>
    </>
  );
}
