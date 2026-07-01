import LabourRecordView from "@/components/labour/LabourRecordView";
import React from "react";

export default async function DoctorLabourRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LabourRecordView labourId={id} />;
}
