"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

interface StockAlert {
  id: string;
  alertType: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  drugItem: {
    genericName: string;
    strength: string | null;
    form: string;
  };
}

export default function PharmacyAlertsPage() {
  const qc = useQueryClient();

  const { data: alerts = [], isLoading } = useQuery<StockAlert[]>({
    queryKey: ["pharmacy-alerts"],
    queryFn: () => api.get("/pharmacy/alerts").then((r) => r.data),
    refetchInterval: 15_000,
  });


  const getAlertColor = (type: string) => {
    if (type === "CRITICALLY_LOW") return "var(--red-400)";
    if (type === "NEAR_EXPIRY") return "var(--amber-400)";
    if (type === "FAST_MOVING") return "var(--blue-400)";
    return "var(--text-muted)";
  };

  return (
    <>
      <TopBar title="Stock Alerts" subtitle="Low stock & near-expiry warnings" />
      <div className="page-content">
        <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Active Alerts</div>
              <div className="section-subtitle">Unresolved inventory warnings</div>
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Drug</th>
                  <th>Type</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={4} style={{ textAlign: "center", padding: "48px 0" }}>Loading alerts...</td></tr>
                )}
                {!isLoading && alerts.length === 0 && (
                  <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No active alerts</td></tr>
                )}
                {alerts.map((alert) => (
                  <tr key={alert.id}>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(alert.createdAt).toLocaleString()}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{alert.drugItem.genericName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        {alert.drugItem.form} {alert.drugItem.strength ? `· ${alert.drugItem.strength}` : ""}
                      </div>
                    </td>
                    <td>
                      <span style={{ 
                        padding: "4px 8px", 
                        borderRadius: "var(--radius-sm)", 
                        fontSize: "0.75rem", 
                        fontWeight: 600,
                        backgroundColor: `${getAlertColor(alert.alertType)}20`,
                        color: getAlertColor(alert.alertType)
                      }}>
                        {alert.alertType.replace("_", " ")}
                      </span>
                    </td>
                    <td>{alert.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
