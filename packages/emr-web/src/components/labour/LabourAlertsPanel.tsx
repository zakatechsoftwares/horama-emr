"use client";

import React, { useState } from "react";
import { actionAlert } from "@/lib/api/labour";
import { AlertCircle, Check } from "lucide-react";
import toast from "react-hot-toast";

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
      toast.error("Failed to action alert");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ background: "rgba(255, 71, 87, 0.05)", border: "1px solid rgba(255, 71, 87, 0.2)", borderRadius: "12px", padding: "16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--red-500)", fontWeight: 700, marginBottom: "16px" }}>
        <AlertCircle size={20} />
        <span>Action Required: Clinical Alerts Triggered</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {alerts.map((alert: any) => (
          <div key={alert.id} className="glass" style={{ padding: "12px", borderRadius: "8px", border: "1px solid rgba(255, 71, 87, 0.1)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
            <div>
              <div style={{ fontWeight: 600, color: "var(--text-color)" }}>{alert.alertDescription}</div>
              <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginTop: "4px" }}>
                <span style={{ fontWeight: 500, marginRight: "8px", color: "var(--text-color)" }}>Parameter:</span> {alert.parameter}
                <span style={{ fontWeight: 500, marginLeft: "16px", marginRight: "8px", color: "var(--text-color)" }}>Value:</span> <span style={{ color: "var(--red-500)", fontWeight: 700 }}>{alert.observedValue}</span>
                <span style={{ fontWeight: 500, marginLeft: "16px", marginRight: "8px", color: "var(--text-color)" }}>Threshold:</span> {alert.alertThreshold}
              </div>
            </div>
            <button
              onClick={() => setSelectedAlert(alert)}
              className="btn btn-secondary"
              style={{ color: "var(--red-500)", borderColor: "rgba(255, 71, 87, 0.2)" }}
            >
              Document Action
            </button>
          </div>
        ))}
      </div>

      {selectedAlert && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: "500px", padding: 0 }}>
            <div style={{ padding: "16px", borderBottom: "1px solid var(--border-color)", background: "rgba(255, 71, 87, 0.05)" }}>
              <h3 style={{ fontWeight: 700, margin: 0, color: "var(--red-500)" }}>Action Alert: {selectedAlert.alertDescription}</h3>
            </div>
            <form onSubmit={handleSubmit} style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "16px" }}>
              <div>
                <label className="form-label">Action Taken</label>
                <textarea
                  required
                  rows={3}
                  value={actionData.actionTaken}
                  onChange={(e) => setActionData({ ...actionData, actionTaken: e.target.value })}
                  placeholder="Describe the clinical action taken..."
                  className="form-control"
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <input
                  type="checkbox"
                  id="escalate"
                  checked={actionData.escalatedToDoctor}
                  onChange={(e) => setActionData({ ...actionData, escalatedToDoctor: e.target.checked })}
                  style={{ width: "18px", height: "18px", cursor: "pointer" }}
                />
                <label htmlFor="escalate" style={{ fontSize: "0.875rem", color: "var(--text-color)", cursor: "pointer" }}>Escalate to Doctor / Notify Medical Officer</label>
              </div>
              
              <div style={{ paddingTop: "16px", display: "flex", justifyContent: "flex-end", gap: "12px", borderTop: "1px solid var(--border-color)" }}>
                <button
                  type="button"
                  onClick={() => setSelectedAlert(null)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary"
                  style={{ background: "var(--red-500)", borderColor: "var(--red-500)", display: "flex", alignItems: "center", gap: "8px" }}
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
