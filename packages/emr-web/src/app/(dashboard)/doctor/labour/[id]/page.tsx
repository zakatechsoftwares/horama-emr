import LabourRecordView from "@/components/labour/LabourRecordView";
import React from "react";

export default async function DoctorLabourRecordPage(props: any) {
  const params = await props.params;
  return <LabourRecordView labourId={params.id} />;
}
