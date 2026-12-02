"use client";
import { TopBar } from "@/components/TopBar";
import { NewbornBoard } from "@/components/NewbornBoard";

export default function ScbuBoardPage() {
  return (
    <>
      <TopBar title="SCBU — Newborns" subtitle="Admitted babies under 3 months: alerts, feeds, weight and jaundice" />
      <div className="page-content">
        <NewbornBoard chartBase="/doctor/scbu" />
      </div>
    </>
  );
}
