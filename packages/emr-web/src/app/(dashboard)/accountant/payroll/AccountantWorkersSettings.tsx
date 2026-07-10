import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export default function AccountantWorkersSettings() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ bankCode: "", bankAccountNumber: "" });
  const [searchName, setSearchName] = useState("");
  const [searchRole, setSearchRole] = useState("");

  const { data: workers, isLoading } = useQuery({
    queryKey: ["finance-workers"],
    queryFn: () => api.get("/finance/payroll/workers").then((r) => r.data),
  });

  const filteredWorkers = (workers || []).filter((w: any) => {
    const matchName = (w.firstName + " " + w.lastName).toLowerCase().includes(searchName.toLowerCase());
    const matchRole = w.role.toLowerCase().includes(searchRole.toLowerCase());
    return matchName && matchRole;
  });

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.put(`/finance/payroll/salary/${data.id}`, data).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["finance-workers"] });
      setEditingId(null);
    }
  });

  const handleEdit = (w: any) => {
    setEditingId(w.id);
    setEditForm({
      bankCode: w.bankCode || "",
      bankAccountNumber: w.bankAccountNumber || ""
    });
  };

  const handleSave = (id: string) => {
    updateMutation.mutate({
      id,
      ...editForm
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div className="glass table-container animate-fade-up">
        <div style={{ padding: "16px 24px", display: "flex", gap: 16, borderBottom: "1px solid var(--border-color)", alignItems: "center" }}>
          <h3 style={{ margin: 0, flex: 1 }}>Staff Members (Account Details)</h3>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Search name..." 
            value={searchName} 
            onChange={e => setSearchName(e.target.value)}
            style={{ width: 200 }}
          />
          <input 
            type="text" 
            className="form-control" 
            placeholder="Filter role..." 
            value={searchRole} 
            onChange={e => setSearchRole(e.target.value)}
            style={{ width: 150 }}
          />
        </div>
        {isLoading ? (
          <div style={{ padding: 40, textAlign: "center" }}>Loading workers...</div>
        ) : (
        <table className="emr-table">
          <thead>
            <tr>
              <th>Staff Member</th>
              <th>Role</th>
              <th>Status</th>
              <th>Base Salary (₦)</th>
              <th>Bank Name</th>
              <th>Account Number</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredWorkers.map((w: any) => (
              <tr key={w.id}>
                <td>{w.firstName} {w.lastName}</td>
                <td>{w.role}</td>
                <td>
                  <span className={`badge ${w.isActive ? 'badge-green' : 'badge-slate'}`}>
                    {w.isActive ? "Active" : "Inactive"}
                  </span>
                </td>
                <td style={{ color: "var(--text-muted)" }}>
                  ₦{Number(w.baseSalary || 0).toLocaleString()}
                </td>
                {editingId === w.id ? (
                  <>
                    <td>
                      <input 
                        type="text" 
                        className="form-control" 
                        placeholder="e.g. First Bank"
                        value={editForm.bankCode} 
                        onChange={(e) => setEditForm({...editForm, bankCode: e.target.value})}
                      />
                    </td>
                    <td>
                      <input 
                        type="text" 
                        className="form-control" 
                        value={editForm.bankAccountNumber} 
                        onChange={(e) => setEditForm({...editForm, bankAccountNumber: e.target.value})}
                      />
                    </td>
                    <td>
                      <button className="btn btn-primary" onClick={() => handleSave(w.id)}>Save</button>
                      <button className="btn btn-secondary" onClick={() => setEditingId(null)} style={{ marginLeft: 8 }}>Cancel</button>
                    </td>
                  </>
                ) : (
                  <>
                    <td>{w.bankCode || "-"}</td>
                    <td>{w.bankAccountNumber || "-"}</td>
                    <td>
                      <button className="btn btn-secondary" onClick={() => handleEdit(w)}>Edit Details</button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      </div>
    </div>
  );
}
