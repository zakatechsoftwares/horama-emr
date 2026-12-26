"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import toast from "react-hot-toast";
import { CLOUD } from "@/lib/hospital";
import ExternalPaymentModal, { type ExternalPaymentItem } from "@/components/ExternalPaymentModal";
import WalletBalance from "@/components/WalletBalance";
import { SearchableSelect } from "@/components/SearchableSelect";
import { matchesSearch } from "@/lib/search";

export function PayrollView({ hideTopBar }: { hideTopBar?: boolean }) {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [externalItems,setExternalItems]=useState<ExternalPaymentItem[]|null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [otp, setOtp] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  useWebSocket({
    [NotificationType.GENERAL]: (data: any) => {
      if (data.title === "Payroll Updated") {
        queryClient.invalidateQueries({ queryKey: ["finance-payroll"] });
      }
    }
  });

  const { data: payroll, isLoading } = useQuery({
    queryKey: ["finance-payroll"],
    queryFn: () => api.get("/finance/payroll").then((r) => r.data),
  });

  const generateMutation = useMutation({
    mutationFn: (monthYear: string) => api.post("/finance/payroll/generate", { monthYear }).then(r => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["finance-payroll"] });
      toast.success(`Payroll generated successfully! Created ${data.newlyCreated} new draft entries.`);
    }
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string, baseSalary: number, bonuses: number, deductions: number }) => 
      api.put(`/finance/payroll/${data.id}`, data).then(r => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["finance-payroll"] })
  });

  const payMonthMutation = useMutation({
    mutationFn: (data: { monthYear: string, otp: string }) => api.post(`/finance/payroll/${data.monthYear}/pay`, data).then(r => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["finance-payroll"] });
      toast.success(`Payment authorized and disbursements queued successfully for ${data.count} staff members!`);
      setPinModalOpen(false);
      setOtp("");
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Payment authorization failed")
  });

  const requestOtpMutation = useMutation({
    mutationFn: (monthYear: string) => api.post(`/finance/payroll/${monthYear}/request-otp`).then(r => r.data),
    onSuccess: () => {
      toast.success("OTP sent to your email.");
      setPinModalOpen(true);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to request OTP")
  });

  const filteredPayroll = (payroll || []).filter((p: any) => {
    if (p.monthYear !== selectedMonth) return false;
    if (statusFilter !== "ALL" && p.status !== statusFilter) return false;
    if (searchQuery) {
      if (!matchesSearch(searchQuery, p.user?.firstName, p.user?.lastName, p.user?.role?.replace(/_/g, " "))) return false;
    }
    return true;
  });
  
  const externalEligible = filteredPayroll.filter((p:any)=>["DRAFT","APPROVED"].includes(p.status)&&Number(p.netPay)>0);
  const startPayment = () => {
    if(!CLOUD) return requestOtpMutation.mutate(selectedMonth);
    setExternalItems(externalEligible.map((p:any)=>({kind:"PAYROLL",id:p.id,label:`${p.user?.firstName||""} ${p.user?.lastName||""} — ${p.monthYear}`,amount:Number(p.netPay).toFixed(2)})));
  };
  const totalNet = filteredPayroll.reduce((sum: number, p: any) => sum + Number(p.netPay || 0), 0);
  const allPaid = filteredPayroll.length > 0 && filteredPayroll.every((p: any) => p.status === "PAID");

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const handleUpdate = (id: string, field: string, value: string, current: any) => {
    const val = parseFloat(value) || 0;
    updateMutation.mutate({
      id,
      baseSalary: field === 'baseSalary' ? val : current.baseSalary,
      bonuses: field === 'bonuses' ? val : current.bonuses,
      deductions: field === 'deductions' ? val : current.deductions,
    });
  };

  return (
    <>
      {!hideTopBar && <TopBar title="Staff Payroll" subtitle="Manage salaries and deductions" />}
      <div className="page-content">
        
        {!CLOUD && user?.role === "PROPRIETOR" && <WalletBalance />}

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, marginBottom: 24 }}>
          <div className="glass stat-card animate-fade-up" style={{ display: "flex", flexDirection: "column", gap: 12, padding: 20 }}>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Month Selection</div>
            <div style={{ display: "flex", gap: 12 }}>
              <input type="month" className="form-control" style={{ flex: 1 }} value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} />
              {user?.role !== "PROPRIETOR" && (
                <button className="btn btn-secondary" onClick={() => generateMutation.mutate(selectedMonth)}>
                  Generate
                </button>
              )}
            </div>
          </div>

          <div className="glass stat-card animate-fade-up">
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontSize: "1.5rem" }}>💰</span>
              <span style={{ fontSize: "1.1rem", fontWeight: 800, color: "var(--teal-400)" }}>{fmt(totalNet)}</span>
            </div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Total Net Pay</div>
          </div>

          <div className="glass animate-fade-up" style={{ padding: 20, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {user?.role === "PROPRIETOR" && (CLOUD ? externalEligible.length > 0 : !allPaid && filteredPayroll.length > 0) ? (
              <button 
                className="btn btn-primary" 
                onClick={startPayment}
                disabled={requestOtpMutation.isPending}
                style={{ width: "100%", justifyContent: "center" }}
              >
                {requestOtpMutation.isPending ? "Requesting OTP..." : CLOUD ? "Record salaries already paid" : "Authorize Payouts"}
              </button>
            ) : (
              <div style={{ color: "var(--text-muted)", fontSize: "0.9rem", textAlign: "center", fontWeight: 600 }}>
                {allPaid ? "✅ All Paid" : "No pending payouts"}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Search staff name or role..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, maxWidth: 300 }}
          />
          <SearchableSelect
            className="form-control"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: 160 }}
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="PAID">Paid</option>
          </SearchableSelect>
        </div>

        <div className="glass table-container animate-fade-up">
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center" }}>Loading payroll...</div>
          ) : (
            <div className="overflow-x-auto"><table className="emr-table">
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Role</th>
                  <th>Base Salary (₦)</th>
                  <th>Bonuses (₦)</th>
                  <th>Deductions (₦)</th>
                  <th>Tax (₦)</th>
                  <th>Net Pay (₦)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayroll.map((p: any) => (
                  <tr key={p.id}>
                    <td>{p.user?.firstName} {p.user?.lastName}</td>
                    <td>{p.user?.role}</td>
                    <td>
                      {fmt(p.baseSalary)}
                    </td>
                    <td>
                      {p.status === "PAID" ? (
                        fmt(p.bonuses)
                      ) : (
                        <input 
                          type="number" 
                          className="form-control" 
                          style={{ width: 100, padding: "4px 8px" }} 
                          defaultValue={p.bonuses}
                          onBlur={(e) => handleUpdate(p.id, 'bonuses', e.target.value, p)}
                        />
                      )}
                    </td>
                    <td>
                      {p.status === "PAID" ? (
                        fmt(p.deductions)
                      ) : (
                        <input 
                          type="number" 
                          className="form-control" 
                          style={{ width: 100, padding: "4px 8px" }} 
                          defaultValue={p.deductions}
                          onBlur={(e) => handleUpdate(p.id, 'deductions', e.target.value, p)}
                        />
                      )}
                    </td>
                    <td>{fmt(p.tax || 0)}</td>
                    <td style={{ fontWeight: 600 }}>{fmt(p.netPay)}</td>
                    <td>
                      <span className={`badge ${p.status === 'PAID' ? 'badge-green' : p.status === 'APPROVED' ? 'badge-amber' : 'badge-slate'}`}>
                        {p.status}
                      </span>
                      {CLOUD && p.externalPayment && <div style={{fontSize:"0.75rem",overflowWrap:"anywhere"}}>External: {p.externalPayment.method.replace("_"," ")} · {p.externalPayment.reference}</div>}
                    </td>
                  </tr>
                ))}
                {filteredPayroll.length === 0 && (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: 20 }}>No payroll records for {selectedMonth}. Click 'Generate Drafts' to start.</td></tr>
                )}
              </tbody>
            </table></div>
          )}
        </div>
      </div>

      {CLOUD && externalItems && <ExternalPaymentModal items={externalItems} onClose={()=>setExternalItems(null)} onSuccess={()=>{setExternalItems(null);queryClient.invalidateQueries({queryKey:["finance-payroll"]});}} />}
      {!CLOUD && pinModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content animate-zoom-in" style={{ maxWidth: 450, padding: 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text-primary)" }}>Authorize Payout</h2>
              <button onClick={() => setPinModalOpen(false)} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "1.5rem" }}>&times;</button>
            </div>
            <p style={{ color: "var(--text-secondary)", marginBottom: 24, fontSize: "0.95rem", lineHeight: 1.5 }}>
              A 6-digit OTP has been sent to your email. Enter it below to authorize disbursement of <strong>{fmt(totalNet)}</strong> for {selectedMonth}.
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
                onClick={() => requestOtpMutation.mutate(selectedMonth)}
                disabled={requestOtpMutation.isPending}
              >
                Resend OTP
              </button>
              <div style={{ display: "flex", gap: 12 }}>
                <button className="btn btn-secondary" onClick={() => setPinModalOpen(false)}>Cancel</button>
                <button 
                  className="btn btn-primary"
                  onClick={() => payMonthMutation.mutate({ monthYear: selectedMonth, otp })}
                  disabled={!otp || payMonthMutation.isPending}
                >
                  {payMonthMutation.isPending ? "Processing..." : "Authorize"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

