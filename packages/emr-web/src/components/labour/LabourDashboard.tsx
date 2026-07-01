"use client";

import React, { useEffect, useState } from "react";
import { getActiveLabourRecords } from "@/lib/api/labour";
import { Plus, ArrowRight, AlertCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AdmitLabourPatientModal from "./AdmitLabourPatientModal";

export default function LabourDashboard() {
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmitModalOpen, setIsAdmitModalOpen] = useState(false);
  const pathname = usePathname();

  const fetchRecords = async () => {
    try {
      const data = await getActiveLabourRecords();
      setRecords(data);
    } catch (err) {
      console.error("Failed to fetch labour records:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecords();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-800">Labour Ward Dashboard</h1>
        <button
          onClick={() => setIsAdmitModalOpen(true)}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition shadow-sm"
        >
          <Plus size={20} />
          Admit Patient
        </button>
      </div>

      {loading ? (
        <div className="animate-pulse space-y-4">
          <div className="h-12 bg-gray-200 rounded"></div>
          <div className="h-12 bg-gray-200 rounded"></div>
          <div className="h-12 bg-gray-200 rounded"></div>
        </div>
      ) : records.length === 0 ? (
        <div className="bg-white p-12 rounded-lg shadow-sm border border-gray-100 text-center">
          <p className="text-gray-500 text-lg">No active patients in the Labour Ward.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden">
          <table className="w-full text-left">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="p-4 font-medium text-gray-600">Patient</th>
                <th className="p-4 font-medium text-gray-600">Parity</th>
                <th className="p-4 font-medium text-gray-600">Active Labour Time</th>
                <th className="p-4 font-medium text-gray-600">Latest Dilatation</th>
                <th className="p-4 font-medium text-gray-600">Alerts</th>
                <th className="p-4 font-medium text-gray-600">Action</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => {
                const activeAlerts = r.alertLogs?.filter((a: any) => !a.acknowledgedAt) || [];
                const latestObs = r.observations?.[0];
                return (
                  <tr key={r.id} className="border-b hover:bg-gray-50 transition-colors">
                    <td className="p-4">
                      <div className="font-medium text-gray-800">{r.name}</div>
                      <div className="text-sm text-gray-500">{r.patient?.hospitalNumber}</div>
                    </td>
                    <td className="p-4 text-gray-700">{r.parity}</td>
                    <td className="p-4 text-gray-700">{new Date(r.activeLabourDiagnosisTime).toLocaleString()}</td>
                    <td className="p-4 text-gray-700">
                      {latestObs ? `${latestObs.cervicalDilatationCm ?? '--'} cm` : "No obs yet"}
                    </td>
                    <td className="p-4">
                      {activeAlerts.length > 0 ? (
                        <div className="flex items-center gap-1 text-red-600 font-medium bg-red-50 px-2 py-1 rounded-full w-fit">
                          <AlertCircle size={16} />
                          <span>{activeAlerts.length} Action Needed</span>
                        </div>
                      ) : (
                        <span className="text-gray-400">None</span>
                      )}
                    </td>
                    <td className="p-4">
                      <Link
                        href={`${pathname}/${r.id}`}
                        className="flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium transition-colors"
                      >
                        Open Guide <ArrowRight size={16} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {isAdmitModalOpen && (
        <AdmitLabourPatientModal 
          onClose={() => setIsAdmitModalOpen(false)} 
          onSuccess={() => {
            setIsAdmitModalOpen(false);
            fetchRecords();
          }}
        />
      )}
    </div>
  );
}
