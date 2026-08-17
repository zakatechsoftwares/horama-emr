"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";

interface AuditLog {
  id: string;
  action: string;
  entity: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  user: { firstName: string; lastName: string; role: string; staffId: string } | null;
}

export default function SessionLogsPage() {
  const [filterAction, setFilterAction] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const { data: logs = [], isLoading } = useQuery<AuditLog[]>({
    queryKey: ["audit-logs"],
    queryFn: () => api.get("/audit-logs?entity=SESSION").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const filtered = logs.filter((log) => {
    if (filterAction && log.action !== filterAction) return false;
    if (filterRole && log.user?.role !== filterRole) return false;
    if (search) {
      const term = search.toLowerCase();
      const userName = `${log.user?.firstName} ${log.user?.lastName}`.toLowerCase();
      const staffId = log.user?.staffId?.toLowerCase() || "";
      if (!userName.includes(term) && !staffId.includes(term)) return false;
    }
    const logDate = new Date(log.createdAt);

    if (startDate) {
      const [y, m, d] = startDate.split('-');
      const start = new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0);
      if (logDate < start) return false;
    }
    if (endDate) {
      const [y, m, d] = endDate.split('-');
      const end = new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999);
      if (logDate > end) return false;
    }
    return true;
  });

  return (
    <>
      <TopBar title="User Session Logs" subtitle="Monitor staff logins and logouts" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
          <div className="glass animate-fade-up" style={{ padding: "20px 24px", display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>From:</span>
              <input type="date" className="form-control" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>To:</span>
              <input type="date" className="form-control" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <input
                type="text"
                className="form-control"
                placeholder="🔍 Search by name or staff ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <SearchableSelect className="form-control" style={{ width: 180 }} value={filterAction} onChange={(e) => setFilterAction(e.target.value)}>
              <option value="">All Actions</option>
              <option value="USER_LOGIN">Login</option>
              <option value="USER_LOGOUT">Logout</option>
            </SearchableSelect>
            <SearchableSelect className="form-control" style={{ width: 180 }} value={filterRole} onChange={(e) => setFilterRole(e.target.value)}>
              <option value="">All Roles</option>
              <option value="DOCTOR">Doctor</option>
              <option value="NURSE">Nurse</option>
              <option value="RECEPTIONIST">Health Record Officer</option>
              <option value="CASHIER">Cashier</option>
              <option value="ACCOUNTANT">Accountant</option>
              <option value="PHARMACIST">Pharmacist</option>
              <option value="LAB_TECHNICIAN">Lab Technician</option>
              <option value="RADIOLOGIST">Radiologist</option>
              <option value="ADMIN">Admin</option>
            </SearchableSelect>
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Staff Member</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>IP Address</th>
                  <th>Device / Browser</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0" }}>Loading session logs...</td></tr>
                )}
                {!isLoading && filtered.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No session logs found matching the criteria.</td></tr>
                )}
                {filtered.map((log) => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                      {new Date(log.createdAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "medium" })}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{log.user ? `${log.user.firstName} ${log.user.lastName}` : "System / Unknown"}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{log.user?.staffId}</div>
                    </td>
                    <td>
                      {log.user?.role && (
                        <span className="badge badge-slate" style={{ fontSize: "0.7rem" }}>{log.user.role}</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${log.action === "USER_LOGIN" ? "badge-teal" : "badge-amber"}`}>
                        {log.action === "USER_LOGIN" ? "🔓 LOGIN" : "🔒 LOGOUT"}
                      </span>
                    </td>
                    <td style={{ fontSize: "0.85rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
                      {log.ipAddress || "—"}
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "var(--text-muted)", maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={log.userAgent || ""}>
                      {log.userAgent || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>
    </>
  );
}
