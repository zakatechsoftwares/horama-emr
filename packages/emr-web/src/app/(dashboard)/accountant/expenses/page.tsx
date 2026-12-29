"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { CommentsModal } from "@/components/CommentsModal";
import toast from "react-hot-toast";
import { CLOUD } from "@/lib/hospital";
import ExternalPaymentModal, { type ExternalPaymentItem } from "@/components/ExternalPaymentModal";
import WalletBalance from "@/components/WalletBalance";
import { SearchableSelect } from "@/components/SearchableSelect";
import { matchesSearch } from "@/lib/search";

export default function ExpensesPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [externalItems, setExternalItems] = useState<ExternalPaymentItem[] | null>(null);
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otp, setOtp] = useState("");
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ amount: "", category: "SUPPLIES", description: "", date: "" });

  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");

  const { data: expenses, isLoading } = useQuery({
    queryKey: ["finance-expenses"],
    queryFn: () => api.get("/finance/expenses").then((r) => r.data),
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post("/finance/expenses", data).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["finance-expenses"] });
      setIsModalOpen(false);
      setFormData({ amount: "", category: "SUPPLIES", description: "", date: "" });
    }
  });

  const bulkPayMutation = useMutation({
    mutationFn: (data: { expenseIds: string[], otp: string }) => api.post(`/finance/expenses/bulk-pay`, data).then(r => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["finance-expenses"] });
      toast.success(`Payment authorized successfully for ${data.count} expenses!`);
      setOtpModalOpen(false);
      setOtp("");
      setSelectedExpenseIds([]);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Payment failed")
  });

  const bulkRequestOtpMutation = useMutation({
    mutationFn: (expenseIds: string[]) => api.post(`/finance/expenses/bulk-request-otp`, { expenseIds }).then(r => r.data),
    onSuccess: () => {
      toast.success("OTP sent to your email.");
      setOtpModalOpen(true);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to request OTP")
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/finance/expenses/${id}`).then(r => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["finance-expenses"] })
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      ...formData,
      amount: parseFloat(formData.amount),
    });
  };

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;


  const filteredExpenses = (expenses || []).filter((exp: any) => {
    if (statusFilter !== "ALL" && exp.status !== statusFilter) return false;
    if (categoryFilter !== "ALL") {
      const match = exp.category?.toUpperCase().replace(/\s+/g, '_') === categoryFilter.toUpperCase().replace(/\s+/g, '_');
      if (!match) return false;
    }
    if (searchQuery) {
      if (!matchesSearch(searchQuery, exp.description, exp.category, exp.recordedBy?.firstName, exp.recordedBy?.lastName)) {
        return false;
      }
    }
    return true;
  });

  const eligible = (e:any) => e.status==="DRAFT" || (CLOUD && e.status==="APPROVED");
  const startPayment = (ids:string[]) => {
    if(!CLOUD) return bulkRequestOtpMutation.mutate(ids);
    const items=(expenses||[]).filter((e:any)=>ids.includes(e.id)&&eligible(e)&&Number(e.amount)>0)
      .map((e:any)=>({kind:"EXPENSE" as const,id:e.id,label:e.description,amount:Number(e.amount).toFixed(2)}));
    if(!items.length) return toast.error("No eligible positive pending expenses selected");
    setExternalItems(items);
  };
  const toggleSelection = (id: string) => {
    setSelectedExpenseIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };
  
  const toggleAll = () => {
    const draftIds = filteredExpenses.filter((e: any) => eligible(e)).map((e: any) => e.id);
    if (selectedExpenseIds.length === draftIds.length) setSelectedExpenseIds([]);
    else setSelectedExpenseIds(draftIds);
  };

  const totalPaid = filteredExpenses.filter((e: any) => e.status === 'PAID').reduce((sum: number, e: any) => sum + Number(e.amount), 0);
  const totalPending = filteredExpenses.filter((e: any) => e.status !== 'PAID').reduce((sum: number, e: any) => sum + Number(e.amount), 0);

  return (
    <>
      <TopBar title="Hospital Expenses" subtitle="Manage and track hospital expenditures" />
      <div className="page-content layout-full-height">

        {!CLOUD && user?.role === "PROPRIETOR" && <WalletBalance />}

        <div className="sticky-stats-container animate-fade-up">
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 12 }}>
          {[
            { label: "Total Paid Expenses", value: fmt(totalPaid), icon: "💸", color: "var(--red-400)" },
            { label: "Pending/Draft Expenses", value: fmt(totalPending), icon: "⏳", color: "var(--amber-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: "1.1rem" }}>{s.icon}</span>
                <span style={{ fontSize: "1rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
          <div className="glass animate-fade-up" style={{ padding: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <button className="btn btn-primary" onClick={() => setIsModalOpen(true)} style={{ width: "100%", justifyContent: "center" }}>+ Log Expense</button>
          </div>
        </div>
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", background: "rgba(255,255,255,0.02)", padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.05)" }}>
            <input 
              type="text" 
              className="form-control" 
              placeholder="Search expenses..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ width: 250 }}
            />
            <SearchableSelect className="form-control" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ width: 150 }}>
              <option value="ALL">All Statuses</option>
              <option value="DRAFT">Drafts</option>
              <option value="APPROVED">Approved</option>
              <option value="PAID">Paid</option>
            </SearchableSelect>
            <SearchableSelect className="form-control" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} style={{ width: 180 }}>
              <option value="ALL">All Categories</option>
              <option value="SUPPLIES">Supplies</option>
              <option value="UTILITIES">Utilities</option>
              <option value="MAINTENANCE">Maintenance</option>
              <option value="MARKETING">Marketing</option>
              <option value="TAXES">Taxes</option>
              <option value="PHARMACY_RESTOCK">Pharmacy Restock</option>
              <option value="OTHER">Other</option>
            </SearchableSelect>
            <div style={{ flex: 1 }}></div>
            {user?.role === "PROPRIETOR" && selectedExpenseIds.length > 0 && (
              <button 
                className="btn btn-primary animate-fade-up" 
                onClick={() => startPayment(selectedExpenseIds)}
                disabled={bulkRequestOtpMutation.isPending}
              >
                {bulkRequestOtpMutation.isPending ? "Requesting..." : `${CLOUD ? "Record selected payments" : "Authorize Selected"} (${selectedExpenseIds.length})`}
              </button>
            )}
          </div>

        <div className="table-scroll-container animate-fade-up">
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center" }}>Loading expenses...</div>
          ) : (
            <table className="emr-table">
              <thead>
                <tr>
                  {user?.role === "PROPRIETOR" && (
                    <th style={{ width: 40 }}>
                      <input 
                        type="checkbox" 
                        checked={selectedExpenseIds.length > 0 && selectedExpenseIds.length === filteredExpenses.filter((e: any) => eligible(e)).length}
                        onChange={toggleAll}
                      />
                    </th>
                  )}
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Recorded By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredExpenses.map((exp: any) => (
                  <tr key={exp.id}>
                    {user?.role === "PROPRIETOR" && (
                      <td>
                        <input 
                          type="checkbox" 
                          checked={selectedExpenseIds.includes(exp.id)}
                          onChange={() => toggleSelection(exp.id)}
                          disabled={!eligible(exp)}
                        />
                      </td>
                    )}
                    <td>{new Date(exp.date).toLocaleDateString()}</td>
                    <td><span className="badge badge-slate">{exp.category}</span></td>
                    <td style={{ maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {exp.description}
                    </td>
                    <td style={{ fontWeight: 600 }}>{fmt(exp.amount)}</td>
                    <td>
                      <span className={`badge ${exp.status === 'PAID' ? 'badge-green' : exp.status === 'APPROVED' ? 'badge-amber' : 'badge-slate'}`}>
                        {exp.status}
                      </span>
                      {CLOUD && exp.externalPayment && <div style={{fontSize:"0.75rem",overflowWrap:"anywhere"}}>External: {exp.externalPayment.method.replace("_"," ")} · {exp.externalPayment.reference}</div>}
                    </td>
                    <td>{exp.recordedBy?.firstName} {exp.recordedBy?.lastName}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        {eligible(exp) && user?.role === "PROPRIETOR" && (
                          <button 
                            className="btn btn-primary" 
                            style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                            onClick={() => {
                              setSelectedExpenseIds([exp.id]);
                              startPayment([exp.id]);
                            }}
                            disabled={bulkRequestOtpMutation.isPending && selectedExpenseIds.includes(exp.id)}
                          >
                            {CLOUD ? "Record payment" : "Authorize Payment"}
                          </button>
                        )}
                        <button 
                          className="btn btn-secondary" 
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          onClick={() => setActiveCommentId(exp.id)}
                        >
                          Comments ({exp.comments?.length || 0})
                        </button>
                        {exp.purchaseRequisition?.receiptFileUrl && (
                          <button 
                            className="btn btn-secondary" 
                            style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                            onClick={() => window.open(exp.purchaseRequisition.receiptFileUrl, "_blank")}
                            title="View Receipt"
                          >
                            📄
                          </button>
                        )}
                        {exp.status === "DRAFT" && (
                          <button 
                            className="btn btn-danger" 
                            style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                            onClick={() => {
                              if (confirm("Delete this draft?")) deleteMutation.mutate(exp.id);
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredExpenses.length === 0 && (
                  <tr><td colSpan={user?.role === "PROPRIETOR" ? 8 : 7} style={{ textAlign: "center", padding: 20 }}>No expenses found.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content animate-zoom-in" style={{ maxWidth: 500, padding: 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
              <h2 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text-primary)" }}>Log New Expense</h2>
              <button onClick={() => setIsModalOpen(false)} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "1.5rem" }}>&times;</button>
            </div>
            
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <label className="form-label">Date (Optional)</label>
                  <input type="date" className="form-control" value={formData.date} onChange={e => setFormData({ ...formData, date: e.target.value })} />
                </div>
                <div>
                  <label className="form-label">Amount (₦)</label>
                  <input type="number" className="form-control" min="0" step="0.01" value={formData.amount} onChange={e => setFormData({ ...formData, amount: e.target.value })} required placeholder="e.g. 50000" />
                </div>
              </div>
              
              <div>
                <label className="form-label">Category</label>
                <SearchableSelect className="form-control" value={formData.category} onChange={e => setFormData({ ...formData, category: e.target.value })} required>
                  <option value="" disabled>Select a category...</option>
                  <option value="SUPPLIES">Supplies</option>
                  <option value="UTILITIES">Utilities</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="MARKETING">Marketing</option>
                  <option value="TAXES">Taxes</option>
                  <option value="PHARMACY_RESTOCK">Pharmacy Restock</option>
                  <option value="OTHER">Other</option>
                </SearchableSelect>
              </div>
              
              <div>
                <label className="form-label">Description</label>
                <textarea className="form-control" rows={4} value={formData.description} onChange={e => setFormData({ ...formData, description: e.target.value })} required placeholder="What was this expense for?" style={{ resize: "vertical" }} />
              </div>
              
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Saving..." : "Save Draft"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      
      {activeCommentId && (
        <CommentsModal 
          isOpen={true} 
          onClose={() => setActiveCommentId(null)} 
          entityId={activeCommentId} 
          entityType="expenses" 
        />
      )}

      {CLOUD && externalItems && <ExternalPaymentModal items={externalItems} onClose={()=>setExternalItems(null)} onSuccess={()=>{setExternalItems(null);setSelectedExpenseIds([]);queryClient.invalidateQueries({queryKey:["finance-expenses"]});}} />}
      {!CLOUD && otpModalOpen && selectedExpenseIds.length > 0 && (
        <div className="modal-overlay">
          <div className="modal-content animate-zoom-in" style={{ maxWidth: 450, padding: 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text-primary)" }}>Authorize {selectedExpenseIds.length} Expenses</h2>
              <button onClick={() => { setOtpModalOpen(false); setOtp(""); }} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "1.5rem" }}>&times;</button>
            </div>
            <p style={{ color: "var(--text-secondary)", marginBottom: 24, fontSize: "0.95rem", lineHeight: 1.5 }}>
              A 6-digit OTP has been sent to your email. Enter it below to authorize this bulk expense disbursement.
            </p>
            <div style={{ marginBottom: 24 }}>
              <label className="form-label">Email OTP</label>
              <input 
                type="text" 
                className="form-control" 
                value={otp}
                onChange={e => setOtp(e.target.value)}
                autoFocus
                placeholder="123456"
              />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <button 
                className="btn btn-secondary" 
                style={{ background: "transparent", border: "none", color: "var(--teal-400)" }}
                onClick={() => bulkRequestOtpMutation.mutate(selectedExpenseIds)}
                disabled={bulkRequestOtpMutation.isPending}
              >
                Resend OTP
              </button>
              <div style={{ display: "flex", gap: 12 }}>
                <button className="btn btn-secondary" onClick={() => { setOtpModalOpen(false); setOtp(""); }}>Cancel</button>
                <button 
                  className="btn btn-primary"
                  onClick={() => bulkPayMutation.mutate({ expenseIds: selectedExpenseIds, otp })}
                  disabled={!otp || bulkPayMutation.isPending}
                >
                  {bulkPayMutation.isPending ? "Processing..." : "Authorize"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

