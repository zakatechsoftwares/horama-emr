"use client";
import { TopBar } from "@/components/TopBar";
import { EntClinic } from "@/components/ent/EntClinic";

export default function EntPage() {
  return (
    <>
      <TopBar title="ENT Clinic" subtitle="Examinations, audiograms and procedures" />
      <div className="page-content"><EntClinic base="/doctor/ent" /></div>
    </>
  );
}
