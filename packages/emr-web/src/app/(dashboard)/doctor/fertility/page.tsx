"use client";
import { TopBar } from "@/components/TopBar";
import { FertilityList } from "@/components/fertility/FertilityList";

export default function FertilityPage() {
  return (
    <>
      <TopBar title="Fertility Clinic" subtitle="Couples, work-up, semen analysis and treatment cycles" />
      <div className="page-content"><FertilityList base="/doctor/fertility" canPrescribe={true} /></div>
    </>
  );
}
