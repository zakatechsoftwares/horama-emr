import LabourRecordView from "@/components/labour/LabourRecordView";
import { TopBar } from "@/components/TopBar";
import React from "react";

export default async function DoctorLabourRecordPage(props: any) {
  const params = await props.params;
  return (
    <>
      <TopBar title="Labour Record" subtitle={`ID: ${params.id}`} />
      <div className="page-content">
        <LabourRecordView labourId={params.id} />
      </div>
    </>
  );
}
