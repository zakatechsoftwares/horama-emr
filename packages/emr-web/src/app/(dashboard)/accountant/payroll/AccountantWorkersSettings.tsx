import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CLOUD } from "@/lib/hospital";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { matchesSearch } from "@/lib/search";

export default function AccountantWorkersSettings() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ bankCode: "", bankAccountNumber: "" });
  const [searchName, setSearchName] = useState("");
  const [searchRole, setSearchRole] = useState("");
  const [verifiedName, setVerifiedName] = useState<string | null>(null);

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
      setVerifiedName(null);
    }
  });

  const verifyMutation = useMutation({
    mutationFn: (data: any) => api.post(`/finance/payroll/validate-account`, data).then(r => r.data),
    onSuccess: (data) => {
      setVerifiedName(data.accountName);
      toast.success("Account verified successfully!");
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to verify account");
      setVerifiedName(null);
    }
  });

  const handleVerify = () => {
    if (!editForm.bankCode || !editForm.bankAccountNumber) {
      return toast.error("Please enter bank name and account number");
    }
    verifyMutation.mutate({ bankName: editForm.bankCode, accountNumber: editForm.bankAccountNumber });
  };

  const handleEdit = (w: any) => {
    setEditingId(w.id);
    setVerifiedName(null);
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
        <div className="sticky-toolbar" style={{ padding: "16px 24px", display: "flex", gap: 16, borderBottom: "1px solid var(--border-color)", alignItems: "center", borderRadius: "var(--radius-lg) var(--radius-lg) 0 0" }}>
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
                <td style={{ color: "var(--text-muted)" }}>
                  ₦{Number(w.baseSalary || 0).toLocaleString()}
                </td>
                {editingId === w.id ? (
                  <>
                    <td>
                      <SearchableSelect
                        className="form-control"
                        value={editForm.bankCode}
                        onChange={(e) => {
                          setEditForm({...editForm, bankCode: e.target.value});
                          setVerifiedName(null);
                        }}
                      >
                        <option value="">Select Bank...</option>
                        <option value="Access Bank">Access Bank</option>
                        <option value="Citibank">Citibank</option>
                        <option value="Ecobank">Ecobank</option>
                        <option value="FCMB">FCMB</option>
                        <option value="Fidelity Bank">Fidelity Bank</option>
                        <option value="First Bank">First Bank</option>
                        <option value="Globus Bank">Globus Bank</option>
                        <option value="GTBank">GTBank</option>
                        <option value="Heritage Bank">Heritage Bank</option>
                        <option value="Keystone Bank">Keystone Bank</option>
                        <option value="Kuda Bank">Kuda Bank</option>
                        <option value="Moniepoint">Moniepoint</option>
                        <option value="Opay">Opay</option>
                        <option value="Palmpay">Palmpay</option>
                        <option value="Polaris Bank">Polaris Bank</option>
                        <option value="PremiumTrust Bank">PremiumTrust Bank</option>
                        <option value="Providus Bank">Providus Bank</option>
                        <option value="Stanbic IBTC">Stanbic IBTC</option>
                        <option value="Standard Chartered">Standard Chartered</option>
                        <option value="Sterling Bank">Sterling Bank</option>
                        <option value="SunTrust Bank">SunTrust Bank</option>
                        <option value="Taj Bank">Taj Bank</option>
                        <option value="Titan Trust Bank">Titan Trust Bank</option>
                        <option value="UBA">UBA (United Bank for Africa)</option>
                        <option value="Union Bank">Union Bank</option>
                        <option value="Unity Bank">Unity Bank</option>
                        <option value="Wema Bank">Wema Bank</option>
                        <option value="Zenith Bank">Zenith Bank</option>
                      </SearchableSelect>
                    </td>
                    <td>
                      <input 
                        type="text" 
                        className="form-control" 
                        value={editForm.bankAccountNumber} 
                        onChange={(e) => {
                          setEditForm({...editForm, bankAccountNumber: e.target.value});
                          setVerifiedName(null);
                        }}
                      />
                      {verifiedName && <div style={{ fontSize: '0.8rem', color: 'var(--success-color)', marginTop: 4 }}>✓ {verifiedName}</div>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {CLOUD ? <span style={{fontSize:"0.8rem",color:"var(--text-muted)"}}>Verify with your bank before paying</span> : <button 
                          className="btn btn-secondary" 
                          onClick={handleVerify}
                          disabled={verifyMutation.isPending || !editForm.bankCode || !editForm.bankAccountNumber}
                        >
                          {verifyMutation.isPending ? "..." : "Verify"}
                        </button>}
                        <button className="btn btn-primary" onClick={() => handleSave(w.id)}>Save</button>
                        <button className="btn btn-secondary" onClick={() => {
                          setEditingId(null);
                          setVerifiedName(null);
                        }}>Cancel</button>
                      </div>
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
        </table></div>
      )}
      </div>
    </div>
  );
}

