import LabourRecordView from "./LabourRecordView";
import React from "react";

export default async function LabourRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LabourRecordView labourId={id} />;
}
