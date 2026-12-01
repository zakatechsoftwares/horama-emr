import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { matchesSearch } from "@/lib/search";

export default function WorkersSettings() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ baseSalary: "" });
  const [newPin, setNewPin] = useState("");
  const [searchName, setSearchName] = useState("");
  const [searchRole, setSearchRole] = useState("");

  const { data: workers, isLoading } = useQuery({
    queryKey: ["finance-workers"],
    queryFn: () => api.get("/finance/payroll/workers").then((r) => r.data),
  });

  const filteredWorkers = (workers || []).filter((w: any) => {
    const matchName = matchesSearch(searchName, w.firstName, w.lastName);
    const matchRole = matchesSearch(searchRole, w.role, w.role?.replace(/_/g, " "));
    return matchName && matchRole;
  });

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.put(`/finance/payroll/salary/${data.id}`, data).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["finance-workers"] });
      setEditingId(null);
    }
  });

  const pinMutation = useMutation({
    mutationFn: (pin: string) => api.post(`/finance/set-pin`, { pin }).then(r => r.data),
    onSuccess: () => {
      toast.success("Transaction PIN successfully updated!");
      setNewPin("");
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to set PIN")
  });

  const handleEdit = (w: any) => {
    setEditingId(w.id);
    setEditForm({
      baseSalary: w.baseSalary || ""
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
      <div className="glass animate-fade-up" style={{ padding: 24 }}>
        <h3 style={{ marginTop: 0, marginBottom: 16 }}>Security Settings</h3>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", maxWidth: 400 }}>
          <div style={{ flex: 1 }}>
            <label className="form-label">Set / Change Transaction PIN</label>
            <input 
              type="password" 
              className="form-control" 
              placeholder="e.g. 1234" 
              value={newPin} 
              onChange={e => setNewPin(e.target.value)}
            />
          </div>
          <button 
            className="btn btn-primary" 
            onClick={() => pinMutation.mutate(newPin)}
            disabled={newPin.length < 4 || pinMutation.isPending}
          >
            {pinMutation.isPending ? "Saving..." : "Save PIN"}
          </button>
        </div>
        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 8 }}>
          This PIN is required to authorize payroll disbursements. Must be at least 4 characters.
        </div>
      </div>

      <div className="glass table-container animate-fade-up" style={{ animationDelay: "0.1s" }}>
        <div className="sticky-toolbar" style={{ padding: "16px 24px", display: "flex", gap: 16, borderBottom: "1px solid var(--border-color)", alignItems: "center", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0" }}>
          <h3 style={{ margin: 0, flex: 1 }}>Staff Members</h3>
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
        <div className="overflow-x-auto"><table className="emr-table">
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
                {editingId === w.id ? (
                  <>
                    <td>
                      <input 
                        type="number" 
                        className="form-control" 
                        value={editForm.baseSalary} 
                        onChange={(e) => setEditForm({...editForm, baseSalary: e.target.value})}
                      />
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>{w.bankCode || "-"}</td>
                    <td style={{ color: "var(--text-muted)" }}>{w.bankAccountNumber || "-"}</td>
                    <td>
                      <button className="btn btn-primary" onClick={() => handleSave(w.id)}>Save</button>
                      <button className="btn btn-secondary" onClick={() => setEditingId(null)} style={{ marginLeft: 8 }}>Cancel</button>
                    </td>
                  </>
                ) : (
                  <>
                    <td>₦{Number(w.baseSalary || 0).toLocaleString()}</td>
                    <td>{w.bankCode || "-"}</td>
                    <td>{w.bankAccountNumber || "-"}</td>
                    <td>
                      <button className="btn btn-secondary" onClick={() => handleEdit(w)}>Edit Salary</button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      </div>
    </div>
  );
}
