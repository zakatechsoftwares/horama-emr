"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface UserData {
  id: string;
  staffId: string;
  firstName: string;
  lastName: string;
  role: string;
  canApproveFinance?: boolean;
}

export function StaffAuthManager() {
  const [searchQuery, setSearchQuery] = useState("");
  const queryClient = useQueryClient();
  const { data: users, isLoading } = useQuery({
    queryKey: ["users-all"],
    queryFn: async () => {
      const { data } = await api.get("/users");
      return data as UserData[];
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, canApproveFinance }: { id: string; canApproveFinance: boolean }) => {
      const { data } = await api.patch(`/users/${id}/finance-approval`, { canApproveFinance });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users-all"] });
    },
  });

  if (isLoading) return <div>Loading staff data...</div>;

  const eligibleUsers = users?.filter(u => !["PROPRIETOR", "ADMIN"].includes(u.role)) || [];

  return (
    <div className="glass animate-fade-up" style={{ padding: 24, maxWidth: 900 }}>
      <h2 style={{ fontSize: "1.2rem", marginBottom: 8 }}>Delegated Approvals</h2>
      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 20 }}>
        Grant specific staff members the authority to approve or reject deferred payments and part-payment requests.
      </p>

      <div style={{ marginBottom: 16 }}>
        <input 
          type="text" 
          className="form-control" 
          placeholder="Search by name, role, or ID..." 
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ maxWidth: 400 }}
        />
      </div>

      <div style={{ overflowX: "auto" }}>
        <div className="overflow-x-auto"><table className="emr-table">
          <thead>
            <tr>
              <th>Staff ID</th>
              <th>Name</th>
              <th>Role</th>
              <th>Finance Approval Access</th>
            </tr>
          </thead>
          <tbody>
            {eligibleUsers.filter(u => 
              `${u.firstName} ${u.lastName} ${u.role} ${u.staffId}`.toLowerCase().includes(searchQuery.toLowerCase())
            ).map(user => (
              <tr key={user.id}>
                <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{user.staffId}</td>
                <td style={{ fontWeight: 600 }}>{user.firstName} {user.lastName}</td>
                <td>
                  <span style={{ padding: "2px 8px", background: "rgba(255,255,255,0.05)", borderRadius: 12, fontSize: "0.75rem" }}>
                    {user.role.replace(/_/g, " ")}
                  </span>
                </td>
                <td>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input 
                      type="checkbox" 
                      checked={!!user.canApproveFinance}
                      onChange={(e) => toggleMutation.mutate({ id: user.id, canApproveFinance: e.target.checked })}
                      disabled={toggleMutation.isPending}
                      style={{ width: 16, height: 16, accentColor: "var(--teal-400)", cursor: "pointer" }}
                    />
                    <span style={{ fontSize: "0.85rem", color: user.canApproveFinance ? "var(--teal-400)" : "var(--text-muted)" }}>
                      {user.canApproveFinance ? "Authorized" : "Not Authorized"}
                    </span>
                  </label>
                </td>
              </tr>
            ))}
            {eligibleUsers.filter(u => 
              `${u.firstName} ${u.lastName} ${u.role} ${u.staffId}`.toLowerCase().includes(searchQuery.toLowerCase())
            ).length === 0 && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: 20 }}>
                  No staff found matching your search.
                </td>
              </tr>
            )}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}
