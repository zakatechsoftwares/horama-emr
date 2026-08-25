"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";

interface StockAlert {
  id: string;
  alertType: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  drugItemId: string;
  drugItem: {
    genericName: string;
    strength: string | null;
    form: string;
  };
}

const ALERT_TYPES = ["CRITICALLY_LOW", "NEAR_EXPIRY", "FAST_MOVING", "SLOW_MOVING", "EXPIRED"];

export default function PharmacyAlertsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");

  const { data: alerts = [], isLoading } = useQuery<StockAlert[]>({
    queryKey: ["pharmacy-alerts"],
    queryFn: () => api.get("/pharmacy/alerts").then((r) => r.data),
    refetchInterval: 15_000,
  });

  const filteredAlerts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return alerts.filter((alert) => {
      if (typeFilter !== "ALL" && alert.alertType !== typeFilter) return false;
      if (term) {
        const haystack = `${alert.drugItem.genericName} ${alert.drugItem.form} ${alert.message}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [alerts, search, typeFilter]);

  const getAlertColor = (type: string) => {
    if (type === "EXPIRED") return "var(--red-500)";
    if (type === "CRITICALLY_LOW") return "var(--red-400)";
    if (type === "NEAR_EXPIRY") return "var(--amber-400)";
    if (type === "FAST_MOVING") return "var(--blue-400)";
    return "var(--text-muted)";
  };

  return (
    <>
      <TopBar title="Stock Alerts" subtitle="Low stock & near-expiry warnings" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div className="sticky-toolbar" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div className="section-title">Active Alerts</div>
              <div className="section-subtitle">Unresolved inventory warnings</div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <input
                type="text"
                className="form-control"
                style={{ width: 240 }}
                placeholder="Search drug or message..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <SearchableSelect
                className="form-control"
                style={{ width: 180 }}
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="ALL">All Alert Types</option>
                {ALERT_TYPES.map((t) => (
                  <option key={t} value={t}>{t.replace("_", " ")}</option>
                ))}
              </SearchableSelect>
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
                {!isLoading && filteredAlerts.length === 0 && (
                  <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                    {alerts.length === 0 ? "No active alerts" : "No alerts match your filters"}
                  </td></tr>
                )}
                {filteredAlerts.map((alert) => (
                  <tr
                    key={alert.id}
                    onClick={() => router.push(`/pharmacy/stock?drugId=${alert.drugItemId}`)}
                    style={{ cursor: "pointer" }}
                    title="View this drug in Stock Management"
                  >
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
