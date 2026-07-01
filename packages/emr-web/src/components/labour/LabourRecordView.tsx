"use client";

import React from "react";

export interface LabourRecordViewProps {
  labourId: string;
}

export default function LabourRecordView({ labourId }: LabourRecordViewProps) {
  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">
          Labour Record
        </h1>
        <span className="text-sm text-gray-500">ID: {labourId}</span>
      </div>
      
      <div className="bg-white shadow rounded-lg p-6">
        <p className="text-gray-600">
          Detailed view for labour record <strong>{labourId}</strong> goes here.
        </p>
      </div>
    </div>
  );
}
