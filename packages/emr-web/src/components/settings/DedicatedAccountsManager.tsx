"use client";

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";

interface DedicatedAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  isActive: boolean;
}

const NIGERIAN_BANKS = [
  "Access Bank",
  "Citibank Nigeria",
  "Ecobank Nigeria",
  "Fidelity Bank",
  "First Bank of Nigeria",
  "First City Monument Bank (FCMB)",
  "Globus Bank",
  "Guaranty Trust Bank (GTBank)",
  "Heritage Bank",
  "Keystone Bank",
  "Optimus Bank",
  "Parallex Bank",
  "Polaris Bank",
  "PremiumTrust Bank",
  "Providus Bank",
  "Signature Bank",
  "Stanbic IBTC Bank",
  "Standard Chartered Bank",
  "Sterling Bank",
  "SunTrust Bank",
  "Titan Trust Bank",
  "Union Bank of Nigeria",
  "United Bank for Africa (UBA)",
  "Unity Bank",
  "Wema Bank",
  "Zenith Bank",
  "Moniepoint Microfinance Bank",
  "OPay",
  "Palmpay",
  "Kuda Bank",
  "VFD Microfinance Bank"
].sort();

export const DedicatedAccountsManager = () => {
  const qc = useQueryClient();
  const [showAddForm, setShowAddForm] = useState(false);
  const [form, setForm] = useState({ bankName: "", accountName: "", accountNumber: "" });
  const [isVerifying, setIsVerifying] = useState(false);

  const { data: accounts, isLoading } = useQuery<DedicatedAccount[]>({
    queryKey: ["dedicated-accounts"],
    queryFn: () => api.get("/dedicated-accounts").then(res => res.data),
  });

  const createMutation = useMutation({
    mutationFn: (data: typeof form) => api.post("/dedicated-accounts", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dedicated-accounts"] });
      toast.success("Dedicated account added successfully");
      setShowAddForm(false);
      setForm({ bankName: "", accountName: "", accountNumber: "" });
    },
    onError: (e: any) => toast.error(e.response?.data?.error || "Failed to add account"),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => 
      api.patch(`/dedicated-accounts/${id}`, { isActive }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dedicated-accounts"] });
      toast.success("Account status updated");
    },
    onError: (e: any) => toast.error(e.response?.data?.error || "Failed to update account"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/dedicated-accounts/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dedicated-accounts"] });
      toast.success("Account deleted");
    },
    onError: (e: any) => toast.error(e.response?.data?.error || "Failed to delete account"),
  });

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate(form);
  };

  const verifyAccount = async () => {
    if (!form.bankName || !form.accountNumber) {
      toast.error("Please select a bank and enter an account number first");
      return;
    }
    
    try {
      setIsVerifying(true);
      const res = await api.post("/finance/payroll/validate-account", {
        bankName: form.bankName,
        accountNumber: form.accountNumber
      });
      setForm({ ...form, accountName: res.data.accountName });
      toast.success("Account verified successfully");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to verify account");
    } finally {
      setIsVerifying(false);
    }
  };

  if (isLoading) return <div style={{ padding: 20 }}>Loading accounts...</div>;

  return (
    <div className="page-content" style={{ maxWidth: 800, marginTop: 24 }}>
      <div className="glass animate-fade-up" style={{ padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text-primary)" }}>Dedicated Accounts</h2>
            <p style={{ margin: "4px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>
              Manage bank accounts used for purchase requisitions and procurements.
            </p>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => setShowAddForm(!showAddForm)}>
            {showAddForm ? "Cancel" : "+ Add Account"}
          </button>
        </div>

        {showAddForm && (
          <form onSubmit={handleAddSubmit} style={{ background: "rgba(0,0,0,0.02)", padding: 20, borderRadius: "var(--radius-md)", marginBottom: 24, border: "1px solid var(--border-color)" }}>
            <h4 style={{ marginTop: 0, marginBottom: 16 }}>New Dedicated Account</h4>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <label className="form-label">Bank Name</label>
                <select 
                  className="form-control" 
                  required 
                  value={form.bankName} 
                  onChange={e => setForm({...form, bankName: e.target.value})}
                >
                  <option value="" disabled>Select a bank</option>
                  {NIGERIAN_BANKS.map(bank => (
                    <option key={bank} value={bank}>{bank}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Account Number</label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input 
                    className="form-control" 
                    required 
                    value={form.accountNumber} 
                    onChange={e => setForm({...form, accountNumber: e.target.value})} 
                    placeholder="e.g. 0123456789" 
                    style={{ flex: 1 }}
                  />
                  <button 
                    type="button" 
                    className="btn btn-secondary btn-sm" 
                    onClick={verifyAccount}
                    disabled={isVerifying || !form.bankName || !form.accountNumber}
                  >
                    {isVerifying ? "..." : "Verify"}
                  </button>
                </div>
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="form-label">Account Name</label>
                <input 
                  className="form-control" 
                  required 
                  value={form.accountName} 
                  onChange={e => setForm({...form, accountName: e.target.value})} 
                  placeholder="e.g. Admin Disbursements (Auto-filled on verify)" 
                  readOnly 
                  style={{ background: "rgba(0,0,0,0.03)", color: "var(--text-muted)" }}
                />
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button type="submit" className="btn btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Adding..." : "Add Account"}
              </button>
            </div>
          </form>
        )}

        {accounts?.length === 0 ? (
          <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-muted)", border: "1px dashed var(--border-color)", borderRadius: "var(--radius-md)" }}>
            No dedicated accounts configured yet.
          </div>
        ) : (
          <div className="table-scroll-container">
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Bank Name</th>
                  <th>Account Details</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts?.map((acc) => (
                  <tr key={acc.id}>
                    <td style={{ fontWeight: 500 }}>{acc.bankName}</td>
                    <td>
                      <div>{acc.accountName}</div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{acc.accountNumber}</div>
                    </td>
                    <td>
                      <span style={{ 
                        display: "inline-block", padding: "4px 8px", borderRadius: 12, fontSize: "0.75rem", fontWeight: 600,
                        background: acc.isActive ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)", 
                        color: acc.isActive ? "var(--green-500)" : "var(--red-500)" 
                      }}>
                        {acc.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                        <button 
                          className={`btn btn-sm ${acc.isActive ? "btn-secondary" : "btn-primary"}`}
                          onClick={() => toggleMutation.mutate({ id: acc.id, isActive: !acc.isActive })}
                          disabled={toggleMutation.isPending}
                        >
                          {acc.isActive ? "Disable" : "Enable"}
                        </button>
                        <button 
                          className="btn btn-secondary btn-sm"
                          style={{ color: "var(--red-500)" }}
                          onClick={() => {
                            if(confirm("Delete this account?")) deleteMutation.mutate(acc.id);
                          }}
                          disabled={deleteMutation.isPending}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
