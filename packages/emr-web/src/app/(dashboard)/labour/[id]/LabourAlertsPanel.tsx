"use client";

import React, { useState } from "react";
import { actionAlert } from "@/lib/api/labour";
import { AlertCircle, Check } from "lucide-react";

export default function LabourAlertsPanel({ alerts, onActioned }: { alerts: any[], onActioned: () => void }) {
  const [selectedAlert, setSelectedAlert] = useState<any>(null);
  const [actionData, setActionData] = useState({ actionTaken: "", escalatedToDoctor: false });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAlert) return;
    setLoading(true);
    try {
      await actionAlert(selectedAlert.observationId, actionData);
      setSelectedAlert(null);
      setActionData({ actionTaken: "", escalatedToDoctor: false });
      onActioned();
    } catch (err) {
      console.error(err);
      alert("Failed to action alert");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-red-50 border border-red-200 rounded-lg p-4">
      <div className="flex items-center gap-2 text-red-800 font-bold mb-4">
        <AlertCircle size={20} />
        <span>Action Required: Clinical Alerts Triggered</span>
      </div>

      <div className="space-y-3">
        {alerts.map((alert: any) => (
          <div key={alert.id} className="bg-white p-3 rounded border border-red-100 flex items-center justify-between">
            <div>
              <div className="font-semibold text-gray-800">{alert.alertDescription}</div>
              <div className="text-sm text-gray-600 mt-1">
                <span className="font-medium mr-2">Parameter:</span> {alert.parameter}
                <span className="font-medium ml-4 mr-2">Value:</span> <span className="text-red-600 font-bold">{alert.observedValue}</span>
                <span className="font-medium ml-4 mr-2">Threshold:</span> {alert.alertThreshold}
              </div>
            </div>
            <button
              onClick={() => setSelectedAlert(alert)}
              className="px-4 py-2 bg-red-100 text-red-700 hover:bg-red-200 rounded text-sm font-medium transition"
            >
              Document Action
            </button>
          </div>
        ))}
      </div>

      {selectedAlert && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg overflow-hidden">
            <div className="p-4 border-b bg-red-50">
              <h3 className="font-bold text-red-800">Action Alert: {selectedAlert.alertDescription}</h3>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Action Taken</label>
                <textarea
                  required
                  rows={3}
                  value={actionData.actionTaken}
                  onChange={(e) => setActionData({ ...actionData, actionTaken: e.target.value })}
                  placeholder="Describe the clinical action taken..."
                  className="w-full border rounded-md p-2"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="escalate"
                  checked={actionData.escalatedToDoctor}
                  onChange={(e) => setActionData({ ...actionData, escalatedToDoctor: e.target.checked })}
                  className="rounded border-gray-300 text-red-600"
                />
                <label htmlFor="escalate" className="text-sm text-gray-700">Escalate to Doctor / Notify Medical Officer</label>
              </div>
              
              <div className="pt-4 flex justify-end gap-3 border-t">
                <button
                  type="button"
                  onClick={() => setSelectedAlert(null)}
                  className="px-4 py-2 border rounded hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 flex items-center gap-2"
                >
                  <Check size={16} /> {loading ? "Saving..." : "Save Action"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
